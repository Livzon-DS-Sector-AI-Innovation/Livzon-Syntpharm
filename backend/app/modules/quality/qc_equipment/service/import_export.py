"""QC 设备两阶段异步批量导入与异步流式导出（5000+ 行兼容、5 秒 HTTP 红线安全）."""

from __future__ import annotations

import io
import logging
import re
import tempfile
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.core.exceptions import BadRequestException, ForbiddenException, NotFoundException
from app.core.jobs import submit_job
from app.core.storage import get_object, upload_object
from app.core.storage import is_enabled as storage_is_enabled
from app.modules.equipment import public_api as equipment_public_api
from app.modules.hr import public_api as hr_public_api
from app.modules.quality.qc_equipment import repository as repo
from app.modules.quality.qc_equipment.models import (
    QcEquipment,
    QcEquipmentExportTask,
    QcEquipmentImportBatch,
    QcEquipmentImportRow,
    QcEquipmentStatus,
)
from app.modules.quality.qc_equipment.schemas import (
    ALL_LEDGER_COLUMNS,
    QcExportCreateRequest,
    QcExportTaskStatus,
    QcImportBatchStatus,
)
from app.modules.quality.qc_equipment.service.audit import STATUS_LABELS, record_audit_log
from app.modules.quality.qc_equipment.service.ledger import (
    SHANGHAI_TZ,
    add_months,
    check_cycle_deviation_warning,
    compute_calibration_state,
    expand_tree_filters,
    today_shanghai,
)
from app.modules.quality.qc_equipment.service.settings import load_qc_equipment_settings
from app.modules.quality.qc_equipment.service.team_scope import TeamEditScope
from app.modules.quality.qc_equipment.service.view import get_user_view

logger = logging.getLogger(__name__)

_STORAGE_MODULE = "quality"
_FALLBACK_DIR = Path(tempfile.gettempdir()) / "qc_equipment_storage"
_BATCH_CHUNK_SIZE = 500
_PLACEHOLDER_STRINGS: frozenset[str] = frozenset({"/", "-", "--", "—", "无", "N/A", "n/a", "NA", "无。"})

# 显式忽略的衍生计算列（如现行台账「校准到期天数」）
_IGNORED_HEADERS: frozenset[str] = frozenset({"校准到期天数", "剩余天数", "超期天数", "序号"})

# 标准模板 + 现行 15 列真实台账表头别名映射
IMPORT_HEADER_ALIASES: dict[str, str] = {
    "设备编号": "equipment_code",
    "编号": "equipment_code",
    "设备名称": "name",
    "名称": "name",
    "生产厂家": "manufacturer",
    "厂家": "manufacturer",
    "规格型号": "model_spec",
    "型号": "model_spec",
    "出厂编号/序列号": "serial_no",
    "出厂编号": "serial_no",
    "序列号": "serial_no",
    "固定资产编号": "asset_no",
    "资产编号": "asset_no",
    "启用日期": "commissioning_date",
    "归属班组": "team_name",
    "班组": "team_name",
    "存放位置": "location_name",
    "位置": "location_name",
    "QC设备负责人": "owner_name",
    "QC 设备负责人": "owner_name",
    "设备负责人": "owner_name",
    "负责人": "owner_name",
    "设备状态": "status",
    "状态": "status",
    "是否在使用": "is_in_use",
    "是否需要外部校准": "need_ext_calibration",
    "是否实物需送外校准": "is_ext_physical_send",
    "是否实物送外校准": "is_ext_physical_send",
    "外部校准周期(月)": "ext_cal_cycle_months",
    "外部校准周期": "ext_cal_cycle_months",
    "外部校准": "last_ext_cal_date",
    "上次外部校准": "last_ext_cal_date",
    "上次外部校准时间": "last_ext_cal_date",
    "下次外部校准": "next_ext_cal_date",
    "下次外部校准时间": "next_ext_cal_date",
    "校准机构": "ext_cal_agency",
    "外部校准机构": "ext_cal_agency",
    "校准依据": "ext_cal_basis",
    "外部校准依据": "ext_cal_basis",
    "校准参数": "ext_cal_params",
    "外部校准参数": "ext_cal_params",
    "是否需要内部校准": "need_int_calibration",
    "内部校准周期(月)": "int_cal_cycle_months",
    "内部校准周期": "int_cal_cycle_months",
    "上次内部校准": "last_int_cal_date",
    "上次内部校准时间": "last_int_cal_date",
    "下次内部校准": "next_int_cal_date",
    "下次内部校准时间": "next_int_cal_date",
    "内部校准依据": "int_cal_basis",
    "内部校准参数": "int_cal_params",
    "备注": "remarks",
    "备注1": "remarks",
}

STATUS_TEXT_MAP: dict[str, str] = {
    "正常": QcEquipmentStatus.NORMAL.value,
    "normal": QcEquipmentStatus.NORMAL.value,
    "运行": QcEquipmentStatus.RUNNING.value,
    "running": QcEquipmentStatus.RUNNING.value,
    "维修": QcEquipmentStatus.MAINTENANCE.value,
    "maintenance": QcEquipmentStatus.MAINTENANCE.value,
    "退役": QcEquipmentStatus.RETIRED.value,
    "报废": QcEquipmentStatus.RETIRED.value,
    "已报废": QcEquipmentStatus.RETIRED.value,
    "retired": QcEquipmentStatus.RETIRED.value,
    "其他": QcEquipmentStatus.OTHER.value,
    "other": QcEquipmentStatus.OTHER.value,
}

# 导出列定义（key -> 中文表头）
EXPORT_COLUMN_LABELS: dict[str, str] = {
    "equipment_code": "设备编号",
    "name": "设备名称",
    "status": "设备状态",
    "team_name": "归属班组",
    "location_name": "存放位置",
    "owner_name": "QC设备负责人",
    "manufacturer": "生产厂家",
    "model_spec": "规格型号",
    "serial_no": "出厂编号/序列号",
    "asset_no": "固定资产编号",
    "commissioning_date": "启用日期",
    "need_ext_calibration": "是否需要外校",
    "is_ext_physical_send": "是否实物送外",
    "ext_cal_cycle_months": "外校周期(月)",
    "last_ext_cal_date": "上次外部校准",
    "next_ext_cal_date": "下次外部校准",
    "ext_due_state": "外校到期状态",
    "ext_cal_agency": "外部校准机构",
    "ext_cal_basis": "外部校准依据",
    "ext_cal_params": "外部校准参数",
    "ext_planned_cal_date": "外校计划日期",
    "need_int_calibration": "是否需要内校",
    "int_cal_cycle_months": "内校周期(月)",
    "last_int_cal_date": "上次内部校准",
    "next_int_cal_date": "下次内部校准",
    "int_due_state": "内校到期状态",
    "int_cal_basis": "内部校准依据",
    "int_cal_params": "内部校准参数",
    "int_planned_cal_date": "内校计划日期",
    "remarks": "备注",
}

DUE_STATE_LABELS: dict[str, str] = {
    "overdue": "已超期",
    "due_soon": "即将到期",
    "normal": "正常",
    "not_required": "免校",
    "unset": "未设日期",
}

