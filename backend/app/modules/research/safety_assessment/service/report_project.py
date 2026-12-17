"""项目级报告：把整个项目下所有反应步骤汇总成一份 docx。

与「反应报告」的分工：
- 反应报告（report.py）：按公司母本逐节展开单个反应的全部数据，用于归档与评审；
- 项目报告（本模块）：给管理层/评审看的汇总——一眼看清这么多步骤里哪几步是高风险、
  还有多少 HAZOP 偏差没处置，详细内容回到各步骤的反应报告。

因此项目报告不复用母本，结构固定、篇幅可控（通常 1~3 页 + 附录）。
"""

from __future__ import annotations

import io
import logging
import uuid
from datetime import datetime
from typing import Any

from docx import Document
from docx.shared import Inches  # noqa: F401 - 预留插图能力
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.constants import (
    GRADE_HIGH,
    GRADE_LABELS,
    GRADE_MEDIUM,
    GRADE_ORDER,
    GRADE_UNKNOWN,
    REACTION_STATUS_LABELS,
)
from app.modules.research.safety_assessment.models import SaReportExport
from app.modules.research.safety_assessment.service import files
from app.modules.research.safety_assessment.service import overall as overall_service
from app.modules.research.safety_assessment.service.report import _apply_table_layout

logger = logging.getLogger(__name__)

DOCX_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
REPORT_KEY_PREFIX = f"{files.KEY_PREFIX}/reports"
#: 附录里最多列多少条待处置偏差
HAZOP_APPENDIX_LIMIT = 60
#: 三废/投料附录的上限（避免项目大时报告膨胀）
APPENDIX_LIMIT = 60

#: 三废类型标签
WASTE_TYPE_LABELS = {"liquid": "废液", "solid": "固废", "gas": "废气"}
#: 投料风险等级标签
RISK_LEVEL_LABELS = {"high": "高风险", "medium": "中风险", "low": "低风险"}


def _label(grade: str | None) -> str:
    if not grade:
        return "—"
    return GRADE_LABELS.get(grade, grade)


def _safe_stem(text: str) -> str:
    cleaned = "".join(ch for ch in text if ch not in '\\/:*?"<>|').strip()
    return cleaned[:80] or "项目报告"


