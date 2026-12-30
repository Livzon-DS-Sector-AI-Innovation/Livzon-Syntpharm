"""QC 设备两阶段批量导入（含现行 15 列脏数据兼容）与异步流式导出测试."""

from __future__ import annotations

import io
import uuid
from datetime import date

from openpyxl import Workbook, load_workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment.models import QcEquipmentImportBatch, QcEquipmentImportRow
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
