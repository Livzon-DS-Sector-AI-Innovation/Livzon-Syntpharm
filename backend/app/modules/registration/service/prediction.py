"""审评进度预测引擎。

- 规则预测：从最近一个完成节点起，按工作日逐节点累计推算。
  未发生任何节点时从受理日起算；跳过节点不占工作日。
- 节点9（CDE发补审评）特判：已填「恢复审评日」时按 恢复日 + (66 + 200 − X) 工作日；
  未填时按「节点8完成日 + 156（90 等待恢复审评 + 66 发补审评）」保守预估。
- 统计修正：基于库内历史品种各节点「实际耗时 / 配置工作日」的比率中位数，
  对规则预测做缩放，并给出 P25~P75 区间；历史样本不足（< MIN_SAMPLES）退化为纯规则。
- 默认通过：预测日期已过、未填实际完成日期的节点自动视为「已完成」（不标逾期、不催补）；
  仅获批节点（节点10）例外——必须填实际获批日才算完成，防止「默认通过」误判为「已获批」。
- 当前进度状态：review（专业审评中）/ bufa（发补中）/ awaiting_resume（等待恢复审评）/ approved（已获批）。
"""

import statistics
import uuid
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.registration.models.drug import Drug, DrugNode, Holiday
from app.modules.registration.models.review import ReviewNode
from app.modules.registration.schemas.drug import (
    DrugPredictionResponse,
    NodePrediction,
    NodeStageSummary,
)
from app.modules.registration.service.time import today as beijing_today
from app.modules.registration.service.workday import add_workdays, workdays_between

# 以下均为法规审评时限口径的固定常量（非运营可调参数），随法规变化通过发版更新；
# 如需改为后台可配置再迁入 module_settings。

MIN_SAMPLES = 2  # 历史统计修正的最小样本数

#: 关键节点序号（与 ReviewNode.NODES 的 index 一致）
NODE_7_INDEX = 7  # 预计发补日期
NODE_8_INDEX = 8  # 发补递交
NODE_9_INDEX = 9  # CDE发补审评结束
NODE_10_INDEX = 10  # 获批时间

#: 200 工作日审评总时限的组成（仅节点9 特判用，来自 CDE 审评时限规则）
RESUME_WAIT_WORKDAYS = 90  # 等待 CDE 恢复审评
REVIEW_AFTER_SUBMIT_WORKDAYS = 66  # 发补审评 66 个工作日
TOTAL_REVIEW_WORKDAYS = 200  # 审评总时限（发补前已用 X，收补后延长 1/3）


async def load_calendar(db: AsyncSession) -> tuple[set[date], set[date]]:
    """加载节假日与补班日集合。"""
    result = await db.execute(select(Holiday).where(Holiday.is_deleted == False))  # noqa: E712
    holidays: set[date] = set()
    makeups: set[date] = set()
    for row in result.scalars().all():
        if row.type == "makeup":
            makeups.add(row.date)
        else:
            holidays.add(row.date)
    return holidays, makeups


async def _historical_ratios(db: AsyncSession, exclude_drug_id: uuid.UUID) -> dict[int, list[float]]:
    """统计各节点历史「实际工作日耗时 / 配置工作日」比率。

    仅采用同品种内「前一完成节点 → 本节点」的连续完成样本，跳过节点不参与。
    """
    result = await db.execute(
        select(DrugNode, Drug.acceptance_date)
        .join(Drug, Drug.id == DrugNode.drug_id)
        .where(
            Drug.is_deleted == False,  # noqa: E712
            DrugNode.is_deleted == False,  # noqa: E712
            Drug.id != exclude_drug_id,
            DrugNode.actual_date.isnot(None),
            DrugNode.skipped == False,  # noqa: E712
        )
    )
    rows = result.all()
    by_drug: dict[uuid.UUID, dict[int, date]] = {}
    acceptance: dict[uuid.UUID, date] = {}
    for node, acc_date in rows:
        by_drug.setdefault(node.drug_id, {})[node.node_index] = node.actual_date
        acceptance[node.drug_id] = acc_date

    holidays, makeups = await load_calendar(db)
    ratios: dict[int, list[float]] = {}
    for drug_id, nodes in by_drug.items():
        for idx, actual in nodes.items():
            config = ReviewNode.get_by_index(idx)
            if not config or config["days"] <= 0:
                continue
            # 基准：节点1 从受理日起，其余从前一完成节点起（中间跳过节点不产生基准偏移）
            if idx == 1:
                base = acceptance[drug_id]
            else:
                prev_completed = max((i for i in nodes if i < idx), default=None)
                if prev_completed is None:
                    continue
                base = nodes[prev_completed]
            actual_wd = workdays_between(base, actual, holidays, makeups)
            if actual_wd <= 0:
                continue
            ratios.setdefault(idx, []).append(actual_wd / config["days"])
    return ratios


def _row_date(row: dict[str, Any] | None) -> date | None:
    """节点的实际/预计日期（actual 优先，estimated 兜底）。"""
    if row is None:
        return None
    value = row["actual"] or row["estimated"]
    return value if isinstance(value, date) else None