async def _collect(db: AsyncSession, project_id: uuid.UUID) -> dict[str, Any]:
    """汇总项目下每个反应的关键结论。"""
    project = await repo.get_project(db, project_id)
    if project is None:
        raise AppException(status_code=404, message="研发项目不存在或已删除")

    reactions = list(await repo.list_reactions(db, project_id))
    rows: list[dict[str, Any]] = []
    appendix: list[dict[str, Any]] = []
    waste_appendix: list[dict[str, Any]] = []
    feeding_appendix: list[dict[str, Any]] = []

    for reaction in sorted(reactions, key=lambda r: (r.step_no, r.created_at or datetime.min)):
        overall = await overall_service.compute(db, reaction.id)
        nodes = list(await repo.list_hazop_nodes(db, reaction.id))
        deviations = list(await repo.list_hazop_deviations(db, [n.id for n in nodes])) if nodes else []

        from app.modules.research.safety_assessment.service import hazop_risk

        pending = 0
        node_by_id = {node.id: node for node in nodes}
        for deviation in deviations:
            if not deviation.applicable:
                continue
            judgment = overall_service.current_judgment(deviation)
            if judgment is None:
                continue
            band = hazop_risk.band_for(hazop_risk.score_for(*judgment))
            if band not in ("很高", "高"):
                continue
            pending += 1
            if len(appendix) < HAZOP_APPENDIX_LIMIT:
                node = node_by_id.get(deviation.node_id)
                appendix.append(
                    {
                        "step": f"第{reaction.step_no}步 {reaction.step_name}",
                        "node": f"节点{node.step_index}·{node.operation or ''}" if node else "",
                        "deviation": deviation.deviation_text,
                        "band": band,
                        "recommendation": deviation.recommendation or "",
                    }
                )

        # 现算不出综合等级时回落到 latest_grade：老反应在评估运行里给过结论，
        # 报告不能因为「现在没数据」就写成未评估，否则和反应列表自相矛盾
        overall_grade = overall.get("overall_grade") or GRADE_UNKNOWN
        if overall_grade == GRADE_UNKNOWN:
            overall_grade = reaction.latest_grade or GRADE_UNKNOWN

        # 投料风险与三废来自最近一次评估运行；没有运行就给 0 并在报告里标注
        runs = await repo.list_runs(db, reaction.id, limit=1)
        latest_run = runs[0] if runs else None
        feeding = list(await repo.list_feeding_risks(db, latest_run.id)) if latest_run else []
        wastes = list(await repo.list_waste_streams(db, latest_run.id)) if latest_run else []
        for waste in wastes:
            waste_appendix.append(
                {
                    "step": f"第{reaction.step_no}步",
                    "type": WASTE_TYPE_LABELS.get(waste.waste_type, waste.waste_type),
                    "component": waste.component or "",
                    "amount": waste.amount or "未估算",
                    "handling": waste.handling or "",
                }
            )
        for risk in feeding:
            feeding_appendix.append(
                {
                    "step": f"第{reaction.step_no}步",
                    "desc": risk.step_desc or "",
                    "level": RISK_LEVEL_LABELS.get(risk.risk_level, risk.risk_level),
                    "reason": risk.reason or "",
                    "suggestion": risk.suggestion or "",
                }
            )

        rows.append(
            {
                "step_no": reaction.step_no,
                "step_name": reaction.step_name,
                "status": REACTION_STATUS_LABELS.get(reaction.status, reaction.status),
                "heat": _label(overall.get("heat_grade")),
                "hazop": _label(overall.get("hazop_grade")),
                "overall": _label(overall_grade),
                "hazard_level": overall.get("hazard_level") or "—",
                "pending": pending,
                "feeding": len(feeding),
                "waste": len(wastes),
                "assessed_at": reaction.assessed_at.strftime("%Y-%m-%d") if reaction.assessed_at else "—",
            }
        )

    # 法规命中汇总：把各步物料 CAS 一次性拿回来，按清单聚合（评审常问「这项目涉及哪些管制化学品」）
    cas_list = []
    for reaction in sorted(reactions, key=lambda r: r.step_no):
        for material in await repo.list_materials(db, reaction.id):
            cas = (material.cas_number or "").strip()
            if cas:
                cas_list.append((cas, material.name))
    regulation = await _collect_regulations(db, cas_list)

    grades = [r["overall"] for r in rows if r["overall"] not in ("—", _label(GRADE_UNKNOWN))]
    order = {_label(key): value for key, value in GRADE_ORDER.items()}
    worst = max(grades, key=lambda g: order.get(g, 0)) if grades else _label(GRADE_UNKNOWN)

    return {
        "project": project,
        "rows": rows,
        "appendix": appendix,
        "waste_appendix": waste_appendix[:APPENDIX_LIMIT],
        "feeding_appendix": feeding_appendix[:APPENDIX_LIMIT],
        "regulation": regulation,
        "worst": worst,
    }


async def _collect_regulations(
    db: AsyncSession, cas_rows: list[tuple[str, str]]
) -> dict[str, Any]:
    """项目级法规命中：按清单聚合物质，并按物质列出去重后的清单名。"""
    if not cas_rows:
        return {"lists": [], "substances": [], "total_substances": 0}

    name_by_cas: dict[str, str] = {}
    for cas, name in cas_rows:
        name_by_cas.setdefault(cas, name)

    hits = list(await repo.list_hits_by_cas(db, sorted(name_by_cas)))
    list_names = {item.id: item.name for item in await repo.list_regulatory_lists(db, only_active=True)}

    by_list: dict[str, set[str]] = {}
    by_cas: dict[str, set[str]] = {}
    for hit in hits:
        list_name = list_names.get(hit.list_id)
        if not list_name:
            continue
        cas = (hit.cas_number or "").strip()
        by_list.setdefault(list_name, set()).add(cas)
        by_cas.setdefault(cas, set()).add(list_name)

    lists = [
        {
            "name": name,
            "count": len(cas_set),
            "substances": "、".join(sorted(name_by_cas.get(cas, cas) for cas in cas_set)[:12]),
        }
        for name, cas_set in sorted(by_list.items(), key=lambda item: -len(item[1]))
    ]
    substances = [
        {
            "name": name_by_cas.get(cas, cas),
            "cas_number": cas,
            "lists": "、".join(sorted(names)),
        }
        for cas, names in sorted(by_cas.items(), key=lambda item: name_by_cas.get(item[0], item[0]))
    ]
    return {"lists": lists, "substances": substances, "total_substances": len(by_cas)}


