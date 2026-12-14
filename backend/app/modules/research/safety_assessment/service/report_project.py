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
from app.modules.research.safety_assessment.service import files
from app.modules.research.safety_assessment.service import overall as overall_service
from app.modules.research.safety_assessment.service.report import _apply_table_layout

logger = logging.getLogger(__name__)

DOCX_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
REPORT_KEY_PREFIX = f"{files.KEY_PREFIX}/reports"
#: 附录里最多列多少条待处置偏差
HAZOP_APPENDIX_LIMIT = 60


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
                "assessed_at": reaction.assessed_at.strftime("%Y-%m-%d") if reaction.assessed_at else "—",
            }
        )

    grades = [r["overall"] for r in rows if r["overall"] not in ("—", _label(GRADE_UNKNOWN))]
    order = {_label(key): value for key, value in GRADE_ORDER.items()}
    worst = max(grades, key=lambda g: order.get(g, 0)) if grades else _label(GRADE_UNKNOWN)

    return {"project": project, "rows": rows, "appendix": appendix, "worst": worst}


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

    doc.add_heading("三、结论", level=1)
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
    doc.add_paragraph(text)

    if appendix:
        doc.add_heading("附录：需处置的 HAZOP 偏差", level=1)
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

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


async def export_project_report(
    db: AsyncSession, project_id: uuid.UUID, user_id: uuid.UUID | None = None
) -> dict[str, Any]:
    """生成并落盘一份项目报告，返回对象键与文件名。"""
    data = await _collect(db, project_id)
    content = _render(data)

    object_key = f"{REPORT_KEY_PREFIX}/{project_id}/{uuid.uuid4().hex}.docx"
    await files.store_object(object_key, content, DOCX_CT)

    file_name = f"{_safe_stem(data['project'].name)}-反应安全评估项目报告-{datetime.now().strftime('%Y%m%d')}.docx"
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