TEMPLATE_HEADERS: list[tuple[str, str]] = [
    ("设备编号", "必填，唯一不可重复"),
    ("设备名称", "必填"),
    ("归属班组", "选填，填写系统飞书部门/班组名称"),
    ("存放位置", "选填，填写设备管理位置名称"),
    ("QC设备负责人", "选填，填写系统用户姓名"),
    ("设备状态", "必填：正常 / 运行 / 维修 / 退役 / 其他，默认「正常」"),
    ("生产厂家", "选填"),
    ("规格型号", "选填"),
    ("出厂编号/序列号", "选填"),
    ("固定资产编号", "选填"),
    ("启用日期", "选填，YYYY/MM/DD 或 YYYY-MM-DD"),
    ("是否需要外部校准", "是 / 否，默认「是」"),
    ("是否实物送外校准", "是 / 否，选「是」默认提前60天提醒，否则提前30天"),
    ("外部校准周期(月)", "正整数，如 6（半年）/ 12（1年）/ 24（2年）"),
    ("上次外部校准时间", "选填，YYYY/MM/DD 或 YYYY-MM-DD"),
    ("下次外部校准时间", "选填，YYYY/MM/DD 或 YYYY-MM-DD；留空且填了上次+周期将自动推算"),
    ("外部校准机构", "选填"),
    ("外部校准依据", "选填"),
    ("外部校准参数", "选填"),
    ("是否需要内部校准", "是 / 否，默认「否」"),
    ("内部校准周期(月)", "正整数，如 6 / 12"),
    ("上次内部校准时间", "选填，YYYY/MM/DD 或 YYYY-MM-DD"),
    ("下次内部校准时间", "选填，YYYY/MM/DD 或 YYYY-MM-DD"),
    ("内部校准依据", "选填"),
    ("内部校准参数", "选填"),
    ("备注", "选填"),
]


def _save_blob(object_key: str, data: bytes, content_type: str) -> None:
    if storage_is_enabled():
        upload_object(_STORAGE_MODULE, object_key, data, len(data), content_type)
        return
    target = _FALLBACK_DIR / object_key
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def _read_blob(object_key: str) -> bytes:
    if storage_is_enabled():
        obj = get_object(_STORAGE_MODULE, object_key)
        if obj is None:
            raise NotFoundException("文件对象", object_key)
        data, _ = obj
        return data
    target = _FALLBACK_DIR / object_key
    if not target.exists():
        raise NotFoundException("文件对象", object_key)
    return target.read_bytes()


# 统一 Excel 样式基线（对齐《化测仪器校准清单》：全列宽 19、首行即表头、无填充无边框无冻结）
_EXCEL_COL_WIDTH: float = 19.0
_EXCEL_HEADER_ROW_HEIGHT: float = 13.0
_EXCEL_DATA_ROW_HEIGHT: float = 25.5
_TEMPLATE_PRESET_MAX_ROW: int = 101
_EXCEL_DATE_NUMBER_FORMAT: str = "yyyy/MM/dd"
_EXCEL_HEADER_FONT = Font(name="Calibri", size=10, bold=False)
_EXCEL_HEADER_ALIGNMENT = Alignment(vertical="center")
_EXCEL_DATA_FONT = Font(name="DengXian", size=11, bold=False)


def _configure_sheet_column_widths(ws: Any, col_count: int, width: float = _EXCEL_COL_WIDTH) -> None:
    """统一设置所有主表列宽（write_only 模式下必须在首次 append 之前调用）."""
    for col_idx in range(1, col_count + 1):
        ws.column_dimensions[get_column_letter(col_idx)].width = width


def _normalize_excel_cell_value(val: Any) -> Any:
    """防御性规整日期类型：先判 datetime 转 date，避免时区 datetime 触发 openpyxl 异常."""
    if isinstance(val, datetime):
        return val.date()
    return val


def _make_write_only_header_row(ws: Any, headers: list[str]) -> list[WriteOnlyCell]:
    cells: list[WriteOnlyCell] = []
    for title in headers:
        cell = WriteOnlyCell(ws, value=title)
        cell.font = _EXCEL_HEADER_FONT
        cell.alignment = _EXCEL_HEADER_ALIGNMENT
        cells.append(cell)
    return cells


def _make_write_only_data_row(ws: Any, values: list[Any]) -> list[WriteOnlyCell]:
    cells: list[WriteOnlyCell] = []
    for raw_val in values:
        val = _normalize_excel_cell_value(raw_val)
        cell = WriteOnlyCell(ws, value=val)
        cell.font = _EXCEL_DATA_FONT
        if isinstance(val, date):
            cell.number_format = _EXCEL_DATE_NUMBER_FORMAT
        cells.append(cell)
    return cells


def _append_styled_header_row(ws: Any, headers: list[str], *, row_idx: int = 1) -> None:
    ws.row_dimensions[row_idx].height = _EXCEL_HEADER_ROW_HEIGHT
    ws.append(_make_write_only_header_row(ws, headers))


def _append_styled_data_row(ws: Any, row_idx: int, values: list[Any]) -> None:
    ws.row_dimensions[row_idx].height = _EXCEL_DATA_ROW_HEIGHT
    ws.append(_make_write_only_data_row(ws, values))


def generate_import_template() -> bytes:
    """生成标准 QC 设备导入模板（样式与列宽对齐《化测仪器校准清单》，含填写说明表）."""
    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "QC设备导入模板"

    _configure_sheet_column_widths(ws, len(TEMPLATE_HEADERS))
    ws.row_dimensions[1].height = _EXCEL_HEADER_ROW_HEIGHT
    for col_idx, (title, _desc) in enumerate(TEMPLATE_HEADERS, start=1):
        cell = ws.cell(row=1, column=col_idx, value=title)
        cell.font = _EXCEL_HEADER_FONT
        cell.alignment = _EXCEL_HEADER_ALIGNMENT

    # 仅给 1 行中性结构示例（不虚构厂区楼栋/假规程）
    sample_row: list[Any] = [
        "EXAMPLE-001",
        "示例设备（导入前请删除本行）",
        "",
        "",
        "",
        "正常",
        "",
        "",
        "",
        "",
        date(2026, 1, 1),
        "是",
        "否",
        12,
        date(2026, 1, 1),
        date(2026, 12, 31),
        "",
        "",
        "",
        "否",
        "",
        "",
        "",
        "",
        "",
        "",
    ]
    for row_idx in range(2, _TEMPLATE_PRESET_MAX_ROW + 1):
        ws.row_dimensions[row_idx].height = _EXCEL_DATA_ROW_HEIGHT
    for col_idx, raw_val in enumerate(sample_row, start=1):
        val = _normalize_excel_cell_value(raw_val)
        cell = ws.cell(row=2, column=col_idx, value=val)
        cell.font = _EXCEL_DATA_FONT
        if isinstance(val, date):
            cell.number_format = _EXCEL_DATE_NUMBER_FORMAT

    ws_help = wb.create_sheet(title="填写说明")
    ws_help.append(["列名", "填写要求与说明"])
    ws_help.row_dimensions[1].height = _EXCEL_HEADER_ROW_HEIGHT
    for col_idx in (1, 2):
        h_cell = ws_help.cell(row=1, column=col_idx)
        h_cell.font = _EXCEL_HEADER_FONT
        h_cell.alignment = _EXCEL_HEADER_ALIGNMENT
    ws_help.column_dimensions["A"].width = 24
    ws_help.column_dimensions["B"].width = 64
    for title, desc in TEMPLATE_HEADERS:
        ws_help.append([title, desc])
    ws_help.append(["兼容提示", "也直接支持导入现行 15 列《化测仪器校准清单》表头格式，系统将自动映射字段并校验。"])
    for r_idx in range(2, ws_help.max_row + 1):
        ws_help.row_dimensions[r_idx].height = _EXCEL_DATA_ROW_HEIGHT
        for col_idx in (1, 2):
            ws_help.cell(row=r_idx, column=col_idx).font = _EXCEL_DATA_FONT

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