def _render(data: dict[str, Any]) -> bytes:
    project = data["project"]
    rows: list[dict[str, Any]] = data["rows"]
    appendix: list[dict[str, Any]] = data["appendix"]

    doc = Document()
    doc.add_heading(f"{project.name} 反应安全评估项目报告", level=0)
    doc.add_paragraph(
        "本报告汇总该项目下全部反应步骤的热释放评级、HAZOP 评级与综合评价，"
        "用于快速定位需要处置的步骤；各步骤的完整数据见对应的反应安全评估报告。"
    )

    doc.add_heading("一、项目信息", level=1)
    info = doc.add_table(rows=1, cols=2)
    info.style = "Table Grid"
    info.cell(0, 0).text = "项目信息"
    info.cell(0, 1).text = "内容"
    for label, value in (
        ("项目名称", project.name),
        ("品种/API", project.api_name or "—"),
        ("CAS 号", project.cas_number or "—"),
        ("反应步骤数", str(len(rows))),
        ("报告生成时间", datetime.now().strftime("%Y-%m-%d %H:%M")),
    ):
        cells = info.add_row().cells
        cells[0].text = str(label)
        cells[1].text = str(value)

    _apply_table_layout(info, (5.0, 11.0))
    doc.add_heading("二、各步骤风险汇总", level=1)
    summary = doc.add_table(rows=1, cols=8)
    summary.style = "Table Grid"
    headers = ["步骤", "名称", "状态", "热释放", "HAZOP", "综合评价", "工艺危险度", "待处置偏差"]
    for index, header in enumerate(headers):
        summary.cell(0, index).text = header
    _apply_table_layout(summary, (2.0, 3.2, 1.7, 1.6, 1.6, 1.7, 1.7, 1.9))
    for row in rows:
        cells = summary.add_row().cells
        values = [
            f"第{row['step_no']}步",
            row["step_name"],
            row["status"],
            row["heat"],
            row["hazop"],
            row["overall"],
            row["hazard_level"],
            str(row["pending"]),
        ]
        for index, value in enumerate(values):
            cells[index].text = str(value)

    doc.add_heading("三、三废与投料风险汇总", level=1)
    supply = doc.add_table(rows=1, cols=5)
    supply.style = "Table Grid"
    for index, header in enumerate(["步骤", "名称", "投料风险", "三废项数", "主要三废类型"]):
        supply.cell(0, index).text = header
    _apply_table_layout(supply, (2.2, 4.4, 2.6, 2.6, 3.6))
    for row in rows:
        cells = supply.add_row().cells
        types = [item["type"] for item in data["waste_appendix"] if item["step"] == f"第{row['step_no']}步"]
        cells[0].text = f"第{row['step_no']}步"
        cells[1].text = row["step_name"]
        cells[2].text = f"{row['feeding']} 条"
        cells[3].text = f"{row['waste']} 项"
        cells[4].text = "、".join(dict.fromkeys(types)) or "—"

    doc.add_heading("四、法规识别汇总", level=1)
    regulation = data.get("regulation") or {}
    if regulation.get("total_substances"):
        doc.add_paragraph(
            f"全项目共涉及 {regulation['total_substances']} 种受管制化学品，"
            f"命中 {len(regulation.get('lists') or [])} 份清单，明细如下。"
        )
        table_reg = doc.add_table(rows=1, cols=3)
        table_reg.style = "Table Grid"
        for index, header in enumerate(["清单名称", "涉及物质数", "涉及物质"]):
            table_reg.cell(0, index).text = header
        _apply_table_layout(table_reg, (5.0, 2.6, 8.4))
        for item in regulation.get("lists") or []:
            cells = table_reg.add_row().cells
            cells[0].text = item["name"]
            cells[1].text = f"{item['count']} 种"
            cells[2].text = item["substances"]

        # 特别提示：易制爆/剧毒这类有专门管理义务的清单单独点出来
        flagged = [
            item["name"]
            for item in (regulation.get("lists") or [])
            if any(word in item["name"] for word in ("易制爆", "剧毒"))
        ]
        if flagged:
            doc.add_paragraph(
                "其中 " + "、".join(f"《{name}》" for name in flagged) + " 所列物质须按相关要求"
                "办理备案、专库储存与出入库登记。"
            )
    else:
        doc.add_paragraph(
            "本项目物料未命中任何法规清单；如物料尚未登记 CAS 号，请先在物料页签补全后重新导出。"
        )

    doc.add_heading("五、结论", level=1)
    high_steps = [r for r in rows if r["overall"] == _label(GRADE_HIGH)]
    medium_steps = [r for r in rows if r["overall"] == _label(GRADE_MEDIUM)]
    total_pending = sum(int(r["pending"]) for r in rows)
    text = f"项目最高综合风险等级：{data['worst']}。"
    if high_steps:
        text += "高风险步骤 " + "、".join(f"第{r['step_no']}步" for r in high_steps) + "；"
    if medium_steps:
        text += "中风险步骤 " + "、".join(f"第{r['step_no']}步" for r in medium_steps) + "；"
    if total_pending:
        text += f"HAZOP 待处置偏差共 {total_pending} 条，须按建议措施逐条落实。"
    elif not high_steps and not medium_steps:
        text += "未发现中高风险步骤。"
    total_feeding = sum(int(r["feeding"]) for r in rows)
    total_waste = sum(int(r["waste"]) for r in rows)
    if total_feeding or total_waste:
        text += (
            f"全项目共识别投料风险 {total_feeding} 条、三废 {total_waste} 项，"
            "详见附录 B、附录 C；处置方式与产生量需在工艺放大前复核。"
        )
    doc.add_paragraph(text)

    if appendix:
        doc.add_heading("附录 A：需处置的 HAZOP 偏差", level=1)
        table = doc.add_table(rows=1, cols=5)
        table.style = "Table Grid"
        for index, header in enumerate(["步骤", "节点", "偏差", "档位", "建议措施"]):
            table.cell(0, index).text = header
        _apply_table_layout(table, (3.0, 2.6, 3.2, 1.6, 5.4))
        for item in appendix:
            cells = table.add_row().cells
            cells[0].text = item["step"]
            cells[1].text = item["node"]
            cells[2].text = item["deviation"]
            cells[3].text = item["band"]
            cells[4].text = item["recommendation"]

    waste_rows: list[dict[str, Any]] = data["waste_appendix"]
    if waste_rows:
        doc.add_heading("附录 B：三废清单", level=1)
        doc.add_paragraph(
            f"共 {len(waste_rows)} 项（按步骤列出，产生量为量级估算，实际以物料衡算为准）。"
        )
        table_waste = doc.add_table(rows=1, cols=5)
        table_waste.style = "Table Grid"
        for index, header in enumerate(["步骤", "类型", "主要成分", "产生量", "处置方式"]):
            table_waste.cell(0, index).text = header
        _apply_table_layout(table_waste, (1.8, 1.4, 4.6, 2.0, 5.6))
        for item in waste_rows:
            cells = table_waste.add_row().cells
            cells[0].text = item["step"]
            cells[1].text = item["type"]
            cells[2].text = item["component"]
            cells[3].text = item["amount"]
            cells[4].text = item["handling"]

    feeding_rows: list[dict[str, Any]] = data["feeding_appendix"]
    if feeding_rows:
        doc.add_heading("附录 C：重点投料风险", level=1)
        table_feeding = doc.add_table(rows=1, cols=5)
        table_feeding.style = "Table Grid"
        for index, header in enumerate(["步骤", "环节", "等级", "原因", "建议措施"]):
            table_feeding.cell(0, index).text = header
        _apply_table_layout(table_feeding, (1.8, 2.8, 1.6, 4.6, 4.6))
        for item in feeding_rows:
            cells = table_feeding.add_row().cells
            cells[0].text = item["step"]
            cells[1].text = item["desc"]
            cells[2].text = item["level"]
            cells[3].text = item["reason"]
            cells[4].text = item["suggestion"]

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


