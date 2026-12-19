"""CPV Import service layer."""

import asyncio
import logging
import uuid
from datetime import date, datetime
from io import BytesIO
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, NotFoundException
from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv.models.cpv_parameter import CpvParameter
from app.modules.quality.cpv.schemas import (
    CpvImportColumn,
    CpvImportConfirmRequest,
    CpvImportErrorRow,
    CpvImportPreviewResponse,
    CpvImportTaskResponse,
)
from app.modules.quality.cpv.service.cpv_import_parse import parse_headers

logger = logging.getLogger(__name__)

_BATCH_NO_HEADERS = ("批号", "batch_no")
_DATE_HEADERS = ("生产日期", "production_date")
_NON_NUMERIC_VALUES = ("未检出", "-")


def _parse_date(value: Any) -> date | None:
    """解析日期，兼容 Excel 日期单元格（datetime/date）与常见字符串格式。"""
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value

    text = str(value).strip()
    if not text:
        return None

    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y%m%d", "%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S"):
        try:
            return datetime.strptime(text, fmt).date()
        except (ValueError, TypeError):
            continue
    return None


def _normalize_batch_no(value: Any) -> str | None:
    """批号规范化：数值型批号去掉 Excel 带出的小数尾巴。"""
    if value is None or value == "":
        return None
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    text = str(value).strip()
    return text or None


def _to_text(value: Any) -> str:
    """实测值转文本，数值型整数值去掉 `.0`。"""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _check_abnormal(
    value: str | None,
    lower_limit: float | None,
    upper_limit: float | None,
) -> bool:
    """检查是否超出标准限。"""
    if value is None or value == "":
        return False

    try:
        num_val = float(value)
    except (ValueError, TypeError):
        return False

    if lower_limit is not None and num_val < lower_limit:
        return True
    if upper_limit is not None and num_val > upper_limit:
        return True

    return False


def _json_safe(value: Any) -> Any:
    """把日期/时间转成字符串，便于放进预览响应的 row_data。"""
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return value


def _find_column(headers: list[str], candidates: tuple[str, ...]) -> int | None:
    return next((i for i, header in enumerate(headers) if header in candidates), None)


def _load_sheet(file_content: bytes) -> tuple[list[str], list[tuple[Any, ...]]]:
    """读取 Excel 首个工作表，返回表头与数据行。"""
    import openpyxl

    try:
        # 不能用 read_only：部分车间表缺少 dimension 记录，只读模式只遍历到第一列
        wb = openpyxl.load_workbook(BytesIO(file_content), read_only=False, data_only=True)
    except Exception as exc:
        logger.warning("cpv excel parse failed", extra={"biz_module": "quality"})
        raise BadRequestException("无法解析 Excel 文件，请确认文件为 .xlsx 或 .xls 格式") from exc

    try:
        ws = wb.active
        header_row = next(ws.iter_rows(min_row=1, max_row=1, values_only=True), None)
        if not header_row or all(cell is None or str(cell).strip() == "" for cell in header_row):
            raise BadRequestException("Excel 首行缺少表头，请检查文件内容")
        headers = [str(cell).strip() if cell is not None else "" for cell in header_row]
        rows = list(ws.iter_rows(min_row=2, values_only=True))
    finally:
        wb.close()

    if not rows:
        raise BadRequestException("Excel 中没有数据行")
    return headers, rows


def _is_blank_row(row: tuple[Any, ...]) -> bool:
    return all(cell is None or str(cell).strip() == "" for cell in row)


def _match_parameters(
    headers: list[str],
    parameters: list[CpvParameter],
) -> tuple[dict[int, CpvParameter], list[str]]:
    """按参数名称/代码匹配 Excel 列，返回 {列索引: 参数} 与未匹配列名。"""
    param_map: dict[str, CpvParameter] = {p.name: p for p in parameters}
    param_map.update({p.code: p for p in parameters if p.code})

    matched: dict[int, CpvParameter] = {}
    unmatched: list[str] = []

    for col_idx, header in enumerate(headers):
        if not header:
            continue
        if header in param_map:
            matched[col_idx] = param_map[header]
        elif header not in (*_BATCH_NO_HEADERS, *_DATE_HEADERS):
            unmatched.append(header)

    return matched, list(dict.fromkeys(unmatched))


def _validate_data_type(data_type: str) -> None:
    if data_type not in ("CPP", "CQA"):
        raise BadRequestException("数据类型只能是 CPP 或 CQA")


