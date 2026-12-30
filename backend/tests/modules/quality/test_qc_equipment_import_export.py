"""QC 设备两阶段批量导入（含现行 15 列脏数据兼容）与异步流式导出测试."""

from __future__ import annotations

import io
import re
import uuid
import zipfile
from datetime import UTC, date, datetime, timedelta

from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment.models import (
    QcEquipment,
    QcEquipmentAuditLog,
    QcEquipmentExportTask,
    QcEquipmentImportBatch,
    QcEquipmentImportRow,
    QcEquipmentStatus,
)
from app.modules.quality.qc_equipment.service import import_export as io_service
from app.modules.quality.qc_equipment.service.team_scope import TeamEditScope
from app.platform.identity.models import User


def test_generate_import_template_valid_xlsx() -> None:
    content = io_service.generate_import_template()
    wb = load_workbook(io.BytesIO(content))
    assert "QC设备导入模板" in wb.sheetnames
    assert "填写说明" in wb.sheetnames
    ws = wb["QC设备导入模板"]
    headers = [ws.cell(1, col).value for col in range(1, ws.max_column + 1)]
    assert "设备编号" in headers
    assert "设备名称" in headers
    assert "是否实物送外校准" in headers
    assert "外部校准依据" in headers
    assert "内部校准依据" in headers

    # 统一样式与列宽断言（对齐《化测仪器校准清单》）
    assert ws.freeze_panes is None
    assert ws.auto_filter.ref is None
    assert ws.row_dimensions[1].height == 13.0
    for row_idx in range(2, 102):
        assert ws.row_dimensions[row_idx].height == 25.5
    for col_idx in range(1, len(headers) + 1):
        col_letter = get_column_letter(col_idx)
        assert ws.column_dimensions[col_letter].width == 19.0
        header_cell = ws.cell(1, col_idx)
        assert header_cell.font.name == "Calibri"
        assert header_cell.font.size == 10
        assert not header_cell.font.bold
        assert header_cell.fill.fill_type is None
        assert header_cell.alignment.vertical == "center"
        data_cell = ws.cell(2, col_idx)
        assert data_cell.font.name == "DengXian"
        assert data_cell.font.size == 11
        assert not data_cell.font.bold
        assert data_cell.fill.fill_type is None

    # 示例行日期单元格采用 Excel 日期类型 + yyyy/MM/dd 格式
    comm_col = headers.index("启用日期") + 1
    last_ext_col = headers.index("上次外部校准时间") + 1
    next_ext_col = headers.index("下次外部校准时间") + 1
    for col_idx in (comm_col, last_ext_col, next_ext_col):
        cell = ws.cell(2, col_idx)
        assert isinstance(cell.value, (date, datetime))
        assert cell.number_format == "yyyy/MM/dd"


def test_parse_date_blocks_1900_excel_formula_artifact() -> None:
    parsed_ok, err_ok = io_service._parse_date_cell("2026/10/19", "上次外部校准")
    assert parsed_ok == date(2026, 10, 19)
    assert err_ok is None

    parsed_bad, err_bad = io_service._parse_date_cell(date(1900, 12, 29), "下次外部校准")
    assert parsed_bad is None
    assert err_bad is not None
    assert "1900-12-29" in err_bad

    parsed_str_bad, err_str_bad = io_service._parse_date_cell("1900/12/29", "下次外部校准")
    assert parsed_str_bad is None
    assert err_str_bad is not None

    # 占位符 / 自动清洗为 None
    parsed_slash, err_slash = io_service._parse_date_cell("/", "启用日期")
    assert parsed_slash is None
    assert err_slash is None


def test_parse_cycle_months_variants() -> None:
    assert io_service._parse_cycle_months("半年", "外校周期") == (6, None)
    assert io_service._parse_cycle_months("1年", "外校周期") == (12, None)
    assert io_service._parse_cycle_months("2年", "外校周期") == (24, None)
    assert io_service._parse_cycle_months("6个月", "外校周期") == (6, None)
    assert io_service._parse_cycle_months(12, "外校周期") == (12, None)

    val, err = io_service._parse_cycle_months("乱写", "外校周期")
    assert val is None
    assert err is not None