async def export_project_report(
    db: AsyncSession,
    project_id: uuid.UUID,
    user_id: uuid.UUID | None = None,
    layout: str = "template",
) -> dict[str, Any]:
    """生成并落盘一份项目报告，返回对象键与文件名。

    layout:
    - ``template``（默认）按公司母本合并各步骤报告，版式与单步报告一致；
      母本不可用或只有一步时自动退回 ``summary``。
    - ``summary`` 平台自建的 4 节汇总表（旧版式，保留作为对照）。
    """
    data = await _collect(db, project_id)
    summary = _render(data)
    content = summary
    used_layout = "summary"

    if layout == "template":
        merged = await _merge_with_template(db, project_id, summary)
        if merged is not None:
            content, used_layout = merged, "template"

    object_key = f"{REPORT_KEY_PREFIX}/{project_id}/{uuid.uuid4().hex}.docx"
    await files.store_object(object_key, content, DOCX_CT)

    suffix = "" if used_layout == "template" else "-汇总版"
    file_name = (
        f"{_safe_stem(data['project'].name)}-反应安全评估项目报告{suffix}"
        f"-{datetime.now().strftime('%Y%m%d')}.docx"
    )
    # 项目级报告同样留痕，页面按项目维度列出
    await repo.create_report_export(
        db,
        SaReportExport(
            scope="project",
            project_id=project_id,
            reaction_id=None,
            step_name=None,
            file_name=file_name,
            object_key=object_key,
            file_size=len(content),
            template_name="公司母本（合并版）" if used_layout == "template" else "汇总表（旧版式）",
            created_by=user_id,
            updated_by=user_id,
        ),
    )
    logger.info(
        "safety assessment project report exported",
        extra={
            "biz_module": "research",
            "project_id": str(project_id),
            "reactions": len(data["rows"]),
            "user_id": str(user_id) if user_id else None,
        },
    )
    return {"object_key": object_key, "file_name": file_name, "file_size": len(content)}