async def preview_import(
    db: AsyncSession,
    file_content: bytes,
    product_id: uuid.UUID,
    data_type: str,
    import_mode: str,
) -> CpvImportPreviewResponse:
    """预览导入：自动解析表头生成列映射并校验行，不落库。"""
    _validate_data_type(data_type)

    # Excel 整簿解析是纯 CPU，放线程池避免阻塞事件循环
    headers, rows = await asyncio.to_thread(_load_sheet, file_content)
    raw_columns = parse_headers(headers, rows)
    parameters = await repo.get_parameters(db, product_id, data_type)
    existing_names = {parameter.name for parameter in parameters}
    existing_names.update(parameter.code for parameter in parameters if parameter.code)

    columns: list[CpvImportColumn] = []
    will_create = 0
    will_reuse = 0
    for raw in raw_columns:
        item = CpvImportColumn(
            column_index=raw.column_index,
            raw_header=raw.raw_header,
            kind=raw.kind,
            param_name=raw.param_name,
            unit=raw.unit,
            lower_limit=raw.lower_limit,
            upper_limit=raw.upper_limit,
            action=raw.action,
            sample_values=raw.sample_values,
        )
        if raw.kind == "measure" and raw.param_name:
            if raw.param_name in existing_names:
                item.action = "reuse"
                will_reuse += 1
            else:
                item.action = "create"
                will_create += 1
        columns.append(item)

    batch_col = next((column.column_index for column in raw_columns if column.kind == "batch"), None)
    date_col = next((column.column_index for column in raw_columns if column.kind == "date"), None)
    measure_columns = [column for column in columns if column.action in ("create", "reuse") and column.param_name]

    error_rows: list[CpvImportErrorRow] = []
    valid_count = 0

    for row_idx, row in enumerate(rows, start=2):
        if _is_blank_row(row):
            continue

        errors: list[str] = []

        batch_cell = row[batch_col] if batch_col is not None and batch_col < len(row) else None
        if not _normalize_batch_no(batch_cell):
            errors.append("批号不能为空")

        raw_date = row[date_col] if date_col is not None and date_col < len(row) else None
        if raw_date and _parse_date(raw_date) is None:
            errors.append(f"生产日期格式错误: {raw_date}")

        for column in measure_columns:
            value = row[column.column_index] if column.column_index < len(row) else None
            if value is None or value == "":
                continue
            try:
                float(value)
            except (ValueError, TypeError):
                if str(value).strip() not in _NON_NUMERIC_VALUES:
                    errors.append(f"{column.param_name} 必须是数字: {value}")

        if errors:
            error_rows.append(
                CpvImportErrorRow(
                    row_number=row_idx,
                    error_message="; ".join(errors),
                    row_data={headers[i]: _json_safe(cell) for i, cell in enumerate(row) if i < len(headers)},
                )
            )
        else:
            valid_count += 1

    return CpvImportPreviewResponse(
        total_rows=valid_count + len(error_rows),
        valid_rows=valid_count,
        error_rows=error_rows,
        matched_parameters=[column.param_name or "" for column in measure_columns if column.action == "reuse"],
        unmatched_columns=[column.raw_header for column in columns if column.action == "create"],
        columns=columns,
        batch_column=batch_col,
        date_column=date_col,
        will_create_count=will_create,
        will_reuse_count=will_reuse,
    )