def _estimate_node9(
    rows: list[dict[str, Any]],
    node_records: dict[int, DrugNode],
    acceptance_date: date,
    holidays: set[date],
    makeups: set[date],
) -> date | None:
    """节点9 预计完成日：恢复审评日 + (66 + 200 − X)；未填恢复审评日则完成日 + 156。

    X = 受理日 → 节点7 日期的工作日数（发补前已用审评额度）。
    节点7/8 的日期缺失时返回 None，由调用方回退到配置工作日。
    """
    node7 = next((r for r in rows if r["idx"] == NODE_7_INDEX), None)
    node8 = next((r for r in rows if r["idx"] == NODE_8_INDEX), None)
    n7_date = _row_date(node7)
    n8_date = _row_date(node8)
    if n7_date is None or n8_date is None:
        return None

    rec8 = node_records.get(NODE_8_INDEX)
    resume = rec8.resume_review_date if rec8 is not None else None

    if resume is not None:
        used = workdays_between(acceptance_date, n7_date, holidays, makeups)
        remaining = TOTAL_REVIEW_WORKDAYS - used
        days = REVIEW_AFTER_SUBMIT_WORKDAYS + remaining
        return add_workdays(resume, days, holidays, makeups)
    return add_workdays(n8_date, RESUME_WAIT_WORKDAYS + REVIEW_AFTER_SUBMIT_WORKDAYS, holidays, makeups)


def _progress_status(
    rows: list[dict[str, Any]],
    node_records: dict[int, DrugNode],
    today: date,
    approved: bool,
) -> str:
    """判定当前进度状态（四态）。完成日当天算前段，次日切换。"""
    if approved:
        return "approved"

    n7_date = _row_date(next((r for r in rows if r["idx"] == NODE_7_INDEX), None))
    n8_date = _row_date(next((r for r in rows if r["idx"] == NODE_8_INDEX), None))
    rec8 = node_records.get(NODE_8_INDEX)
    resume = rec8.resume_review_date if rec8 is not None else None

    # 发补前（或节点7 尚未推算出来）→ 专业审评中
    if n7_date is None or today <= n7_date:
        return "review"
    # 发补窗口：节点7 < 今天 ≤ 节点8 完成日 → 发补中
    if n8_date is not None and today <= n8_date:
        return "bufa"
    # 节点8 已完成后：未填恢复审评日（或还没到恢复日）→ 等待恢复审评
    if resume is None or today < resume:
        return "awaiting_resume"
    # 已到恢复审评日 → 发补审评阶段，归为专业审评中
    return "review"