async def _merge_with_template(
    db: AsyncSession, project_id: uuid.UUID, summary: bytes
) -> bytes | None:
    """按母本合并各步骤报告；返回 None 表示退回汇总版。"""
    from app.modules.research.safety_assessment.service import prose as prose_service
    from app.modules.research.safety_assessment.service import report as report_service
    from app.modules.research.safety_assessment.service import report_project_docx

    reactions = sorted(list(await repo.list_reactions(db, project_id)), key=lambda row: row.step_no)
    if not reactions:
        return None

    template = await repo.get_template_by_type(db, report_service.DELIVERABLE_TYPE)
    if template is None or not template.file_object_key:
        logger.warning(
            "project report falls back to summary: no template",
            extra={"biz_module": "research", "project_id": str(project_id)},
        )
        return None
    template_bytes, _ = await files.load_object(template.file_object_key)

    step_documents: list[tuple[str, bytes]] = []
    for reaction in reactions:
        # 与单步导出一致：正文草稿、上下文、渲染、附录 C 结构图
        await prose_service.ensure_prose(db, reaction.id)
        context = await report_service.build_context(db, reaction.id)
        rendered = report_service.render_report(template_bytes, context)
        rendered = report_service.append_structure_appendix(rendered, context)
        step_documents.append((reaction.step_name, rendered))

    try:
        return report_project_docx.build_merged_project_report(
            template_bytes=template_bytes,
            step_documents=step_documents,
            summary_bytes=summary,
        )
    except Exception as error:  # noqa: BLE001 - 合并失败不能让导出整体失败
        logger.exception(
            "project report merge failed, falling back to summary",
            extra={"biz_module": "research", "project_id": str(project_id), "reason": str(error)[:200]},
        )
        return None