def test_legacy_15_column_header_aliases_complete() -> None:
    legacy_headers = [
        "设备编号",
        "设备名称",
        "生产厂家",
        "规格型号",
        "出厂编号/序列号",
        "固定资产编号",
        "启用日期",
        "外部校准",
        "下次外部校准",
        "校准到期天数",
        "校准机构",
        "校准依据",
        "校准参数",
        "备注1",
        "是否在使用",
    ]
    for h in legacy_headers:
        assert h in io_service.IMPORT_HEADER_ALIASES or h in io_service._IGNORED_HEADERS


def test_blob_fallback_roundtrip() -> None:
    key = f"qc_equipment/test/{uuid.uuid4()}/sample.xlsx"
    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.append(["设备编号", "设备名称"])
    ws.append(["QC-099+QC-257", "澄明度检测仪+照度计"])
    buf = io.BytesIO()
    wb.save(buf)
    raw = buf.getvalue()

    io_service._save_blob(key, raw, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    loaded = io_service._read_blob(key)
    assert loaded == raw


def test_parse_bool_cell_rejects_invalid_enum_and_normalizes_equipment_code() -> None:
    """ISS-12 / ISS-13 / ISS-14(2)：验证布尔非法值拦截、编号换行清洗与看板专属导出列集."""
    assert io_service._parse_bool_cell("是", "是否需要外部校准") == (True, None)
    assert io_service._parse_bool_cell("免校", "是否需要外部校准") == (False, None)
    assert io_service._parse_bool_cell("/", "是否需要外部校准") == (None, None)

    bad_val, bad_err = io_service._parse_bool_cell("也许需要", "是否需要外部校准")
    assert bad_val is None
    assert bad_err is not None
    assert "是否需要外部校准" in bad_err

    cleaned_plus, changed_plus = io_service._normalize_equipment_code("QC-099+\nQC-257")
    assert cleaned_plus == "QC-099+QC-257"
    assert changed_plus is True

    cleaned_ok, changed_ok = io_service._normalize_equipment_code("QC-011")
    assert cleaned_ok == "QC-011"
    assert changed_ok is False

    # 外校/内校专属导出列集互不混列
    assert all(not c.startswith("int_") and c != "need_int_calibration" for c in io_service.DUE_EXTERNAL_EXPORT_COLUMNS)
    assert all(
        not c.startswith("ext_") and c not in ("need_ext_calibration", "is_ext_physical_send")
        for c in io_service.DUE_INTERNAL_EXPORT_COLUMNS
    )


async def test_import_parse_ignores_disabled_owner_account_iss28(
    db_session: AsyncSession,
    monkeypatch: object,
) -> None:
    """ISS-28：导入匹配负责人仅命中 status='active' 启用账号，忽略停用账号."""
    suffix = uuid.uuid4().hex[:6]
    shared_name = f"同名负责人_{suffix}"
    disabled_only_name = f"已停用负责人_{suffix}"

    u_disabled_dup = User(name=shared_name, username=f"dis_dup_{suffix}", status="disabled")
    u_active_dup = User(name=shared_name, username=f"act_dup_{suffix}", status="active")
    u_disabled_only = User(name=disabled_only_name, username=f"dis_only_{suffix}", status="disabled")
    db_session.add_all([u_disabled_dup, u_active_dup, u_disabled_only])
    await db_session.flush()

    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.append(["设备编号", "设备名称", "QC设备负责人"])
    ws.append([f"QC-IMP1-{suffix.upper()}", "启用匹配设备", shared_name])
    ws.append([f"QC-IMP2-{suffix.upper()}", "停用跳过设备", disabled_only_name])
    buf = io.BytesIO()
    wb.save(buf)
    raw = buf.getvalue()

    obj_key = f"qc_equipment/test/{uuid.uuid4()}/owners.xlsx"
    io_service._save_blob(obj_key, raw, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    batch = QcEquipmentImportBatch(
        file_name="owners.xlsx",
        file_object_key=obj_key,
        status="parsing",
        created_by=u_active_dup.id,
        created_by_name=u_active_dup.name,
    )
    db_session.add(batch)
    await db_session.flush()

    # 让 _execute_import_parse 复用当前测试事务 session（不提交外部库）
    class _Ctx:
        async def __aenter__(self) -> AsyncSession:
            return db_session

        async def __aexit__(self, *args: object) -> None:
            return None

    async def _noop_commit() -> None:
        await db_session.flush()

    monkeypatch.setattr(io_service, "async_session_factory", lambda: _Ctx())  # type: ignore[attr-defined]
    monkeypatch.setattr(db_session, "commit", _noop_commit)  # type: ignore[attr-defined]

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )
    await io_service._execute_import_parse(batch_id=batch.id, scope=admin_scope)

    rows = list(
        (
            await db_session.execute(
                select(QcEquipmentImportRow)
                .where(QcEquipmentImportRow.batch_id == batch.id)
                .order_by(QcEquipmentImportRow.row_no.asc())
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 2
    assert rows[0].normalized_data is not None
    assert rows[0].normalized_data["owner_user_id"] == str(u_active_dup.id)
    assert rows[1].normalized_data is not None
    assert rows[1].normalized_data["owner_user_id"] is None
    assert any("未命中系统用户" in w for w in (rows[1].warnings or []))


async def test_export_job_unified_style_with_alcoa_banner(
    db_session: AsyncSession,
    monkeypatch: object,
) -> None:
    """导出文件保留首行 ALCOA+ 导出类型/导出人/导出时间，且列宽与样式对齐参考文件."""
    suffix = uuid.uuid4().hex[:6]
    u_adm = User(name="导出管理员", username=f"exp_adm_{suffix}", status="active")
    db_session.add(u_adm)
    await db_session.flush()

    eq = QcEquipment(
        equipment_code=f"QC-EXP-{suffix.upper()}",
        name="高效液相色谱仪",
        status=QcEquipmentStatus.NORMAL.value,
        commissioning_date=date(2025, 3, 15),
        need_ext_calibration=True,
        last_ext_cal_date=date(2026, 1, 10),
        next_ext_cal_date=date(2027, 1, 9),
    )
    db_session.add(eq)
    await db_session.flush()

    columns = [
        "equipment_code",
        "name",
        "status",
        "commissioning_date",
        "last_ext_cal_date",
        "next_ext_cal_date",
    ]
    task = QcEquipmentExportTask(
        id=uuid.uuid4(),
        mode="ledger",
        filters_snapshot={"mode": "ledger", "selected_ids": [str(eq.id)]},
        columns=columns,
        status="pending",
        created_by=u_adm.id,
        created_by_name=u_adm.name,
        expires_at=datetime.now(UTC) + timedelta(hours=24),
    )
    db_session.add(task)
    await db_session.flush()

    class _Ctx:
        async def __aenter__(self) -> AsyncSession:
            return db_session

        async def __aexit__(self, *args: object) -> None:
            return None

    async def _noop_commit() -> None:
        await db_session.flush()

    monkeypatch.setattr(io_service, "async_session_factory", lambda: _Ctx())  # type: ignore[attr-defined]
    monkeypatch.setattr(db_session, "commit", _noop_commit)  # type: ignore[attr-defined]

    res = await io_service._execute_export_job(export_id=task.id)
    assert res["row_count"] == 1
    assert task.file_object_key is not None

    raw = io_service._read_blob(task.file_object_key)
    wb = load_workbook(io.BytesIO(raw))
    assert wb.properties.creator == "导出管理员"
    ws = wb.active
    assert ws is not None
    assert ws.title == "QC设备台账"
    assert ws.freeze_panes is None
    assert ws.auto_filter.ref is None

    # 第 1 行包含 ALCOA+ / Q17 导出元信息，第 2 行为表头
    row1 = [ws.cell(1, c).value for c in range(1, 4)]
    assert row1[0] == "导出类型：QC设备台账"
    assert row1[1] == "导出人：导出管理员"
    assert str(row1[2]).startswith("导出时间：")

    row2 = [ws.cell(2, c).value for c in range(1, len(columns) + 1)]
    assert row2 == ["设备编号", "设备名称", "设备状态", "启用日期", "上次外部校准", "下次外部校准"]

    # 行高、列宽、表头与数据样式与参考文件一致
    assert ws.row_dimensions[1].height == 13.0
    assert ws.row_dimensions[2].height == 13.0
    assert ws.row_dimensions[3].height == 25.5
    for col_idx in range(1, len(columns) + 1):
        assert ws.column_dimensions[get_column_letter(col_idx)].width == 19.0
        h_cell = ws.cell(2, col_idx)
        assert h_cell.font.name == "Calibri"
        assert h_cell.font.size == 10
        assert not h_cell.font.bold
        assert h_cell.fill.fill_type is None
        assert h_cell.alignment.vertical == "center"
        d_cell = ws.cell(3, col_idx)
        assert d_cell.font.name == "DengXian"
        assert d_cell.font.size == 11
        assert not d_cell.font.bold
        assert d_cell.fill.fill_type is None

    assert ws.cell(3, 1).value == eq.equipment_code
    for col_idx in (4, 5, 6):
        date_cell = ws.cell(3, col_idx)
        assert isinstance(date_cell.value, (date, datetime))
        assert date_cell.number_format == "yyyy/MM/dd"

    # 后台 ALCOA+ 导出审计日志仍完整保留
    audits = list(
        (
            await db_session.execute(
                select(QcEquipmentAuditLog).where(
                    QcEquipmentAuditLog.action == "export",
                    QcEquipmentAuditLog.batch_id == task.id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(audits) == 1


async def test_failed_rows_export_and_template_roundtrip_parse(
    db_session: AsyncSession,
    monkeypatch: object,
) -> None:
    """失败行修正导出同步应用统一样式与列宽；新版模板可直接无错回导解析."""
    suffix = uuid.uuid4().hex[:6]
    u_adm = User(name="模板校验员", username=f"tpl_adm_{suffix}", status="active")
    db_session.add(u_adm)
    await db_session.flush()

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )

    # 1. 新版导入模板直接回导解析（验证 date + yyyy/MM/dd 示例行零报错）
    tpl_bytes = io_service.generate_import_template()
    tpl_key = f"qc_equipment/test/{uuid.uuid4()}/template.xlsx"
    io_service._save_blob(tpl_key, tpl_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    tpl_batch = QcEquipmentImportBatch(
        file_name="template.xlsx",
        file_object_key=tpl_key,
        status="parsing",
        created_by=u_adm.id,
        created_by_name=u_adm.name,
    )
    db_session.add(tpl_batch)
    await db_session.flush()

    class _Ctx:
        async def __aenter__(self) -> AsyncSession:
            return db_session

        async def __aexit__(self, *args: object) -> None:
            return None

    async def _noop_commit() -> None:
        await db_session.flush()

    monkeypatch.setattr(io_service, "async_session_factory", lambda: _Ctx())  # type: ignore[attr-defined]
    monkeypatch.setattr(db_session, "commit", _noop_commit)  # type: ignore[attr-defined]

    parse_res = await io_service._execute_import_parse(batch_id=tpl_batch.id, scope=admin_scope)
    assert parse_res["error_rows"] == 0
    assert parse_res["total_rows"] == 1

    # 2. 失败行修正导出同步统一样式与列宽
    fail_batch = QcEquipmentImportBatch(
        file_name="broken.xlsx",
        file_object_key=tpl_key,
        status="validated",
        total_rows=1,
        error_rows=1,
        created_by=u_adm.id,
        created_by_name=u_adm.name,
    )
    db_session.add(fail_batch)
    await db_session.flush()
    db_session.add(
        QcEquipmentImportRow(
            batch_id=fail_batch.id,
            row_no=2,
            status="error",
            equipment_code="",
            equipment_name="缺编号设备",
            raw_data={"设备编号": "", "设备名称": "缺编号设备"},
            errors=["设备编号不能为空"],
            warnings=[],
        )
    )
    await db_session.flush()

    failed_bytes, failed_name = await io_service.generate_failed_rows_xlsx(
        db_session,
        batch_id=fail_batch.id,
        operator_id=u_adm.id,
        scope=admin_scope,
    )
    assert failed_name == "broken_失败行修正.xlsx"
    wb_fail = load_workbook(io.BytesIO(failed_bytes))
    ws_fail = wb_fail.active
    assert ws_fail is not None
    assert ws_fail.row_dimensions[1].height == 13.0
    assert ws_fail.row_dimensions[2].height == 25.5
    for col_idx in range(1, ws_fail.max_column + 1):
        assert ws_fail.column_dimensions[get_column_letter(col_idx)].width == 19.0
        assert ws_fail.cell(1, col_idx).font.name == "Calibri"
        assert ws_fail.cell(1, col_idx).font.size == 10
        assert ws_fail.cell(2, col_idx).font.name == "DengXian"
        assert ws_fail.cell(2, col_idx).font.size == 11


async def test_import_parse_resets_stale_a1_dimension_iss30(
    db_session: AsyncSession,
    monkeypatch: object,
) -> None:
    """ISS-30：read_only=True 解析前重置工作表维度，兼容 <dimension ref='A1'/> 的 WPS/Excel 台账."""
    suffix = uuid.uuid4().hex[:6]
    u_adm = User(name="维度测试员", username=f"dim_adm_{suffix}", status="active")
    db_session.add(u_adm)
    await db_session.flush()

    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "化测组"
    ws.append(["设备编号", "设备名称", "外部校准", "下次外部校准", "备注1", "是否在使用"])
    ws.append([f"B-{suffix.upper()}", "玻璃温度计", "2025/05/14", "2026/05/13", "实物需送外校准", "是"])
    ws.append([f"C-{suffix.upper()}", "公式异常设备", "2025/05/14", "1900/12/29", "", "是"])
    ws.append([f"D1-{suffix.upper()}+\nD2-{suffix.upper()}", "换行编号设备", "2025/05/14", "2026/05/13", "", "否"])
    raw_buf = io.BytesIO()
    wb.save(raw_buf)

    # 改写 sheet1.xml 的 <dimension ref="..."/> 为 WPS 常见错误维度 <dimension ref="A1"/>
    corrupted_buf = io.BytesIO()
    with (
        zipfile.ZipFile(io.BytesIO(raw_buf.getvalue()), "r") as zin,
        zipfile.ZipFile(corrupted_buf, "w", zipfile.ZIP_DEFLATED) as zout,
    ):
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                xml_text = data.decode("utf-8")
                xml_text = re.sub(r'<dimension\s+ref="[^"]+"\s*/>', '<dimension ref="A1"/>', xml_text)
                assert '<dimension ref="A1"/>' in xml_text
                data = xml_text.encode("utf-8")
            zout.writestr(item, data)

    obj_key = f"qc_equipment/test/{uuid.uuid4()}/stale_dim.xlsx"
    io_service._save_blob(
        obj_key,
        corrupted_buf.getvalue(),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    batch = QcEquipmentImportBatch(
        file_name="stale_dim.xlsx",
        file_object_key=obj_key,
        status="parsing",
        created_by=u_adm.id,
        created_by_name=u_adm.name,
    )
    db_session.add(batch)
    await db_session.flush()

    class _Ctx:
        async def __aenter__(self) -> AsyncSession:
            return db_session

        async def __aexit__(self, *args: object) -> None:
            return None

    async def _noop_commit() -> None:
        await db_session.flush()

    monkeypatch.setattr(io_service, "async_session_factory", lambda: _Ctx())  # type: ignore[attr-defined]
    monkeypatch.setattr(db_session, "commit", _noop_commit)  # type: ignore[attr-defined]

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )
    res = await io_service._execute_import_parse(batch_id=batch.id, scope=admin_scope)
    assert res["total_rows"] == 3
    assert res["error_rows"] == 1
    assert batch.status == "validated"

    rows = list(
        (
            await db_session.execute(
                select(QcEquipmentImportRow)
                .where(QcEquipmentImportRow.batch_id == batch.id)
                .order_by(QcEquipmentImportRow.row_no.asc())
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 3
    assert rows[0].equipment_code == f"B-{suffix.upper()}"
    assert rows[1].status == "error"
    assert any("1900-12-29" in e for e in (rows[1].errors or []))
    assert rows[2].equipment_code == f"D1-{suffix.upper()}+D2-{suffix.upper()}"