async def confirm_import(
    db: AsyncSession,
    file_content: bytes,
    request: CpvImportConfirmRequest,
    current_user_id: uuid.UUID | None = None,
) -> CpvImportTaskResponse:
    """确认导入：先完整校验，再按模式幂等写入。"""
    _validate_data_type(request.data_type)

    # Excel 整簿解析是纯 CPU，放线程池避免阻塞事件循环
    headers, rows = await asyncio.to_thread(_load_sheet, file_content)

    columns = request.columns or [
        CpvImportColumn(
            column_index=raw.column_index,
            raw_header=raw.raw_header,
            kind=raw.kind,
            param_name=raw.param_name,
            unit=raw.unit,
            lower_limit=raw.lower_limit,
            upper_limit=raw.upper_limit,
            action=raw.action,
            sample_values=raw.sample_values,
        )
        for raw in parse_headers(headers, rows)
    ]

    # 未经预览直接确认时，实测列的 action 还是 measure，这里统一视为待建/待复用
    for column in columns:
        if column.kind == "measure" and column.param_name and column.action == "measure":
            column.action = "create"

    batch_no_col = next((column.column_index for column in columns if column.kind == "batch"), None)
    date_col = next((column.column_index for column in columns if column.kind == "date"), None)
    if batch_no_col is None:
        raise BadRequestException("Excel 缺少「批号」列")
    if date_col is None:
        raise BadRequestException("Excel 缺少「生产日期」列")

    measure_columns = [
        column
        for column in columns
        if column.enabled and column.kind == "measure" and column.param_name and column.action in ("create", "reuse")
    ]
    if not measure_columns:
        raise BadRequestException("没有可导入的参数列，请检查列映射")

    parameters = await repo.get_parameters(db, request.product_id, request.data_type)
    name_map: dict[str, CpvParameter] = {parameter.name: parameter for parameter in parameters}
    name_map.update({parameter.code: parameter for parameter in parameters if parameter.code})

    matched_params: dict[int, CpvParameter] = {}
    for order, column in enumerate(measure_columns):
        param_name = column.param_name or ""
        param = name_map.get(param_name)
        if param is None:
            param = await repo.create_parameter(
                db,
                {
                    "product_id": request.product_id,
                    "parameter_type": request.data_type,
                    "name": param_name,
                    "code": None,
                    "unit": column.unit,
                    "lower_limit": column.lower_limit,
                    "upper_limit": column.upper_limit,
                    "is_enabled": True,
                    "sort_order": order,
                },
            )
            name_map[param_name] = param
            logger.info(
                "cpv parameter auto created",
                extra={"biz_module": "quality", "parameter": param_name, "cpv_product": str(request.product_id)},
            )
        else:
            # 同名复用：只补齐空限值与单位，不覆盖人工调整过的限值
            if param.lower_limit is None and column.lower_limit is not None:
                param.lower_limit = column.lower_limit
            if param.upper_limit is None and column.upper_limit is not None:
                param.upper_limit = column.upper_limit
            if not param.unit and column.unit:
                param.unit = column.unit
        matched_params[column.column_index] = param
    await db.flush()

    parsed_rows: list[dict[str, Any]] = []
    parse_errors: list[dict[str, Any]] = []
    total_rows = 0

    for row_idx, row in enumerate(rows, start=2):
        if _is_blank_row(row):
            continue
        total_rows += 1

        batch_no = _normalize_batch_no(row[batch_no_col] if batch_no_col < len(row) else None)
        parsed_date = _parse_date(row[date_col] if date_col < len(row) else None)

        row_errors: list[str] = []
        if not batch_no:
            row_errors.append("批号为空")
        if parsed_date is None:
            row_errors.append("生产日期为空或格式错误")

        values: list[tuple[CpvParameter, str, bool]] = []
        for col_idx, param in matched_params.items():
            raw_value = row[col_idx] if col_idx < len(row) else None
            if raw_value is None or raw_value == "":
                continue
            text = _to_text(raw_value)
            values.append((param, text, _check_abnormal(text, param.lower_limit, param.upper_limit)))

        if row_errors:
            parse_errors.append({"row": row_idx, "error": "; ".join(row_errors)})
            continue

        parsed_rows.append(
            {
                "row_number": row_idx,
                "batch_no": batch_no,
                "production_date": parsed_date,
                "values": values,
            }
        )

    if parse_errors and not request.skip_errors:
        first = parse_errors[0]
        raise BadRequestException(
            f"共 {len(parse_errors)} 行数据有误（首个错误：第 {first['row']} 行 {first['error']}）。"
            "如需跳过错误行继续导入，请勾选「跳过错误行」"
        )

    task = await repo.create_import_task(
        db,
        {
            "file_name": request.file_name,
            "product_id": request.product_id,
            "data_type": request.data_type,
            "import_mode": request.import_mode,
            "status": "processing",
            "created_by": current_user_id,
        },
    )

    success_rows = 0
    failed_rows = len(parse_errors)
    error_details: list[dict[str, Any]] = list(parse_errors)
    new_values: list[dict[str, Any]] = []

    try:
        # 覆盖模式：先清理旧批次与其参数值（软删除）
        if request.import_mode == "overwrite":
            old_batch_ids = await repo.get_batch_ids_by_product(db, request.product_id, request.data_type)
            if old_batch_ids:
                await repo.delete_values_by_batch_ids(db, old_batch_ids)
            await repo.delete_batches_by_product(db, request.product_id, request.data_type)

        batch_nos = [item["batch_no"] for item in parsed_rows if item["batch_no"]]
        existing_batches = await repo.get_batches_by_nos(db, request.product_id, request.data_type, batch_nos)
        existing_by_no = {batch.batch_no: batch for batch in existing_batches}

        existing_batch_ids = [batch.id for batch in existing_by_no.values()]
        existing_values = await repo.get_values_by_batch_ids(db, existing_batch_ids) if existing_batch_ids else []
        # ORM 模型把 batch_id/parameter_id 标为 str，实际列是 UUID，这里用 Any 兼容
        value_map: dict[tuple[Any, Any], Any] = {
            (value.batch_id, value.parameter_id): value for value in existing_values
        }

        for item in parsed_rows:
            batch = existing_by_no.get(item["batch_no"])

            if batch is not None and request.import_mode == "create":
                failed_rows += 1
                error_details.append({"row": item["row_number"], "error": f"批号已存在: {item['batch_no']}"})
                continue

            if batch is None:
                batch = await repo.create_batch(
                    db,
                    {
                        "product_id": request.product_id,
                        "batch_no": item["batch_no"],
                        "production_date": item["production_date"],
                        "data_type": request.data_type,
                        "source": "excel",
                        "import_task_id": task.id,
                        "created_by": current_user_id,
                    },
                )
                existing_by_no[batch.batch_no] = batch

            for param, text, is_abnormal in item["values"]:
                existing_value = value_map.get((batch.id, param.id))
                if existing_value is not None:
                    existing_value.actual_value = text
                    existing_value.is_abnormal = is_abnormal
                    existing_value.updated_by = current_user_id
                else:
                    new_values.append(
                        {
                            "batch_id": batch.id,
                            "parameter_id": param.id,
                            "actual_value": text,
                            "is_abnormal": is_abnormal,
                            "created_by": current_user_id,
                        }
                    )

            success_rows += 1

        if new_values:
            await repo.create_values_bulk(db, new_values)

        await db.flush()

        updated_task = await repo.update_import_task(
            db,
            task.id,
            {
                "status": "completed",
                "total_rows": total_rows,
                "success_rows": success_rows,
                "failed_rows": failed_rows,
                "error_details": error_details[:100] if error_details else None,
            },
        )
        if updated_task is None:
            raise BadRequestException("导入任务不存在")
        task = updated_task
    except Exception as exc:  # noqa: BLE001 - 需要把写入失败转成可读的 400 并留痕
        await db.rollback()
        logger.exception(
            "cpv import failed",
            extra={
                "biz_module": "quality",
                "product_id": str(request.product_id),
                "import_mode": request.import_mode,
            },
        )
        failed_task = await repo.create_import_task(
            db,
            {
                "file_name": request.file_name,
                "product_id": request.product_id,
                "data_type": request.data_type,
                "import_mode": request.import_mode,
                "status": "failed",
                "total_rows": total_rows,
                "success_rows": 0,
                "failed_rows": total_rows,
                "error_details": [{"row": 0, "error": "导入写入失败，请检查数据后重试"}],
                "created_by": current_user_id,
            },
        )
        await db.commit()
        logger.info(
            "cpv import failed task recorded",
            extra={"biz_module": "quality", "import_task_id": str(failed_task.id)},
        )
        raise BadRequestException("导入失败，数据未写入，请检查批号是否重复后重试") from exc

    logger.info(
        "cpv import completed",
        extra={
            "biz_module": "quality",
            "product_id": str(request.product_id),
            "import_task_id": str(task.id),
            "success_rows": success_rows,
            "failed_rows": failed_rows,
        },
    )

    return CpvImportTaskResponse.model_validate(task)


async def get_import_tasks(
    db: AsyncSession,
    product_id: uuid.UUID | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[CpvImportTaskResponse], int]:
    """获取导入任务列表"""
    tasks, total = await repo.get_import_tasks(db, product_id, page, page_size)
    return [CpvImportTaskResponse.model_validate(t) for t in tasks], total


async def get_import_task_by_id(
    db: AsyncSession,
    task_id: uuid.UUID,
) -> CpvImportTaskResponse:
    """获取导入任务"""
    task = await repo.get_import_task_by_id(db, task_id)
    if not task:
        raise NotFoundException("导入任务", str(task_id))
    return CpvImportTaskResponse.model_validate(task)