_NEWLINE_ADJ_SEP_RE = re.compile(r"([+/\-])\s*[\r\n]+\s*|\s*[\r\n]+\s*([+/\-])")
_ANY_WHITESPACE_RE = re.compile(r"\s+")

# 看板方向专属导出列集（外校清单不混入内校列，内校清单不混入外校列）
DUE_EXTERNAL_EXPORT_COLUMNS: list[str] = [
    "equipment_code",
    "name",
    "status",
    "team_name",
    "location_name",
    "owner_name",
    "manufacturer",
    "model_spec",
    "serial_no",
    "need_ext_calibration",
    "is_ext_physical_send",
    "ext_cal_cycle_months",
    "last_ext_cal_date",
    "next_ext_cal_date",
    "ext_due_state",
    "ext_cal_agency",
    "ext_cal_basis",
    "ext_cal_params",
    "ext_planned_cal_date",
    "remarks",
]

DUE_INTERNAL_EXPORT_COLUMNS: list[str] = [
    "equipment_code",
    "name",
    "status",
    "team_name",
    "location_name",
    "owner_name",
    "manufacturer",
    "model_spec",
    "serial_no",
    "need_int_calibration",
    "int_cal_cycle_months",
    "last_int_cal_date",
    "next_int_cal_date",
    "int_due_state",
    "int_cal_basis",
    "int_cal_params",
    "int_planned_cal_date",
    "remarks",
]


def _clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s in _PLACEHOLDER_STRINGS:
        return None
    return s


def _normalize_equipment_code(val: Any) -> tuple[str | None, bool]:
    """清理设备编号内部换行与多余空白，返回 (清洗后编号, 是否发生清洗)."""
    raw = _clean_str(val)
    if raw is None:
        return None, False
    if "\n" not in raw and "\r" not in raw:
        return raw, False
    step1 = _NEWLINE_ADJ_SEP_RE.sub(lambda m: m.group(1) or m.group(2) or "", raw)
    cleaned = _ANY_WHITESPACE_RE.sub(" ", step1).strip()
    return cleaned, cleaned != raw


def _parse_bool_cell(val: Any, field_label: str) -> tuple[bool | None, str | None]:
    """解析布尔枚举列：空白/占位符返回 (None, None)，非法文本返回行级错误."""
    s = _clean_str(val)
    if s is None:
        return None, None
    low = s.lower()
    if low in {"是", "true", "1", "yes", "y", "需要"}:
        return True, None
    if low in {"否", "false", "0", "no", "n", "不需要", "无需", "免校"}:
        return False, None
    return None, f"「{field_label}」枚举值无效（{s}），请填写「是」或「否」"


def _parse_date_cell(val: Any, field_label: str) -> tuple[date | None, str | None]:
    if val is None:
        return None, None
    if isinstance(val, datetime):
        parsed = val.date()
    elif isinstance(val, date):
        parsed = val
    else:
        s = _clean_str(val)
        if s is None:
            return None, None
        parsed_opt: date | None = None
        for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d", "%Y%m%d"):
            try:
                parsed_opt = datetime.strptime(s[:10], fmt).date()
                break
            except ValueError:
                continue
        if parsed_opt is None:
            return None, f"{field_label}日期格式错误（{s}），请使用 YYYY-MM-DD 或 YYYY/MM/DD"
        parsed = parsed_opt

    # 拦截真实样本中 Excel 空值公式产物 1900-12-29 或极早期错误日期
    if parsed.year < 1950:
        return None, f"{field_label}出现异常日期（{parsed.isoformat()}，疑似 Excel 公式空值异常），请清空或修正"
    return parsed, None


def _parse_cycle_months(val: Any, field_label: str) -> tuple[int | None, str | None]:
    s = _clean_str(val)
    if s is None:
        return None, None
    low = s.replace(" ", "")
    if low in {"半年", "每半年", "0.5年", "6个月", "6月"}:
        return 6, None
    if low in {"1年", "一年", "每年", "12个月", "12月"}:
        return 12, None
    if low in {"2年", "两年", "24个月", "24月"}:
        return 24, None
    if low.endswith("年"):
        try:
            years = int(low[:-1])
            if 1 <= years <= 20:
                return years * 12, None
        except ValueError:
            pass
    if low.endswith("个月") or low.endswith("月"):
        num_str = low.replace("个月", "").replace("月", "")
        try:
            months = int(num_str)
            if 1 <= months <= 240:
                return months, None
        except ValueError:
            pass
    try:
        num = int(float(low))
        if 1 <= num <= 240:
            return num, None
    except ValueError:
        pass
    return None, f"{field_label}格式无效（{s}），请填写正整数月数或「半年/1年/2年」"


def _flatten_location_tree(nodes: list[dict[str, Any]]) -> dict[str, tuple[uuid.UUID, str]]:
    mapping: dict[str, tuple[uuid.UUID, str]] = {}

    def _walk(items: list[dict[str, Any]], prefix: str) -> None:
        for item in items:
            uid = uuid.UUID(str(item["id"]))
            name = str(item["name"]).strip()
            full_path = f"{prefix}/{name}" if prefix else name
            mapping[name] = (uid, name)
            mapping[full_path] = (uid, full_path)
            _walk(item.get("children") or [], full_path)

    _walk(nodes, "")
    return mapping


async def create_import_batch_and_schedule_parse(
    db: AsyncSession,
    *,
    file_name: str,
    file_bytes: bytes,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
    default_team_dept_id: uuid.UUID | None = None,
) -> QcImportBatchStatus:
    """阶段一入口：保存原文件到对象存储并提交异步解析校验任务（5 秒红线安全）."""
    if not file_bytes:
        raise BadRequestException("上传文件为空")
    lower = file_name.lower()
    if not (lower.endswith(".xlsx") or lower.endswith(".xlsm")):
        raise BadRequestException("仅支持 .xlsx 格式的 Excel 文件")
    if default_team_dept_id is not None and not scope.can_edit_team(default_team_dept_id, None):
        raise ForbiddenException("无权选择非本班组作为默认导入归属班组")

    batch_id = uuid.uuid4()
    object_key = f"qc_equipment/imports/{batch_id}/{file_name}"
    _save_blob(
        object_key,
        file_bytes,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )

    batch = QcEquipmentImportBatch(
        id=batch_id,
        file_name=file_name,
        file_object_key=object_key,
        status="parsing",
        created_by=operator_id,
        created_by_name=operator_name,
        expires_at=datetime.now(UTC) + timedelta(hours=24),
    )
    db.add(batch)
    await db.commit()

    async def _parse_runner(job_id: uuid.UUID) -> dict[str, Any]:
        return await _execute_import_parse(
            batch_id=batch_id,
            scope=scope,
            default_team_dept_id=default_team_dept_id,
        )

    job_id = await submit_job("quality.qc-equipment-import-parse", _parse_runner)
    batch.parse_job_id = job_id
    await db.commit()
    await db.refresh(batch)
    return QcImportBatchStatus.model_validate(batch)