def locate_stage(
    acceptance_date: date,
    node_records: dict[int, DrugNode],
    configs: list[dict[str, Any]],
    holidays: set[date],
    makeups: set[date],
    today: date,
    ratios: dict[int, list[float]] | None = None,
) -> tuple[list[NodePrediction], NodeStageSummary, date | None]:
    """手动优先 + 默认通过定位当前阶段。

    规则：
    1. 已填 actual_date 的节点 = completed，作为后续推算锚点（后延）。
    2. 已跳过节点 = skipped，不占工作日、不计入分母。
    3. 未填 actual_date 的节点按工作日推算 estimated_date；预测日期已过的节点
       默认视为「已完成」（获批节点除外）；第一个 estimated_date > today 的
       节点 = 当前节点 in_progress。
    4. 获批节点（节点10）必须填实际获批日才算 completed，否则保持 pending 并成为当前节点。

    返回 (节点预测列表, 阶段摘要, 当前节点推算起点)。
    """
    ratios = ratios or {}

    # 第一遍：计算每个节点的实际/预计日期，未完成节点先标 pending
    rows: list[dict[str, Any]] = []
    cumulative_base = acceptance_date
    for cfg in configs:
        idx: int = cfg["index"]
        name: str = cfg["name"]
        cfg_days: int = cfg["days"]
        rec = node_records.get(idx)

        if rec and rec.skipped:
            rows.append(
                {
                    "idx": idx,
                    "name": name,
                    "status": "skipped",
                    "actual": None,
                    "estimated": None,
                    "delta": None,
                    "base": None,
                }
            )
            continue

        if rec and rec.actual_date is not None:
            estimated = add_workdays(cumulative_base, cfg_days, holidays, makeups)
            delta = (rec.actual_date - estimated).days
            rows.append(
                {
                    "idx": idx,
                    "name": name,
                    "status": "completed",
                    "actual": rec.actual_date,
                    "estimated": estimated,
                    "delta": delta,
                    "base": cumulative_base,
                }
            )
            cumulative_base = rec.actual_date
            continue

        base = cumulative_base
        if idx == NODE_9_INDEX:
            node9_estimated = _estimate_node9(rows, node_records, acceptance_date, holidays, makeups)
            estimated = (
                node9_estimated if node9_estimated is not None else add_workdays(base, cfg_days, holidays, makeups)
            )
        else:
            estimated = add_workdays(base, cfg_days, holidays, makeups)
        rows.append(
            {
                "idx": idx,
                "name": name,
                "status": "pending",
                "actual": None,
                "estimated": estimated,
                "delta": None,
                "base": base,
            }
        )
        cumulative_base = estimated

    last_index = configs[-1]["index"] if configs else None
    approved = any(r["idx"] == last_index and r["status"] == "completed" for r in rows)

    # 第二遍：默认通过（预测已过且未填实际日期的节点自动算完成，获批节点除外）
    for r in rows:
        if r["status"] != "pending":
            continue
        if r["idx"] == last_index:
            continue
        if r["estimated"] is not None and r["estimated"] <= today:
            r["status"] = "completed"

    # 定位当前节点：第一个 estimated > today 的 pending，或最后一个 pending
    pending_rows = [r for r in rows if r["status"] == "pending"]
    current_idx: int | None = None
    if not approved and pending_rows:
        nxt = next(
            (r for r in pending_rows if r["estimated"] is not None and r["estimated"] > today),
            None,
        )
        current_idx = nxt["idx"] if nxt is not None else pending_rows[-1]["idx"]

    current_base: date | None = None
    for r in rows:
        if r["status"] == "pending" and r["idx"] == current_idx:
            r["status"] = "in_progress"
            current_base = r["base"]

    # 第三遍：构造 NodePrediction，未完成节点补充历史统计区间
    nodes_out: list[NodePrediction] = []
    for r in rows:
        estimated_range: tuple[date, date] | None = None
        if r["status"] in ("pending", "in_progress") and r["base"] is not None:
            cfg_days = next(c["days"] for c in configs if c["index"] == r["idx"])
            samples = ratios.get(r["idx"], [])
            if len(samples) >= MIN_SAMPLES:
                p25 = statistics.quantiles(samples, n=4)[0]
                p75 = statistics.quantiles(samples, n=4)[2]
                low = add_workdays(r["base"], max(1, round(cfg_days * p25)), holidays, makeups)
                high = add_workdays(r["base"], round(cfg_days * p75), holidays, makeups)
                if low > high:
                    low, high = high, low
                estimated_range = (low, high)

        nodes_out.append(
            NodePrediction(
                node_index=r["idx"],
                node_name=r["name"],
                status=r["status"],
                actual_date=r["actual"],
                estimated_date=r["estimated"],
                estimated_range=estimated_range,
                delta_days=r["delta"],
            )
        )

    # 阶段摘要
    skipped_count = sum(1 for r in rows if r["status"] == "skipped")
    completed_count = sum(1 for r in rows if r["status"] == "completed")
    total = len(configs) - skipped_count
    current_name = next((c["name"] for c in configs if c["index"] == current_idx), None)
    progress_status = _progress_status(rows, node_records, today, approved)

    # 已获批品种：实际获批日期 + 队列保留 2 个工作日（含获批日）
    approved_date: date | None = None
    if approved:
        for r in rows:
            if r["idx"] == last_index:
                approved_date = r["actual"]
                break
    show_in_queue = True
    if approved and approved_date is not None:
        # 含获批日：获批日算第 1 天，保留到第 2 个工作日，第 3 个工作日消失
        keep_until = add_workdays(approved_date, 1, holidays, makeups)
        show_in_queue = today <= keep_until

    summary = NodeStageSummary(
        current_node_index=current_idx,
        current_node_name=current_name,
        progress_status=progress_status,
        completed_nodes=completed_count,
        total_nodes=total,
        approved=approved,
        approved_date=approved_date,
        show_in_queue=show_in_queue,
    )
    return nodes_out, summary, current_base


def locate_stage_light(
    acceptance_date: date,
    node_records: dict[int, DrugNode],
    configs: list[dict[str, Any]],
    holidays: set[date],
    makeups: set[date],
    today: date,
) -> tuple[list[NodePrediction], NodeStageSummary, date | None]:
    """轻量定位（不含历史统计区间），用于列表批量场景。"""
    return locate_stage(acceptance_date, node_records, configs, holidays, makeups, today)


async def predict_drug(
    db: AsyncSession,
    drug: Drug,
    today: date | None = None,
) -> DrugPredictionResponse:
    """生成药品的审评进度预测。today 缺省取东八区今天，测试可注入固定日期。"""
    holidays, makeups = await load_calendar(db)
    ratios = await _historical_ratios(db, drug.id)
    configs = ReviewNode.get_all()
    node_records = {n.node_index: n for n in drug.nodes}
    if today is None:
        today = beijing_today()

    nodes_out, summary, current_base = locate_stage(
        drug.acceptance_date,
        node_records,
        configs,
        holidays,
        makeups,
        today,
        ratios,
    )

    days_in_current: int | None = None
    if current_base is not None:
        days_in_current = workdays_between(current_base, today, holidays, makeups)

    estimated_approval: date | None = None
    last_index = configs[-1]["index"] if configs else None
    for n in nodes_out:
        if n.node_index == last_index:
            estimated_approval = n.actual_date or n.estimated_date

    return DrugPredictionResponse(
        drug_id=drug.id,
        total_nodes=summary.total_nodes,
        completed_nodes=summary.completed_nodes,
        current_node_index=summary.current_node_index,
        days_in_current_node=days_in_current,
        estimated_approval_date=estimated_approval,
        nodes=nodes_out,
    )