async def _execute_import_parse(
    *,
    batch_id: uuid.UUID,
    scope: TeamEditScope,
    default_team_dept_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    async with async_session_factory() as db:
        batch = await repo.get_import_batch(db, batch_id)
        if batch is None:
            return {"status": "missing"}
        try:
            file_bytes = _read_blob(batch.file_object_key)
            settings = await load_qc_equipment_settings(db)

            # 预加载部门、位置、用户映射（零 N+1）
            dept_rows = await hr_public_api.list_visible_department_options(db)
            dept_by_name: dict[str, tuple[uuid.UUID, str]] = {
                str(d["name"]).strip(): (d["id"], str(d["name"]).strip()) for d in dept_rows if d.get("name")
            }
            dept_by_id: dict[uuid.UUID, tuple[uuid.UUID, str]] = {
                d["id"]: (d["id"], str(d["name"]).strip()) for d in dept_rows if d.get("id") and d.get("name")
            }
            default_team_hit = dept_by_id.get(default_team_dept_id) if default_team_dept_id else None
            loc_tree = await equipment_public_api.get_location_tree(db)
            loc_by_name = _flatten_location_tree(loc_tree)

            from app.platform.identity.models import User

            user_res = await db.execute(
                select(User.id, User.name, User.username).where(
                    User.is_deleted.is_(False),
                    User.status == "active",
                )
            )
            user_by_name: dict[str, tuple[uuid.UUID, str]] = {}
            for uid, user_name, username in user_res.all():
                if user_name and user_name.strip():
                    user_by_name[user_name.strip()] = (uid, user_name.strip())
                if username and username.strip():
                    user_by_name.setdefault(username.strip(), (uid, (user_name or username).strip()))

            wb = load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
            try:
                ws = wb.active
                if ws is None:
                    raise BadRequestException("Excel 文件中未找到有效工作表")
                # ISS-30：重置工作表维度，兼容 WPS/Excel 声明 <dimension ref="A1"/> 的真实台账文件
                ws.reset_dimensions()
                sheet_title = (ws.title or "").strip()
                sheet_team_hit = dept_by_name.get(sheet_title) if sheet_title else None

                rows_iter = ws.iter_rows(values_only=True)
                header_row = next(rows_iter, None)
                if not header_row:
                    raise BadRequestException("Excel 第一行表头为空")

                col_map: dict[int, str] = {}
                raw_headers: list[str] = []
                for idx, cell_val in enumerate(header_row):
                    h = str(cell_val).strip().replace("\n", "") if cell_val is not None else ""
                    raw_headers.append(h)
                    if not h or h in _IGNORED_HEADERS:
                        continue
                    if h in IMPORT_HEADER_ALIASES:
                        col_map[idx] = IMPORT_HEADER_ALIASES[h]

                if "equipment_code" not in col_map.values() or "name" not in col_map.values():
                    raise BadRequestException("表头必须包含「设备编号」和「设备名称」列")

                # 第一遍读取所有非空行，记录文件内重复编号（统一经 _normalize_equipment_code 清洗）
                raw_entries: list[tuple[int, dict[str, Any], dict[str, Any]]] = []
                code_counts: dict[str, int] = {}
                for row_no, row_vals in enumerate(rows_iter, start=2):
                    if row_vals is None or all(v is None or str(v).strip() == "" for v in row_vals):
                        continue
                    raw_dict: dict[str, Any] = {}
                    mapped: dict[str, Any] = {}
                    for idx, val in enumerate(row_vals):
                        h = raw_headers[idx] if idx < len(raw_headers) else f"col_{idx}"
                        if h:
                            raw_dict[h] = val.isoformat() if isinstance(val, (date, datetime)) else val
                        field_key = col_map.get(idx)
                        if field_key:
                            mapped[field_key] = val
                    code_str, _ = _normalize_equipment_code(mapped.get("equipment_code"))
                    if code_str:
                        code_counts[code_str] = code_counts.get(code_str, 0) + 1
                    raw_entries.append((row_no, raw_dict, mapped))
            finally:
                wb.close()

            # 分批 500 条查库内已有编号（零 N+1）
            all_codes = list(code_counts.keys())
            existing_codes: set[str] = set()
            for i in range(0, len(all_codes), _BATCH_CHUNK_SIZE):
                chunk = all_codes[i : i + _BATCH_CHUNK_SIZE]
                existing_codes |= await repo.find_existing_codes(db, chunk)

            valid_count = 0
            warning_count = 0
            error_count = 0
            staged_rows: list[QcEquipmentImportRow] = []

            for row_no, raw_dict, mapped in raw_entries:
                errors: list[str] = []
                warnings: list[str] = []

                eq_code, code_cleaned = _normalize_equipment_code(mapped.get("equipment_code"))
                eq_name = _clean_str(mapped.get("name"))
                if not eq_code:
                    errors.append("缺少必填项「设备编号」")
                elif len(eq_code) > 100:
                    errors.append("「设备编号」长度超过 100 字符")
                else:
                    if code_cleaned:
                        warnings.append(f"设备编号含换行符，已自动清洗为「{eq_code}」")
                    if code_counts.get(eq_code, 0) > 1:
                        errors.append(f"本次导入文件内存在重复设备编号：{eq_code}")
                    if eq_code in existing_codes:
                        errors.append(f"设备编号 {eq_code} 在系统台账中已存在")

                if not eq_name:
                    errors.append("缺少必填项「设备名称」")
                elif len(eq_name) > 200:
                    errors.append("「设备名称」长度超过 200 字符")

                remarks = _clean_str(mapped.get("remarks"))
                remarks_text = remarks or ""

                # 状态解析：优先显式设备状态列，其次兼容现行表「是否在使用」与备注「已报废」
                raw_status = _clean_str(mapped.get("status"))
                raw_in_use = _clean_str(mapped.get("is_in_use"))
                status_val = QcEquipmentStatus.NORMAL.value
                if raw_status:
                    mapped_status = STATUS_TEXT_MAP.get(raw_status) or STATUS_TEXT_MAP.get(raw_status.lower())
                    if mapped_status is None:
                        errors.append(f"设备状态「{raw_status}」不在枚举范围内（正常/运行/维修/退役/其他）")
                    else:
                        status_val = mapped_status
                elif raw_in_use and raw_in_use in {"否", "false", "0", "停用", "退役", "报废"}:
                    status_val = QcEquipmentStatus.RETIRED.value
                    warnings.append("根据「是否在使用=否」自动识别状态为「退役」")
                elif "已报废" in remarks_text or "不再校准" in remarks_text:
                    status_val = QcEquipmentStatus.RETIRED.value
                    warnings.append("根据备注含「已报废/不再校准」自动识别状态为「退役」")

                # 日期解析（拦截 1900-12-29）
                comm_date, err = _parse_date_cell(mapped.get("commissioning_date"), "启用日期")
                if err:
                    errors.append(err)
                last_ext, err = _parse_date_cell(mapped.get("last_ext_cal_date"), "上次外部校准时间")
                if err:
                    errors.append(err)
                next_ext, err = _parse_date_cell(mapped.get("next_ext_cal_date"), "下次外部校准时间")
                if err:
                    errors.append(err)
                last_int, err = _parse_date_cell(mapped.get("last_int_cal_date"), "上次内部校准时间")
                if err:
                    errors.append(err)
                next_int, err = _parse_date_cell(mapped.get("next_int_cal_date"), "下次内部校准时间")
                if err:
                    errors.append(err)

                # 外/内校开关与实物送外识别（ISS-12：非法布尔文本直接报错拦截）
                need_ext, err = _parse_bool_cell(mapped.get("need_ext_calibration"), "是否需要外部校准")
                if err:
                    errors.append(err)
                elif need_ext is None:
                    if "无需校准" in remarks_text or "免校" in remarks_text:
                        need_ext = False
                        warnings.append("根据备注含「无需校准」自动设为无需外部校准")
                    else:
                        need_ext = True

                is_phys, err = _parse_bool_cell(mapped.get("is_ext_physical_send"), "是否实物送外校准")
                if err:
                    errors.append(err)
                elif is_phys is None:
                    if "实物需送外" in remarks_text or "送外校准" in remarks_text:
                        is_phys = True
                        warnings.append("根据备注自动标记「实物需送外校准（提前60天提醒）」")
                    else:
                        is_phys = False

                need_int, err = _parse_bool_cell(mapped.get("need_int_calibration"), "是否需要内部校准")
                if err:
                    errors.append(err)
                elif need_int is None:
                    need_int = bool(last_int or next_int or _clean_str(mapped.get("int_cal_basis")))

                ext_cycle, err = _parse_cycle_months(mapped.get("ext_cal_cycle_months"), "外部校准周期")
                if err:
                    errors.append(err)
                elif ext_cycle is None:
                    if "效期2年" in remarks_text or "周期2年" in remarks_text or "两年" in remarks_text:
                        ext_cycle = 24
                        warnings.append("根据备注自动识别外部校准周期为 24 个月（2年）")
                    elif "每半年" in remarks_text or "半年" in remarks_text:
                        ext_cycle = 6
                        warnings.append("根据备注自动识别外部校准周期为 6 个月（半年）")

                int_cycle, err = _parse_cycle_months(mapped.get("int_cal_cycle_months"), "内部校准周期")
                if err:
                    errors.append(err)

                if next_ext is None and last_ext and ext_cycle:
                    next_ext = add_months(last_ext, ext_cycle)
                if next_int is None and last_int and int_cycle:
                    next_int = add_months(last_int, int_cycle)

                # Q10 周期偏差仅 warning 不拦截
                if w := check_cycle_deviation_warning(
                    label="外部校准",
                    last_date=last_ext,
                    next_date=next_ext,
                    cycle_months=ext_cycle,
                    warn_days=settings.cycle_deviation_warn_days,
                ):
                    warnings.append(w)
                if w := check_cycle_deviation_warning(
                    label="内部校准",
                    last_date=last_int,
                    next_date=next_int,
                    cycle_months=int_cycle,
                    warn_days=settings.cycle_deviation_warn_days,
                ):
                    warnings.append(w)

                # 班组匹配 3 级兜底（ISS-13）：行内列 > 上传默认班组 > Sheet 名命中部门树
                team_raw = _clean_str(mapped.get("team_name"))
                team_id: uuid.UUID | None = None
                team_name = team_raw
                if team_raw:
                    hit = dept_by_name.get(team_raw)
                    if hit:
                        team_id, team_name = hit
                    else:
                        warnings.append(f"班组「{team_raw}」未命中飞书部门树，将以文本形式保留")
                elif default_team_hit is not None:
                    team_id, team_name = default_team_hit
                    warnings.append(f"Excel 无归属班组列，已自动采用默认导入班组「{team_name}」")
                elif sheet_team_hit is not None:
                    team_id, team_name = sheet_team_hit
                    warnings.append(f"Excel 无归属班组列，已按工作表名自动匹配班组「{team_name}」")

                # 非管理员校验本班组编辑权（阻断 #1）
                if not scope.can_edit_team(team_id, team_name):
                    errors.append("无权导入非本班组设备（跨班组导入请联系管理员）")

                loc_raw = _clean_str(mapped.get("location_name"))
                loc_id: uuid.UUID | None = None
                loc_name = loc_raw
                if loc_raw:
                    hit_loc = loc_by_name.get(loc_raw)
                    if hit_loc:
                        loc_id, loc_name = hit_loc
                    else:
                        warnings.append(f"位置「{loc_raw}」未命中设备位置树，将以文本形式保留")

                owner_raw = _clean_str(mapped.get("owner_name"))
                owner_id: uuid.UUID | None = None
                owner_name = owner_raw
                if owner_raw:
                    hit_user = user_by_name.get(owner_raw)
                    if hit_user:
                        owner_id, owner_name = hit_user
                    else:
                        warnings.append(f"负责人「{owner_raw}」未命中系统用户，请入库后补选以接收飞书提醒")

                row_status = "error" if errors else ("warning" if warnings else "valid")
                if row_status == "error":
                    error_count += 1
                elif row_status == "warning":
                    warning_count += 1
                else:
                    valid_count += 1

                normalized = {
                    "equipment_code": eq_code,
                    "name": eq_name,
                    "manufacturer": _clean_str(mapped.get("manufacturer")),
                    "model_spec": _clean_str(mapped.get("model_spec")),
                    "serial_no": _clean_str(mapped.get("serial_no")),
                    "asset_no": _clean_str(mapped.get("asset_no")),
                    "commissioning_date": comm_date.isoformat() if comm_date else None,
                    "team_dept_id": str(team_id) if team_id else None,
                    "team_name": team_name,
                    "location_id": str(loc_id) if loc_id else None,
                    "location_name": loc_name,
                    "owner_user_id": str(owner_id) if owner_id else None,
                    "owner_name": owner_name,
                    "status": status_val,
                    "remarks": remarks,
                    "need_ext_calibration": need_ext,
                    "is_ext_physical_send": is_phys,
                    "ext_cal_cycle_months": ext_cycle,
                    "last_ext_cal_date": last_ext.isoformat() if last_ext else None,
                    "next_ext_cal_date": next_ext.isoformat() if next_ext else None,
                    "ext_cal_agency": _clean_str(mapped.get("ext_cal_agency")),
                    "ext_cal_basis": _clean_str(mapped.get("ext_cal_basis")),
                    "ext_cal_params": _clean_str(mapped.get("ext_cal_params")),
                    "need_int_calibration": need_int,
                    "int_cal_cycle_months": int_cycle,
                    "last_int_cal_date": last_int.isoformat() if last_int else None,
                    "next_int_cal_date": next_int.isoformat() if next_int else None,
                    "int_cal_basis": _clean_str(mapped.get("int_cal_basis")),
                    "int_cal_params": _clean_str(mapped.get("int_cal_params")),
                }

                staged_rows.append(
                    QcEquipmentImportRow(
                        batch_id=batch_id,
                        row_no=row_no,
                        status=row_status,
                        equipment_code=eq_code,
                        equipment_name=eq_name,
                        raw_data=raw_dict,
                        normalized_data=normalized,
                        errors=errors,
                        warnings=warnings,
                    )
                )

                if len(staged_rows) >= _BATCH_CHUNK_SIZE:
                    db.add_all(staged_rows)
                    await db.flush()
                    staged_rows.clear()

            if staged_rows:
                db.add_all(staged_rows)
                await db.flush()

            batch.total_rows = len(raw_entries)
            batch.valid_rows = valid_count
            batch.warning_rows = warning_count
            batch.error_rows = error_count
            batch.status = "validated"
            await db.commit()
            return {
                "batch_id": str(batch_id),
                "total_rows": batch.total_rows,
                "valid_rows": valid_count,
                "warning_rows": warning_count,
                "error_rows": error_count,
            }
        except Exception as exc:
            logger.exception("QC 设备导入解析失败", extra={"batch_id": str(batch_id)})
            await db.rollback()
            batch = await repo.get_import_batch(db, batch_id)
            if batch is not None:
                batch.status = "failed"
                batch.error_message = str(exc)
                await db.commit()
            raise


def _assert_batch_access(batch: QcEquipmentImportBatch, operator_id: uuid.UUID, scope: TeamEditScope) -> None:
    if scope.is_admin:
        return
    if batch.created_by != operator_id:
        raise ForbiddenException("无权访问他人的导入批次")


async def get_import_batch_status(
    db: AsyncSession,
    *,
    batch_id: uuid.UUID,
    operator_id: uuid.UUID,
    scope: TeamEditScope,
) -> QcImportBatchStatus:
    batch = await repo.get_import_batch(db, batch_id)
    if batch is None:
        raise NotFoundException("导入批次", str(batch_id))
    _assert_batch_access(batch, operator_id, scope)
    return QcImportBatchStatus.model_validate(batch)


async def confirm_import_batch(
    db: AsyncSession,
    *,
    batch_id: uuid.UUID,
    include_warnings: bool,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
) -> QcImportBatchStatus:
    """阶段二入口：二次确认后仅导入通过行（异步任务入库）."""
    batch = await repo.get_import_batch(db, batch_id)
    if batch is None:
        raise NotFoundException("导入批次", str(batch_id))
    _assert_batch_access(batch, operator_id, scope)
    if batch.status != "validated":
        raise BadRequestException(f"当前批次状态（{batch.status}）不允许确认入库")
    eligible = batch.valid_rows + (batch.warning_rows if include_warnings else 0)
    if eligible <= 0:
        raise BadRequestException("当前批次没有可入库的通过行")

    batch.status = "importing"
    batch.confirmed_by = operator_id
    batch.confirmed_at = datetime.now(UTC)
    await db.commit()

    async def _commit_runner(job_id: uuid.UUID) -> dict[str, Any]:
        return await _execute_import_commit(
            batch_id=batch_id,
            include_warnings=include_warnings,
            operator_id=operator_id,
            operator_name=operator_name,
            scope=scope,
        )

    job_id = await submit_job("quality.qc-equipment-import-commit", _commit_runner)
    batch.commit_job_id = job_id
    await db.commit()
    await db.refresh(batch)
    return QcImportBatchStatus.model_validate(batch)


def _opt_date(val: Any) -> date | None:
    if not val:
        return None
    if isinstance(val, date):
        return val
    return date.fromisoformat(str(val))


def _opt_uuid(val: Any) -> uuid.UUID | None:
    if not val:
        return None
    return uuid.UUID(str(val))


async def _execute_import_commit(
    *,
    batch_id: uuid.UUID,
    include_warnings: bool,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
) -> dict[str, Any]:
    async with async_session_factory() as db:
        batch = await repo.get_import_batch(db, batch_id)
        if batch is None:
            return {"status": "missing"}
        try:
            target_statuses = ["valid", "warning"] if include_warnings else ["valid"]
            res = await db.execute(
                select(QcEquipmentImportRow)
                .where(
                    QcEquipmentImportRow.batch_id == batch_id,
                    QcEquipmentImportRow.status.in_(target_statuses),
                )
                .order_by(QcEquipmentImportRow.row_no.asc())
            )
            rows = list(res.scalars().all())

            imported_count = 0
            conflict_count = 0

            for row in rows:
                norm = row.normalized_data or {}
                team_id = _opt_uuid(norm.get("team_dept_id"))
                team_name = norm.get("team_name")
                if not scope.can_edit_team(team_id, team_name):
                    row.status = "error"
                    row.errors = [*(row.errors or []), "二次复核失败：无权导入非本班组设备"]
                    conflict_count += 1
                    continue

                eq = QcEquipment(
                    equipment_code=str(norm["equipment_code"]),
                    name=str(norm["name"]),
                    manufacturer=norm.get("manufacturer"),
                    model_spec=norm.get("model_spec"),
                    serial_no=norm.get("serial_no"),
                    asset_no=norm.get("asset_no"),
                    commissioning_date=_opt_date(norm.get("commissioning_date")),
                    team_dept_id=team_id,
                    team_name=team_name,
                    location_id=_opt_uuid(norm.get("location_id")),
                    location_name=norm.get("location_name"),
                    owner_user_id=_opt_uuid(norm.get("owner_user_id")),
                    owner_name=norm.get("owner_name"),
                    status=str(norm.get("status") or QcEquipmentStatus.NORMAL.value),
                    remarks=norm.get("remarks"),
                    need_ext_calibration=bool(norm.get("need_ext_calibration", True)),
                    is_ext_physical_send=bool(norm.get("is_ext_physical_send", False)),
                    ext_cal_cycle_months=norm.get("ext_cal_cycle_months"),
                    last_ext_cal_date=_opt_date(norm.get("last_ext_cal_date")),
                    next_ext_cal_date=_opt_date(norm.get("next_ext_cal_date")),
                    ext_cal_agency=norm.get("ext_cal_agency"),
                    ext_cal_basis=norm.get("ext_cal_basis"),
                    ext_cal_params=norm.get("ext_cal_params"),
                    need_int_calibration=bool(norm.get("need_int_calibration", False)),
                    int_cal_cycle_months=norm.get("int_cal_cycle_months"),
                    last_int_cal_date=_opt_date(norm.get("last_int_cal_date")),
                    next_int_cal_date=_opt_date(norm.get("next_int_cal_date")),
                    int_cal_basis=norm.get("int_cal_basis"),
                    int_cal_params=norm.get("int_cal_params"),
                    created_by=operator_id,
                    updated_by=operator_id,
                )
                try:
                    async with db.begin_nested():
                        db.add(eq)
                        await db.flush()
                        record_audit_log(
                            db,
                            action="create",
                            operator_id=operator_id,
                            operator_name=operator_name,
                            source="import",
                            equipment=eq,
                            summary=f"批量导入新增设备（文件：{batch.file_name}，第 {row.row_no} 行）",
                            batch_id=batch_id,
                        )
                    row.status = "imported"
                    imported_count += 1
                except IntegrityError:
                    row.status = "error"
                    conflict_msg = f"并发冲突：设备编号 {norm.get('equipment_code')} 已被其他批次录入"
                    row.errors = [*(row.errors or []), conflict_msg]
                    conflict_count += 1

            batch.imported_rows = imported_count
            batch.error_rows = batch.error_rows + conflict_count
            batch.status = "completed"

            record_audit_log(
                db,
                action="batch_import",
                operator_id=operator_id,
                operator_name=operator_name,
                source="import",
                summary=(
                    f"批量导入完成：文件《{batch.file_name}》，"
                    f"共 {batch.total_rows} 行，成功入库 {imported_count} 行，失败 {batch.error_rows} 行"
                ),
                batch_id=batch_id,
            )
            await db.commit()
            return {"batch_id": str(batch_id), "imported_rows": imported_count, "error_rows": batch.error_rows}
        except Exception as exc:
            logger.exception("QC 设备批量导入入库失败", extra={"batch_id": str(batch_id)})
            await db.rollback()
            batch = await repo.get_import_batch(db, batch_id)
            if batch is not None:
                batch.status = "failed"
                batch.error_message = str(exc)
                await db.commit()
            raise


async def generate_failed_rows_xlsx(
    db: AsyncSession,
    *,
    batch_id: uuid.UUID,
    operator_id: uuid.UUID,
    scope: TeamEditScope,
) -> tuple[bytes, str]:
    batch = await repo.get_import_batch(db, batch_id)
    if batch is None:
        raise NotFoundException("导入批次", str(batch_id))
    _assert_batch_access(batch, operator_id, scope)

    res = await db.execute(
        select(QcEquipmentImportRow)
        .where(QcEquipmentImportRow.batch_id == batch_id, QcEquipmentImportRow.status == "error")
        .order_by(QcEquipmentImportRow.row_no.asc())
    )
    failed_rows = list(res.scalars().all())
    if not failed_rows:
        raise BadRequestException("该批次没有失败行需要导出")

    wb = Workbook(write_only=True)
    ws = wb.create_sheet(title="失败行修正表")

    # 收集所有原始列头并附错误原因
    raw_keys: list[str] = []
    for r in failed_rows:
        for k in (r.raw_data or {}).keys():
            if k not in raw_keys:
                raw_keys.append(k)
    headers = ["原行号", "错误原因", "提示", *raw_keys]
    _configure_sheet_column_widths(ws, len(headers))
    _append_styled_header_row(ws, headers)
    for row_idx, r in enumerate(failed_rows, start=2):
        raw = r.raw_data or {}
        _append_styled_data_row(
            ws,
            row_idx,
            [
                r.row_no,
                "；".join(r.errors or []),
                "；".join(r.warnings or []),
                *[raw.get(k, "") for k in raw_keys],
            ],
        )

    buf = io.BytesIO()
    wb.save(buf)
    stem = Path(batch.file_name).stem
    return buf.getvalue(), f"{stem}_失败行修正.xlsx"


# ── 异步流式导出（write_only=True + MinIO + ALCOA+ 留痕） ─────────────


async def create_export_task(
    db: AsyncSession,
    *,
    payload: QcExportCreateRequest,
    operator_id: uuid.UUID,
    operator_name: str,
) -> QcExportTaskStatus:
    """创建异步导出任务（5 秒 HTTP 红线安全）."""
    columns: list[str]
    if payload.columns:
        valid_set = set(ALL_LEDGER_COLUMNS)
        columns = [c for c in payload.columns if c in valid_set]
    elif payload.mode == "due_external":
        columns = list(DUE_EXTERNAL_EXPORT_COLUMNS)
    elif payload.mode == "due_internal":
        columns = list(DUE_INTERNAL_EXPORT_COLUMNS)
    elif payload.use_user_view and payload.mode == "ledger":
        view = await get_user_view(db, operator_id)
        columns = view.visible_columns
    else:
        columns = list(ALL_LEDGER_COLUMNS)

    if not columns:
        columns = list(ALL_LEDGER_COLUMNS)

    export_id = uuid.uuid4()
    task = QcEquipmentExportTask(
        id=export_id,
        mode=payload.mode,
        filters_snapshot=payload.model_dump(mode="json"),
        columns=columns,
        status="pending",
        created_by=operator_id,
        created_by_name=operator_name,
        expires_at=datetime.now(UTC) + timedelta(hours=24),
    )
    db.add(task)
    await db.commit()

    async def _export_runner(job_id: uuid.UUID) -> dict[str, Any]:
        return await _execute_export_job(export_id=export_id)

    job_id = await submit_job("quality.qc-equipment-export", _export_runner)
    task.job_id = job_id
    await db.commit()
    await db.refresh(task)
    return QcExportTaskStatus.model_validate(task)


def _extract_export_cell(
    eq: QcEquipment,
    col: str,
    *,
    ext_due_state: str,
    ext_days: int | None,
    int_due_state: str,
    int_days: int | None,
) -> Any:
    if col == "status":
        return STATUS_LABELS.get(eq.status, eq.status)
    if col in ("need_ext_calibration", "is_ext_physical_send", "need_int_calibration"):
        return "是" if getattr(eq, col) else "否"
    if col == "ext_due_state":
        label = DUE_STATE_LABELS.get(ext_due_state, ext_due_state)
        return f"{label}（{ext_days}天）" if ext_days is not None else label
    if col == "int_due_state":
        label = DUE_STATE_LABELS.get(int_due_state, int_due_state)
        return f"{label}（{int_days}天）" if int_days is not None else label
    val = getattr(eq, col, None)
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    return "" if val is None else val


async def _execute_export_job(*, export_id: uuid.UUID) -> dict[str, Any]:
    async with async_session_factory() as db:
        task = await repo.get_export_task(db, export_id)
        if task is None:
            return {"status": "missing"}
        try:
            task.status = "running"
            await db.commit()

            settings = await load_qc_equipment_settings(db)
            today = today_shanghai()
            snap = task.filters_snapshot or {}
            req = QcExportCreateRequest.model_validate(snap)

            filters = repo.EquipmentListFilters(
                keyword=req.keyword,
                include_retired=req.include_retired if req.mode == "ledger" else False,
                statuses=req.statuses,
                equipment_code=req.equipment_code,
                name=req.name,
                manufacturer=req.manufacturer,
                model_spec=req.model_spec,
                serial_no=req.serial_no,
                asset_no=req.asset_no,
                ext_cal_agency=req.ext_cal_agency,
                ext_cal_basis=req.ext_cal_basis,
                ext_cal_params=req.ext_cal_params,
                int_cal_basis=req.int_cal_basis,
                int_cal_params=req.int_cal_params,
                remarks=req.remarks,
                team_dept_id=req.team_dept_id,
                location_id=req.location_id,
                owner_user_id=req.owner_user_id,
                need_ext_calibration=True if req.mode == "due_external" else req.need_ext_calibration,
                is_ext_physical_send=req.is_ext_physical_send,
                need_int_calibration=True if req.mode == "due_internal" else req.need_int_calibration,
                ext_cal_cycle_months=req.ext_cal_cycle_months,
                int_cal_cycle_months=req.int_cal_cycle_months,
                ext_due_state=(req.due_state if req.mode == "due_external" else req.ext_due_state),
                ext_due_states=(req.ext_due_states if req.mode == "ledger" else []),
                int_due_state=(req.due_state if req.mode == "due_internal" else req.int_due_state),
                int_due_states=(req.int_due_states if req.mode == "ledger" else []),
                ext_planned_state=req.planned_state if req.mode == "due_external" else None,
                int_planned_state=req.planned_state if req.mode == "due_internal" else None,
                commissioning_from=req.commissioning_from,
                commissioning_to=req.commissioning_to,
                last_ext_from=req.last_ext_from,
                last_ext_to=req.last_ext_to,
                ext_next_from=req.ext_next_from,
                ext_next_to=req.ext_next_to,
                ext_planned_from=req.ext_planned_from,
                ext_planned_to=req.ext_planned_to,
                last_int_from=req.last_int_from,
                last_int_to=req.last_int_to,
                int_next_from=req.int_next_from,
                int_next_to=req.int_next_to,
                int_planned_from=req.int_planned_from,
                int_planned_to=req.int_planned_to,
                selected_ids=req.selected_ids,
            )
            await expand_tree_filters(db, filters)

            wb = Workbook(write_only=True)
            mode_title = {
                "ledger": "QC设备台账",
                "due_external": "外部校准到期清单",
                "due_internal": "内部校准到期清单",
            }.get(task.mode, "QC设备台账")
            wb.properties.creator = task.created_by_name
            wb.properties.lastModifiedBy = task.created_by_name
            wb.properties.title = mode_title
            ws = wb.create_sheet(title=mode_title)

            _configure_sheet_column_widths(ws, max(len(task.columns), 3))
            now_str = datetime.now(SHANGHAI_TZ).strftime("%Y-%m-%d %H:%M:%S")
            # Q17 / ALCOA+：导出文件首行带导出类型、操作人与时间戳
            _append_styled_header_row(
                ws,
                [f"导出类型：{mode_title}", f"导出人：{task.created_by_name}", f"导出时间：{now_str}"],
                row_idx=1,
            )
            _append_styled_header_row(
                ws,
                [EXPORT_COLUMN_LABELS.get(col, col) for col in task.columns],
                row_idx=2,
            )

            page = 1
            exported = 0
            row_idx = 3
            sort_by = req.sort_by or (
                "next_ext_cal_date"
                if req.mode == "due_external"
                else ("next_int_cal_date" if req.mode == "due_internal" else "equipment_code")
            )

            while True:
                rows, total = await repo.list_equipments(
                    db,
                    filters=filters,
                    today=today,
                    ext_remind_days=settings.ext_remind_days,
                    ext_physical_remind_days=settings.ext_physical_remind_days,
                    int_remind_days=settings.int_remind_days,
                    page=page,
                    page_size=_BATCH_CHUNK_SIZE,
                    sort_by=sort_by,
                    sort_order=req.sort_order,
                )
                if not rows:
                    break
                for eq in rows:
                    ext_lead = (
                        settings.ext_physical_remind_days if eq.is_ext_physical_send else settings.ext_remind_days
                    )
                    ext_days, ext_due, _ = compute_calibration_state(
                        status=eq.status,
                        need_cal=eq.need_ext_calibration,
                        next_cal_date=eq.next_ext_cal_date,
                        lead_days=ext_lead,
                        planned_cal_date=eq.ext_planned_cal_date,
                        today=today,
                    )
                    int_days, int_due, _ = compute_calibration_state(
                        status=eq.status,
                        need_cal=eq.need_int_calibration,
                        next_cal_date=eq.next_int_cal_date,
                        lead_days=settings.int_remind_days,
                        planned_cal_date=eq.int_planned_cal_date,
                        today=today,
                    )
                    _append_styled_data_row(
                        ws,
                        row_idx,
                        [
                            _extract_export_cell(
                                eq,
                                col,
                                ext_due_state=ext_due,
                                ext_days=ext_days,
                                int_due_state=int_due,
                                int_days=int_days,
                            )
                            for col in task.columns
                        ],
                    )
                    row_idx += 1
                    exported += 1
                if page * _BATCH_CHUNK_SIZE >= total:
                    break
                page += 1

            buf = io.BytesIO()
            wb.save(buf)
            xlsx_bytes = buf.getvalue()

            ts_tag = datetime.now(SHANGHAI_TZ).strftime("%Y%m%d_%H%M%S")
            file_name = f"{mode_title}_{ts_tag}.xlsx"
            object_key = f"qc_equipment/exports/{export_id}/{file_name}"
            _save_blob(
                object_key,
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )

            task.status = "done"
            task.row_count = exported
            task.file_name = file_name
            task.file_object_key = object_key

            record_audit_log(
                db,
                action="export",
                operator_id=task.created_by,
                operator_name=task.created_by_name,
                source="web",
                summary=f"导出《{file_name}》（共 {exported} 条，{len(task.columns)} 列）",
                batch_id=export_id,
            )
            await db.commit()
            return {"export_id": str(export_id), "row_count": exported, "file_name": file_name}
        except Exception as exc:
            logger.exception("QC 设备导出失败", extra={"export_id": str(export_id)})
            await db.rollback()
            task = await repo.get_export_task(db, export_id)
            if task is not None:
                task.status = "failed"
                task.error_message = str(exc)
                await db.commit()
            raise


async def get_export_task_status(
    db: AsyncSession,
    *,
    export_id: uuid.UUID,
    operator_id: uuid.UUID,
    scope: TeamEditScope,
) -> QcExportTaskStatus:
    task = await repo.get_export_task(db, export_id)
    if task is None:
        raise NotFoundException("导出任务", str(export_id))
    if not scope.is_admin and task.created_by != operator_id:
        raise ForbiddenException("无权访问他人的导出任务")
    return QcExportTaskStatus.model_validate(task)


async def download_export_file(
    db: AsyncSession,
    *,
    export_id: uuid.UUID,
    operator_id: uuid.UUID,
    scope: TeamEditScope,
) -> tuple[bytes, str]:
    task = await repo.get_export_task(db, export_id)
    if task is None:
        raise NotFoundException("导出任务", str(export_id))
    if not scope.is_admin and task.created_by != operator_id:
        raise ForbiddenException("无权下载他人的导出文件")
    if task.status != "done" or not task.file_object_key or not task.file_name:
        raise BadRequestException("导出文件尚未生成完成")
    return _read_blob(task.file_object_key), task.file_name
