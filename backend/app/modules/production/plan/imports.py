"""生产计划 Excel 导入（预览 / 确认保存）。

解析规则（面向「结构整体一致、细节可能变化」的月计划表）：

- 自动识别标题行月份（``2026年11月`` / ``11月``），无标题时回退计划月份；
- 自动定位表头行（含「车间」「生产步骤/工序」「批量」），日期列兼容 Excel 日期、
  序列号、``2026-11-01``、``11-01``、``1日``、纯数字日号等多种写法；
- 日期一律解析为真实日期并与计划周期/自然月比对：越界或非法日期（如 11 月 31 日）
  只记问题并跳过该列，不按列号猜测；
- 多个横向区块（上/下半月）中重复出现的「车间 + 工序」行按同一计划行合并；
- 数值格按批量列换算整数批数，除不尽或超日批上限的格子记问题并跳过；
- 文字格默认作为占产事件处理（消毒/清场/金鸿粉碎等），连续文字格合并成一个
  事件区间，合并单元格按跨度取日期区间；只有命中阶段备注关键字
  （开始打浆/第三批/合成区结束/给研究院/代加工）才识别为单元格备注；
- 车间 / 工序 / 批量按归一化名称与主数据匹配；计划中缺失的行按已审批批量配置
  生成 ``create`` 行，保存时创建。

导入分两步：``preview`` 只解析不落库；``commit`` 重新解析并写入，
``replace=True`` 时先清空该计划所有已填批数、备注与占产事件再导入，
否则追加/覆盖导入（冲突项记问题并跳过）。
"""

from __future__ import annotations

import calendar
import io
import re
import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from openpyxl import load_workbook
from openpyxl.utils.datetime import from_excel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, NotFoundException
from app.modules.production.master_data.models import (
    PlanStep,
    PlanWorkshop,
    PlanWorkshopStep,
    ProductCatalog,
    StepBatchSize,
)
from app.modules.production.models import ProductionPlan
from app.modules.production.plan.models import PlanLine, PlanNature
from app.modules.production.plan.repository import PlanRepository
from app.modules.production.plan.schemas import (
    PlanCellsUpsert,
    PlanCellUpsertItem,
    PlanEventCreate,
    PlanImportCell,
    PlanImportEvent,
    PlanImportInspectResponse,
    PlanImportIssue,
    PlanImportLine,
    PlanImportPreviewResponse,
    PlanImportResultResponse,
    PlanLineCreate,
)
from app.modules.production.plan.service import PlanService

_NOTE_KEYWORDS = ("开始打浆", "第三批", "合成区结束", "给研究院", "代加工")
_BATCH_NUMBER_RE = re.compile(r"(\d+(?:\.\d+)?)")
_YEAR_MONTH_RE = re.compile(r"(20\d{2})\s*年\s*(\d{1,2})\s*月")
_MONTH_RE = re.compile(r"(\d{1,2})\s*月")
_FULL_DATE_RE = re.compile(r"^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$")
_MONTH_DAY_RE = re.compile(r"^(\d{1,2})[-/.月](\d{1,2})日?$")
_DAY_ONLY_RE = re.compile(r"^(\d{1,2})[日号]?$")
_SUMMARY_HINTS = ("合计", "小计", "备注", "累计")
_FOOTER_HINTS = ("制表人", "签批人", "日期：", "日期:", "说明", "审核人", "批准人")
_MAX_EVENT_LEN = 32
_MAX_SCAN_COLS_AFTER_BATCH = 45


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _norm(value: Any) -> str:
    """归一化：去空白、全角括号转半角、小写。"""
    raw = _text(value).replace("\u3000", "")
    raw = re.sub(r"\s+", "", raw)
    raw = raw.replace("（", "(").replace("）", ")")
    return raw.lower()


def _norm_name(value: Any) -> str:
    return _norm(value).replace("车间", "").replace("工序", "")


def _to_decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value
    if isinstance(value, (int, float)):
        return Decimal(str(value))
    text = _text(value).replace(",", "")
    if not text or not re.fullmatch(r"-?\d+(?:\.\d+)?", text):
        return None
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def _month_bounds(month: str | None) -> tuple[date, date] | None:
    if not month:
        return None
    match = re.fullmatch(r"(\d{4})-(\d{2})", month)
    if not match:
        return None
    year, mon = int(match.group(1)), int(match.group(2))
    last_day = calendar.monthrange(year, mon)[1]
    return date(year, mon, 1), date(year, mon, last_day)


def _is_note_text(text: str) -> bool:
    compact = re.sub(r"\s+", "", text)
    return any(keyword in compact for keyword in _NOTE_KEYWORDS)


def _is_batch_label_text(text: str) -> bool:
    compact = re.sub(r"\s+", "", text)
    return bool(re.fullmatch(r"\d+(?:\.\d+)?批", compact))


@dataclass
class _DateCol:
    col: int
    header: Any
    plan_date: date | None
    kind: str  # date / invalid / out_of_period
    message: str | None = None


@dataclass
class _RawLine:
    row_num: int
    workshop_raw: str
    step_raw: str
    batch_raw: str
    block: str | None = None
    numbers: list[tuple[date, Decimal, int]] = field(default_factory=list)
    notes: list[tuple[date, str, int]] = field(default_factory=list)
    events: list[tuple[str, date, date, int]] = field(default_factory=list)


class PlanImportService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = PlanRepository(session)
        self.service = PlanService(session)
        self._issue_keys: set[tuple[int | None, str]] = set()

    # ── 对外入口 ────────────────────────────────────────────────────────

    async def preview(self, plan_id: uuid.UUID, content: bytes, filename: str) -> PlanImportPreviewResponse:
        plan = await self.service.get_plan_or_404(plan_id)
        parsed = await self._parse(plan, content, filename)
        parsed.has_existing_data = await self._has_existing_data(plan_id)
        return parsed

    async def inspect(self, content: bytes, filename: str) -> PlanImportInspectResponse:
        """导入计划前识别表内容：月份、周期口径与自动计划编号/名称，并试算可导入行数。"""
        ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
        if ext not in {"xlsx", "xlsm"}:
            raise BadRequestException("仅支持导入 .xlsx / .xlsm 格式的 Excel 文件")
        plan_month, period_start, period_end, period_type = self._detect_plan_period(content, filename)
        plan_no = await self.service.next_plan_no(plan_month)
        plan_name = PlanService.default_plan_name(plan_month)
        transient_plan = ProductionPlan(
            id=uuid.uuid4(),
            plan_no=plan_no,
            plan_name=plan_name,
            plan_month=plan_month,
            period_start=period_start,
            period_end=period_end,
            period_type=period_type,
        )
        parsed = await self._parse(transient_plan, content, filename)
        return PlanImportInspectResponse(
            file_name=filename or None,
            plan_no=plan_no,
            plan_name=plan_name,
            plan_month=plan_month,
            period_start=period_start,
            period_end=period_end,
            period_type=period_type,
            total_rows=parsed.total_rows,
            matched_rows=parsed.matched_rows,
            new_rows=parsed.new_rows,
            skipped_rows=parsed.skipped_rows,
            cell_count=parsed.cell_count,
            event_count=parsed.event_count,
            note_count=parsed.note_count,
            new_workshops=parsed.new_workshops,
            new_steps=parsed.new_steps,
            new_batch_sizes=parsed.new_batch_sizes,
            issues=parsed.issues,
        )

    async def commit(
        self,
        plan_id: uuid.UUID,
        content: bytes,
        filename: str,
        *,
        replace: bool,
    ) -> PlanImportResultResponse:
        plan = await self.service.get_plan_or_404(plan_id)
        self.service._ensure_editable(plan)
        parsed = await self._parse(plan, content, filename)
        if not parsed.lines:
            raise BadRequestException("未识别到有效的生产计划数据")

        existing_lines = await self.repository.list_lines(plan_id)
        if replace:
            for line in existing_lines:
                for existing_cell in await self.repository.list_cells(line.id):
                    existing_cell.batch_count = None
                    existing_cell.note = None
                for existing_event in await self.repository.list_events(line.id):
                    existing_event.is_deleted = True
            await self.session.flush()

        created_lines = 0
        created_products = 0
        created_workshops = 0
        created_steps = 0
        created_batch_sizes = 0
        written_cells = 0
        written_notes = 0
        written_events = 0
        skipped_cells = 0
        skipped_events = 0
        apply_issues: list[PlanImportIssue] = []
        base_sort = max((line.sort_order for line in existing_lines), default=-1) + 1
        seen_issue_keys: set[tuple[int | None, str]] = set()

        def add_apply_issue(row_num: int | None, message: str) -> None:
            key = (row_num, message)
            if key in seen_issue_keys:
                return
            seen_issue_keys.add(key)
            apply_issues.append(PlanImportIssue(row_num=row_num, level="warn", message=message))

        master_workshops = await self.repository.list_workshops()
        master_steps = await self.repository.list_steps()
        master_products = await self.repository.list_products()
        master_batch_sizes = await self.repository.list_batch_sizes()
        master_workshop_steps = await self.repository.list_workshop_steps()

        workshop_by_key: dict[str, PlanWorkshop] = {}
        for workshop_row in master_workshops:
            for key in (
                _norm_name(workshop_row.code),
                _norm_name(workshop_row.name),
                _norm(workshop_row.code),
                _norm(workshop_row.name),
            ):
                if key:
                    workshop_by_key.setdefault(key, workshop_row)
        step_by_key: dict[str, PlanStep] = {}
        for step_row in master_steps:
            for key in (
                _norm_name(step_row.name),
                _norm_name(step_row.code),
                _norm(step_row.name),
                _norm(step_row.code),
            ):
                if key:
                    step_by_key.setdefault(key, step_row)
        product_by_key: dict[tuple[str, str], ProductCatalog] = {
            (_norm(row.name), row.standard): row for row in master_products
        }
        batch_key_map: dict[tuple[uuid.UUID, uuid.UUID, Decimal], StepBatchSize] = {
            (row.workshop_id, row.step_id, row.batch_size_kg): row for row in master_batch_sizes
        }
        workshop_step_keys: set[tuple[uuid.UUID, uuid.UUID]] = {
            (row.workshop_id, row.step_id) for row in master_workshop_steps
        }
        used_workshop_codes = {_norm(row.code) for row in master_workshops if row.code}
        used_step_codes = {_norm(row.code) for row in master_steps if row.code}
        used_product_codes = {_norm(row.code) for row in master_products if row.code}
        next_workshop_sort = max((row.sort_order for row in master_workshops), default=0) + 1

        def unique_code(base: str, used: set[str], max_len: int) -> str:
            cleaned = base.strip() or "AUTO"
            candidate = cleaned[:max_len]
            suffix = 2
            while _norm(candidate) in used:
                tail = f"-{suffix}"
                candidate = f"{cleaned[: max_len - len(tail)]}{tail}"
                suffix += 1
            used.add(_norm(candidate))
            return candidate

        async def ensure_workshop(item: PlanImportLine) -> PlanWorkshop:
            nonlocal created_workshops, next_workshop_sort
            raw_code = item.workshop_code or item.workshop_name or f"WS{item.row_num}"
            raw_name = item.workshop_name or f"{raw_code}车间"
            for key in (_norm_name(raw_code), _norm_name(raw_name), _norm(raw_code), _norm(raw_name)):
                existing = workshop_by_key.get(key)
                if existing is not None:
                    return existing
            code = unique_code(raw_code.replace("车间", ""), used_workshop_codes, 16)
            name = raw_name if raw_name.endswith("车间") else f"{raw_name}车间"
            created = PlanWorkshop(
                code=code,
                name=name,
                block=item.workshop_block or "non_cephalosporin",
                sort_order=next_workshop_sort,
                is_active=True,
                remark="导入自动创建",
            )
            next_workshop_sort += 1
            self.session.add(created)
            await self.session.flush()
            await self.session.refresh(created)
            created_workshops += 1
            for key in (_norm_name(created.code), _norm_name(created.name), _norm(created.code), _norm(created.name)):
                if key:
                    workshop_by_key.setdefault(key, created)
            return created

        async def ensure_step(item: PlanImportLine, workshop: PlanWorkshop) -> PlanStep:
            nonlocal created_steps, created_products
            step_name = item.step_name.strip()
            existing = step_by_key.get(_norm_name(step_name)) or step_by_key.get(_norm(step_name))
            if existing is None:
                product = product_by_key.get((_norm_name(step_name), "internal_normal"))
                if product is None:
                    product_code = unique_code(f"AUTO-{step_name}", used_product_codes, 64)
                    product = ProductCatalog(
                        code=product_code,
                        name=step_name,
                        standard="internal_normal",
                        unit="KG",
                        product_type="intermediate",
                        block=workshop.block,
                        is_active=True,
                        remark="导入自动创建",
                    )
                    self.session.add(product)
                    await self.session.flush()
                    await self.session.refresh(product)
                    created_products += 1
                    product_by_key[(_norm(product.name), product.standard)] = product
                step_code = unique_code(f"AUTO-{step_name}", used_step_codes, 64)
                existing = PlanStep(
                    code=step_code,
                    name=step_name,
                    product_id=product.id,
                    step_type="intermediate",
                    unit="KG",
                    is_active=True,
                    remark="导入自动创建",
                )
                self.session.add(existing)
                await self.session.flush()
                await self.session.refresh(existing)
                created_steps += 1
                for key in (
                    _norm_name(existing.name),
                    _norm_name(existing.code),
                    _norm(existing.name),
                    _norm(existing.code),
                ):
                    if key:
                        step_by_key.setdefault(key, existing)
            scope_key = (workshop.id, existing.id)
            if scope_key not in workshop_step_keys:
                self.session.add(PlanWorkshopStep(workshop_id=workshop.id, step_id=existing.id))
                await self.session.flush()
                workshop_step_keys.add(scope_key)
            return existing

        async def ensure_batch_size(
            item: PlanImportLine,
            workshop: PlanWorkshop,
            step: PlanStep,
        ) -> StepBatchSize:
            nonlocal created_batch_sizes
            if item.batch_size_id is not None:
                existing = next((row for row in master_batch_sizes if row.id == item.batch_size_id), None)
                if existing is not None:
                    return existing
            assert item.batch_size_kg is not None
            key = (workshop.id, step.id, item.batch_size_kg)
            existing = batch_key_map.get(key)
            if existing is not None and existing.status == "approved":
                return existing
            created = StepBatchSize(
                workshop_id=workshop.id,
                step_id=step.id,
                batch_size_kg=item.batch_size_kg,
                daily_batch_limit=item.daily_batch_limit or 1,
                status="approved",
                effective_from=plan.period_start,
                approved_by_name="导入自动创建",
                approved_at=datetime.now(UTC),
                remark="导入自动创建",
            )
            self.session.add(created)
            await self.session.flush()
            await self.session.refresh(created)
            master_batch_sizes.append(created)
            batch_key_map[key] = created
            created_batch_sizes += 1
            return created

        for index, item in enumerate(parsed.lines):
            line_id = item.line_id
            if line_id is None:
                try:
                    workshop_obj = await ensure_workshop(item)
                    step_obj = await ensure_step(item, workshop_obj)
                    batch_obj = await ensure_batch_size(item, workshop_obj, step_obj)
                    new_line = await self.service.create_line(
                        plan_id,
                        PlanLineCreate(
                            workshop_id=workshop_obj.id,
                            step_id=step_obj.id,
                            batch_size_id=batch_obj.id,
                            plan_nature=PlanNature(item.plan_nature or "formal"),
                            sort_order=base_sort + index,
                        ),
                    )
                except (BadRequestException, DuplicateException, NotFoundException) as exc:
                    add_apply_issue(item.row_num, f"新增计划行失败：{exc.message}")
                    continue
                line_id = new_line.id
                created_lines += 1

            line_events = await self.repository.list_events(line_id)
            for import_event in item.events:
                overlap = any(
                    not (existing.end_date < import_event.start_date or existing.start_date > import_event.end_date)
                    for existing in line_events
                )
                if overlap:
                    add_apply_issue(
                        item.row_num,
                        f"第 {item.row_num} 行占产事件「{import_event.event_type}」与已有事件重叠，已跳过",
                    )
                    skipped_events += 1
                    continue
                try:
                    created_event = await self.service.create_event(
                        line_id,
                        PlanEventCreate(
                            event_type=import_event.event_type,
                            start_date=import_event.start_date,
                            end_date=import_event.end_date,
                            note=import_event.note,
                        ),
                    )
                except BadRequestException as exc:
                    add_apply_issue(
                        item.row_num,
                        f"第 {item.row_num} 行占产事件「{import_event.event_type}」"
                        f"（{import_event.start_date}~{import_event.end_date}）已跳过：{exc.message}",
                    )
                    skipped_events += 1
                    continue
                line_events.append(created_event)
                written_events += 1

            for import_cell in item.cells:
                if import_cell.batch_count is not None:
                    cell_payload = PlanCellUpsertItem(
                        plan_date=import_cell.plan_date, batch_count=import_cell.batch_count
                    )
                    if import_cell.note:
                        cell_payload = PlanCellUpsertItem(
                            plan_date=import_cell.plan_date,
                            batch_count=import_cell.batch_count,
                            note=import_cell.note,
                        )
                    try:
                        await self.service.upsert_cells(
                            line_id,
                            PlanCellsUpsert(cells=[cell_payload]),
                        )
                    except BadRequestException as exc:
                        add_apply_issue(
                            item.row_num,
                            f"第 {item.row_num} 行 {import_cell.plan_date.isoformat()} 批数已跳过：{exc.message}",
                        )
                        skipped_cells += 1
                        continue
                    written_cells += 1
                    if import_cell.note:
                        written_notes += 1
                elif import_cell.note:
                    current_cell = await self.repository.get_cell(line_id, import_cell.plan_date)
                    keep_batches = None
                    if not replace and current_cell is not None:
                        keep_batches = current_cell.batch_count
                    try:
                        await self.service.upsert_cells(
                            line_id,
                            PlanCellsUpsert(
                                cells=[
                                    PlanCellUpsertItem(
                                        plan_date=import_cell.plan_date,
                                        batch_count=keep_batches,
                                        note=import_cell.note,
                                    ),
                                ]
                            ),
                        )
                    except BadRequestException as exc:
                        add_apply_issue(
                            item.row_num,
                            f"第 {item.row_num} 行 {import_cell.plan_date.isoformat()} 备注已跳过：{exc.message}",
                        )
                        skipped_cells += 1
                        continue
                    written_notes += 1

        await self.session.flush()
        return PlanImportResultResponse(
            file_name=filename or None,
            replace=replace,
            created_products=created_products,
            created_workshops=created_workshops,
            created_steps=created_steps,
            created_batch_sizes=created_batch_sizes,
            created_lines=created_lines,
            written_cells=written_cells,
            written_notes=written_notes,
            written_events=written_events,
            skipped_cells=skipped_cells,
            skipped_events=skipped_events,
            issues=[*parsed.issues, *apply_issues],
        )

    async def _has_existing_data(self, plan_id: uuid.UUID) -> bool:
        lines = await self.repository.list_lines(plan_id)
        line_ids = [line.id for line in lines]
        if not line_ids:
            return False
        cells = await self.repository.list_cells_for_lines(line_ids)
        if any(cell.batch_count is not None or cell.note for cell in cells):
            return True
        events = await self.repository.list_events_for_lines(line_ids)
        return bool(events)

    # ── 解析主流程 ──────────────────────────────────────────────────────

    def _add_issue(self, issues: list[PlanImportIssue], row_num: int | None, message: str) -> None:
        key = (row_num, message)
        if key in self._issue_keys:
            return
        self._issue_keys.add(key)
        issues.append(PlanImportIssue(row_num=row_num, level="warn", message=message))

    def _plan_year_month(self, plan: ProductionPlan) -> tuple[int, int]:
        month = plan.plan_month or plan.period_end.strftime("%Y-%m")
        match = re.fullmatch(r"(\d{4})-(\d{2})", month)
        if match:
            return int(match.group(1)), int(match.group(2))
        return plan.period_end.year, plan.period_end.month

    def _detect_plan_period(self, content: bytes, filename: str) -> tuple[str, date, date, str]:
        """导入计划前从文件名/标题/日期表头推断月份与周期，返回 (plan_month, start, end, period_type)。"""
        try:
            workbook = load_workbook(io.BytesIO(content), data_only=True)
        except Exception as exc:  # noqa: BLE001 - 读取失败统一转业务异常
            raise BadRequestException(f"无法读取 Excel 文件：{exc}") from exc

        today = date.today()
        file_match = re.search(r"(20\d{2})\s*年\s*(\d{1,2})\s*月", filename)
        if file_match is None:
            file_match = re.search(r"(20\d{2})[-_.](\d{1,2})", filename)
        file_detected: tuple[int, int] | None = None
        if file_match and 1 <= int(file_match.group(2)) <= 12:
            file_detected = (int(file_match.group(1)), int(file_match.group(2)))

        title_full: tuple[int, int] | None = None
        title_month: int | None = None
        for worksheet in workbook.worksheets:
            for row in worksheet.iter_rows(min_row=1, max_row=min(worksheet.max_row or 0, 30), values_only=True):
                for cell in row:
                    text = _text(cell)
                    if not text:
                        continue
                    full = _YEAR_MONTH_RE.search(text)
                    if full and 1 <= int(full.group(2)) <= 12:
                        title_full = (int(full.group(1)), int(full.group(2)))
                        break
                    single = _MONTH_RE.search(text)
                    if single and title_month is None and 1 <= int(single.group(1)) <= 12:
                        title_month = int(single.group(1))
                if title_full is not None:
                    break
            if title_full is not None:
                break

        if title_full is not None:
            detected = title_full
        elif title_month is not None:
            year = file_detected[0] if file_detected is not None else today.year
            detected = (year, title_month)
        elif file_detected is not None:
            detected = file_detected
        else:
            detected = (today.year, today.month)

        collected_dates: list[date] = []
        for worksheet in workbook.worksheets:
            sheet_year, sheet_month = detected
            for row_values in worksheet.iter_rows(values_only=True):
                row = list(row_values)
                texts = [_text(cell) for cell in row]
                month_found = self._scan_month(texts, sheet_year)
                if month_found:
                    sheet_year, sheet_month = month_found
                header = self._find_header_cols(row)
                if header is None:
                    continue
                month_key = f"{sheet_year:04d}-{sheet_month:02d}"
                month_bounds = _month_bounds(month_key)
                if month_bounds is None:
                    continue
                columns = self._build_date_cols(
                    row,
                    header[2],
                    sheet_year,
                    sheet_month,
                    month_bounds[0],
                    month_bounds[1],
                    collect_any=True,
                )
                collected_dates.extend(col.plan_date for col in columns if col.plan_date is not None)

        if collected_dates:
            min_date = min(collected_dates)
            max_date = max(collected_dates)
            if (min_date.year, min_date.month) == (max_date.year, max_date.month):
                month_key = f"{min_date.year:04d}-{min_date.month:02d}"
                bounds = _month_bounds(month_key)
                if bounds is not None:
                    return month_key, bounds[0], bounds[1], "natural_month"
            detected_key = f"{detected[0]:04d}-{detected[1]:02d}"
            start_key = f"{min_date.year:04d}-{min_date.month:02d}"
            end_key = f"{max_date.year:04d}-{max_date.month:02d}"
            plan_month = detected_key if detected_key in {start_key, end_key} else end_key
            return plan_month, min_date, max_date, "rolling_window"

        month_key = f"{detected[0]:04d}-{detected[1]:02d}"
        bounds = _month_bounds(month_key) or _month_bounds(f"{today.year:04d}-{today.month:02d}")
        assert bounds is not None
        return month_key, bounds[0], bounds[1], "natural_month"

    def _allowed_bounds(self, plan: ProductionPlan) -> tuple[date, date]:
        month_bounds = _month_bounds(plan.plan_month)
        start = plan.period_start
        end = plan.period_end
        if month_bounds:
            start = min(start, month_bounds[0])
            end = max(end, month_bounds[1])
        return start, end

    def _is_allowed(self, plan: ProductionPlan, plan_date: date) -> bool:
        month_bounds = _month_bounds(plan.plan_month)
        if plan.period_start <= plan_date <= plan.period_end:
            return True
        return bool(month_bounds and month_bounds[0] <= plan_date <= month_bounds[1])

    def _scan_month(self, texts: list[str], fallback_year: int) -> tuple[int, int] | None:
        for text in texts:
            match = _YEAR_MONTH_RE.search(text)
            if match:
                year, month = int(match.group(1)), int(match.group(2))
                if 1 <= month <= 12:
                    return year, month
        for text in texts:
            match = _MONTH_RE.search(text)
            if match:
                month = int(match.group(1))
                if 1 <= month <= 12:
                    return fallback_year, month
        return None

    def _scan_block(self, texts: list[str]) -> str | None:
        for text in texts:
            if not text:
                continue
            if "非头孢" in text:
                return "non_cephalosporin"
            if "头孢" in text:
                return "cephalosporin"
        return None

    def _extract_date(
        self,
        value: Any,
        year: int,
        month: int,
        allowed_start: date,
        allowed_end: date,
        *,
        collect_any: bool = False,
    ) -> tuple[date | None, str, str | None]:
        """返回 (日期, 类型, 错误信息)；类型为 date / invalid / out_of_period / none。"""
        plan_date: date | None = None
        if isinstance(value, datetime):
            plan_date = value.date()
        elif isinstance(value, date):
            plan_date = value
        else:
            raw = _text(value)
            if not raw:
                return None, "none", None
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                numeric = int(value)
                if 20000 <= numeric <= 80000:
                    plan_date = from_excel(numeric).date()
                elif 1 <= numeric <= 31:
                    return self._resolve_day_only(numeric, year, month, allowed_start, allowed_end)
                else:
                    return None, "none", None
            else:
                if raw.isdigit() and len(raw) >= 4 and 20000 <= int(raw) <= 80000:
                    plan_date = from_excel(int(raw)).date()
                else:
                    full = _FULL_DATE_RE.match(raw)
                    if full:
                        try:
                            plan_date = date(int(full.group(1)), int(full.group(2)), int(full.group(3)))
                        except ValueError:
                            return None, "invalid", f"日期表头「{raw}」无效，已忽略该列"
                    else:
                        month_day = _MONTH_DAY_RE.match(raw)
                        if month_day:
                            try:
                                plan_date = date(year, int(month_day.group(1)), int(month_day.group(2)))
                            except ValueError:
                                return None, "invalid", f"日期表头「{raw}」无效，已忽略该列"
                        else:
                            day_only = _DAY_ONLY_RE.match(raw)
                            if day_only:
                                return self._resolve_day_only(
                                    int(day_only.group(1)), year, month, allowed_start, allowed_end
                                )
                            return None, "none", None
        if plan_date is not None and not collect_any and not (allowed_start <= plan_date <= allowed_end):
            return None, "out_of_period", f"日期 {plan_date.isoformat()} 不在计划周期内，已忽略该列"
        return plan_date, "date", None

    def _resolve_day_only(
        self,
        day: int,
        year: int,
        month: int,
        allowed_start: date,
        allowed_end: date,
    ) -> tuple[date | None, str, str | None]:
        candidates: list[date] = []
        cursor = date(allowed_start.year, allowed_start.month, 1)
        while cursor <= allowed_end:
            last_day = calendar.monthrange(cursor.year, cursor.month)[1]
            if day <= last_day:
                candidate = date(cursor.year, cursor.month, day)
                if allowed_start <= candidate <= allowed_end:
                    candidates.append(candidate)
            if cursor.month == 12:
                cursor = date(cursor.year + 1, 1, 1)
            else:
                cursor = date(cursor.year, cursor.month + 1, 1)
        if not candidates:
            return None, "invalid", f"日期表头「{day}」无效（{year}年{month}月无该日期），已忽略该列"
        return candidates[0], "date", None

    def _find_header_cols(self, row: list[Any]) -> tuple[int | None, int, int] | None:
        texts = [_norm(cell) for cell in row]
        workshop_col: int | None = None
        step_col: int | None = None
        batch_col: int | None = None
        for index, text in enumerate(texts):
            if not text:
                continue
            if workshop_col is None and "车间" in text:
                workshop_col = index
            elif step_col is None and ("生产步骤" in text or "工序" in text or "步骤" in text):
                step_col = index
            elif batch_col is None and "批量" in text:
                batch_col = index
        if step_col is None or batch_col is None:
            return None
        return workshop_col, step_col, batch_col

    def _detect_workshop_title(self, texts: list[str], workshops: list[PlanWorkshop]) -> str | None:
        """从区块标题行识别车间（兼容导出模板「车间名（编码）」且无车间列的布局）。"""
        for text in texts:
            if not text or ("车间" not in text and "(" not in text and "（" not in text):
                continue
            norm_text = _norm(text)
            for workshop in workshops:
                name = _norm(workshop.name)
                code = _norm(workshop.code)
                if name and name in norm_text:
                    return workshop.code
                if code and (f"{code}车间" in norm_text or f"({code})" in norm_text):
                    return workshop.code
        return None

    def _build_date_cols(
        self,
        row: list[Any],
        batch_col: int,
        year: int,
        month: int,
        allowed_start: date,
        allowed_end: date,
        *,
        collect_any: bool = False,
    ) -> list[_DateCol]:
        columns: list[_DateCol] = []
        limit = min(len(row), batch_col + 1 + _MAX_SCAN_COLS_AFTER_BATCH)
        for index in range(batch_col + 1, limit):
            value = row[index]
            text = _norm(value)
            if not text and not isinstance(value, (int, float, datetime, date)):
                continue
            if text and any(hint in text for hint in _SUMMARY_HINTS):
                break
            plan_date, kind, message = self._extract_date(
                value, year, month, allowed_start, allowed_end, collect_any=collect_any
            )
            if kind == "none":
                break
            columns.append(_DateCol(col=index + 1, header=value, plan_date=plan_date, kind=kind, message=message))
        return columns

    async def _parse(self, plan: ProductionPlan, content: bytes, filename: str) -> PlanImportPreviewResponse:
        self._issue_keys = set()
        ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
        if ext not in {"xlsx", "xlsm"}:
            raise BadRequestException("仅支持导入 .xlsx / .xlsm 格式的 Excel 文件")
        try:
            workbook = load_workbook(io.BytesIO(content), data_only=True)
        except Exception as exc:  # noqa: BLE001 - 读取失败统一转业务异常
            raise BadRequestException(f"无法读取 Excel 文件：{exc}") from exc

        fallback_year, fallback_month = self._plan_year_month(plan)
        allowed_start, allowed_end = self._allowed_bounds(plan)
        issues: list[PlanImportIssue] = []
        raw_lines: dict[tuple[str, str], _RawLine] = {}
        workshops = await self.repository.list_workshops()

        for worksheet in workbook.worksheets:
            merged_ranges: dict[tuple[int, int], tuple[int, int, int, int]] = {}
            merged_cover: dict[tuple[int, int], tuple[int, int, int, int]] = {}
            for merged in worksheet.merged_cells.ranges:
                bounds = (merged.min_row, merged.max_row, merged.min_col, merged.max_col)
                merged_ranges[(merged.min_row, merged.min_col)] = bounds
                for row_index in range(merged.min_row, merged.max_row + 1):
                    for col_index in range(merged.min_col, merged.max_col + 1):
                        merged_cover[(row_index, col_index)] = bounds

            max_col = worksheet.max_column or 0
            context_year, context_month = fallback_year, fallback_month
            header_cols: tuple[int | None, int, int] | None = None
            date_cols: list[_DateCol] = []
            date_col_by_col: dict[int, _DateCol] = {}
            block_workshop_raw: str | None = None
            context_block: str | None = None

            for row_index, raw_row in enumerate(worksheet.iter_rows(values_only=True), start=1):
                row = list(raw_row) + [None] * max(0, max_col - len(raw_row))
                texts = [_text(cell) for cell in row]
                month_found = self._scan_month(texts, context_year)
                if month_found:
                    context_year, context_month = month_found
                block_found = self._scan_block(texts)
                if block_found:
                    context_block = block_found
                detected_workshop = self._detect_workshop_title(texts, workshops)
                nonempty_count = sum(1 for text in texts if text.strip())
                if detected_workshop is not None and (header_cols is None or nonempty_count <= 2):
                    block_workshop_raw = detected_workshop
                    if header_cols is not None:
                        header_cols = None
                        date_cols = []
                        date_col_by_col = {}
                    if nonempty_count <= 2:
                        continue

                header = self._find_header_cols(row)
                if header is not None:
                    header_cols = header
                    date_cols = self._build_date_cols(
                        row, header[2], context_year, context_month, allowed_start, allowed_end
                    )
                    date_col_by_col = {col.col: col for col in date_cols}
                    for col in date_cols:
                        if col.message:
                            self._add_issue(issues, row_index, col.message)
                    continue

                if header_cols is None or not date_cols:
                    continue
                workshop_col, step_col, batch_col = header_cols
                workshop_raw = _text(
                    row[workshop_col] if workshop_col is not None and workshop_col < len(row) else None
                ) or (block_workshop_raw or "")
                step_raw = _text(row[step_col] if step_col < len(row) else None)
                batch_raw = _text(row[batch_col] if batch_col < len(row) else None)
                if any(step_raw.startswith(hint) for hint in _FOOTER_HINTS) or any(
                    workshop_raw.startswith(hint) for hint in _FOOTER_HINTS
                ):
                    header_cols = None
                    date_cols = []
                    continue
                if not workshop_raw or not step_raw:
                    if not step_raw:
                        header_cols = None
                        date_cols = []
                    elif workshop_col is not None and not _text(row[workshop_col] if workshop_col < len(row) else None):
                        header_cols = None
                        date_cols = []
                    continue

                line_key = (_norm_name(workshop_raw), _norm_name(step_raw))
                raw_line = raw_lines.get(line_key)
                if raw_line is None:
                    raw_line = _RawLine(
                        row_num=row_index,
                        workshop_raw=workshop_raw,
                        step_raw=step_raw,
                        batch_raw=batch_raw,
                        block=context_block,
                    )
                    raw_lines[line_key] = raw_line
                elif not raw_line.batch_raw and batch_raw:
                    raw_line.batch_raw = batch_raw

                self._parse_data_row(
                    row_index=row_index,
                    row=row,
                    date_cols=date_cols,
                    date_col_by_col=date_col_by_col,
                    merged_ranges=merged_ranges,
                    merged_cover=merged_cover,
                    raw_line=raw_line,
                    issues=issues,
                )

        return await self._resolve_lines(plan, raw_lines, issues, filename, workshops)

    def _parse_data_row(
        self,
        *,
        row_index: int,
        row: list[Any],
        date_cols: list[_DateCol],
        date_col_by_col: dict[int, _DateCol],
        merged_ranges: dict[tuple[int, int], tuple[int, int, int, int]],
        merged_cover: dict[tuple[int, int], tuple[int, int, int, int]],
        raw_line: _RawLine,
        issues: list[PlanImportIssue],
    ) -> None:
        ordered_cols = sorted(date_cols, key=lambda item: item.col)
        pending_texts: list[tuple[date, str]] = []

        def flush_texts() -> None:
            if not pending_texts:
                return
            joined = "".join(text for _, text in pending_texts)
            if any(_is_note_text(text) for _, text in pending_texts):
                for plan_date, text in pending_texts:
                    raw_line.notes.append((plan_date, text, row_index))
            else:
                event_text = re.sub(r"\s+", "", joined)[:_MAX_EVENT_LEN]
                raw_line.events.append((event_text, pending_texts[0][0], pending_texts[-1][0], row_index))
            pending_texts.clear()

        index = 0
        while index < len(ordered_cols):
            date_col = ordered_cols[index]
            col = date_col.col
            index += 1
            if date_col.plan_date is None:
                flush_texts()
                continue
            merge_bounds = merged_cover.get((row_index, col))
            if merge_bounds is not None:
                min_row, max_row, min_col, max_col = merge_bounds
                if (row_index, col) != (min_row, min_col):
                    continue
                span_cols = [
                    inner
                    for inner in range(min_col, max_col + 1)
                    if inner in date_col_by_col and date_col_by_col[inner].plan_date is not None
                ]
                if not span_cols:
                    continue
                value = row[col - 1] if col - 1 < len(row) else None
                span_dates: list[date] = []
                for inner in span_cols:
                    inner_date = date_col_by_col[inner].plan_date
                    if inner_date is not None:
                        span_dates.append(inner_date)
                if not span_dates:
                    continue
                number = _to_decimal(value)
                if number is not None:
                    flush_texts()
                    raw_line.numbers.append((span_dates[0], number, row_index))
                else:
                    text = _text(value)
                    if text:
                        flush_texts()
                        if _is_note_text(text):
                            for span_date in span_dates:
                                raw_line.notes.append((span_date, text, row_index))
                        else:
                            raw_line.events.append(
                                (
                                    re.sub(r"\s+", "", text)[:_MAX_EVENT_LEN],
                                    span_dates[0],
                                    span_dates[-1],
                                    row_index,
                                )
                            )
                while index < len(ordered_cols) and ordered_cols[index].col <= max_col:
                    index += 1
                continue
            value = row[col - 1] if col - 1 < len(row) else None
            number = _to_decimal(value)
            if number is not None:
                flush_texts()
                raw_line.numbers.append((date_col.plan_date, number, row_index))
                continue
            text = _text(value)
            if text:
                if pending_texts and _is_batch_label_text(text):
                    flush_texts()
                pending_texts.append((date_col.plan_date, text))
            else:
                flush_texts()
        flush_texts()

    async def _resolve_lines(
        self,
        plan: ProductionPlan,
        raw_lines: dict[tuple[str, str], _RawLine],
        issues: list[PlanImportIssue],
        filename: str,
        workshops: list[PlanWorkshop],
    ) -> PlanImportPreviewResponse:
        steps = await self.repository.list_steps()
        batch_sizes = await self.repository.list_batch_sizes()
        existing_lines = await self.repository.list_lines(plan.id)

        workshop_map: dict[str, PlanWorkshop] = {}
        for workshop_row in workshops:
            keys = {
                _norm_name(workshop_row.code),
                _norm_name(workshop_row.name),
                _norm(workshop_row.code),
                _norm(workshop_row.name),
            }
            for key in keys:
                if key:
                    workshop_map.setdefault(key, workshop_row)
        step_map: dict[str, PlanStep] = {}
        for step_row in steps:
            keys = {_norm_name(step_row.name), _norm_name(step_row.code), _norm(step_row.name), _norm(step_row.code)}
            for key in keys:
                if key:
                    step_map.setdefault(key, step_row)
        batch_by_id = {row.id: row for row in batch_sizes}
        approved_by_scope: dict[tuple[uuid.UUID, uuid.UUID], list[StepBatchSize]] = {}
        for row in batch_sizes:
            if row.status == "approved":
                approved_by_scope.setdefault((row.workshop_id, row.step_id), []).append(row)
        line_by_scope: dict[tuple[uuid.UUID, uuid.UUID], PlanLine] = {
            (line.workshop_id, line.step_id): line for line in existing_lines
        }

        result_lines: list[PlanImportLine] = []
        skipped_rows = 0
        new_workshops: list[str] = []
        new_steps: list[str] = []
        new_batch_sizes: list[str] = []
        seen_new_workshops: set[str] = set()
        seen_new_steps: set[str] = set()
        seen_new_batches: set[tuple[str, str, str]] = set()

        def record_new_workshop(code: str, name: str) -> None:
            key = _norm_name(code) or _norm_name(name)
            if key not in seen_new_workshops:
                seen_new_workshops.add(key)
                new_workshops.append(f"{code}（{name}）")

        def record_new_step(step_name: str) -> None:
            key = _norm_name(step_name)
            if key not in seen_new_steps:
                seen_new_steps.add(key)
                new_steps.append(step_name)

        def record_new_batch(workshop_label: str, step_label: str, batch_size_kg: Decimal) -> None:
            key = (_norm_name(workshop_label), _norm_name(step_label), str(batch_size_kg))
            if key not in seen_new_batches:
                seen_new_batches.add(key)
                new_batch_sizes.append(f"{workshop_label} · {step_label} · {batch_size_kg}Kg/批")

        for raw_line in raw_lines.values():
            matched_workshop = workshop_map.get(_norm_name(raw_line.workshop_raw)) or workshop_map.get(
                _norm(raw_line.workshop_raw)
            )
            matched_step = step_map.get(_norm_name(raw_line.step_raw)) or step_map.get(_norm(raw_line.step_raw))
            batch_match = _BATCH_NUMBER_RE.search(raw_line.batch_raw)
            batch_number = _to_decimal(batch_match.group(1)) if batch_match else None

            auto_workshop = matched_workshop is None
            auto_step = matched_step is None
            workshop: PlanWorkshop | None
            if auto_workshop:
                raw_ws = raw_line.workshop_raw.strip()
                if "车间" in raw_ws:
                    workshop_code = raw_ws.replace("车间", "").strip() or raw_ws
                    workshop_name = raw_ws if raw_ws.endswith("车间") else f"{raw_ws}车间"
                else:
                    workshop_code = raw_ws
                    workshop_name = f"{raw_ws}车间"
                workshop_block = raw_line.block or "non_cephalosporin"
                workshop = None
                record_new_workshop(workshop_code, workshop_name)
            else:
                assert matched_workshop is not None
                workshop = matched_workshop
                workshop_code = workshop.code
                workshop_name = workshop.name
                workshop_block = workshop.block

            step: PlanStep | None
            if auto_step:
                step = None
                step_name = raw_line.step_raw
                step_code: str | None = None
                record_new_step(step_name)
            else:
                assert matched_step is not None
                step = matched_step
                step_name = step.name
                step_code = step.code

            existing_line: PlanLine | None = None
            if workshop is not None and step is not None:
                existing_line = line_by_scope.get((workshop.id, step.id))

            line_id: uuid.UUID | None
            batch_size_id: uuid.UUID | None
            batch_size_kg: Decimal
            action: str
            plan_nature: str
            daily_limit: int | None = None
            auto_batch_size = False
            if existing_line is not None:
                line_id = existing_line.id
                batch_size_id = existing_line.batch_size_id
                batch_size_kg = existing_line.batch_size_kg
                action = "existing"
                plan_nature = existing_line.plan_nature
                batch_config = batch_by_id.get(existing_line.batch_size_id)
                daily_limit = batch_config.daily_batch_limit if batch_config else None
                if batch_number is not None and abs(batch_number - batch_size_kg) > Decimal("0.01"):
                    self._add_issue(
                        issues,
                        raw_line.row_num,
                        f"第 {raw_line.row_num} 行批量「{raw_line.batch_raw}」与计划行批量 {batch_size_kg} KG "
                        "不一致，按计划行批量计算",
                    )
            elif workshop is not None and step is not None:
                configs = approved_by_scope.get((workshop.id, step.id), [])
                chosen: StepBatchSize | None = None
                if batch_number is not None:
                    chosen = next(
                        (cfg for cfg in configs if abs(cfg.batch_size_kg - batch_number) <= Decimal("0.01")),
                        None,
                    )
                elif configs:
                    chosen = configs[0]
                if chosen is not None:
                    line_id = None
                    batch_size_id = chosen.id
                    batch_size_kg = chosen.batch_size_kg
                    action = "create"
                    plan_nature = "formal" if workshop_block == "cephalosporin" else "mass_production"
                    daily_limit = chosen.daily_batch_limit
                elif batch_number is not None and batch_number > 0:
                    line_id = None
                    batch_size_id = None
                    batch_size_kg = batch_number
                    action = "create"
                    plan_nature = "formal" if workshop_block == "cephalosporin" else "mass_production"
                    auto_batch_size = True
                    record_new_batch(workshop_code, step_name, batch_number)
                else:
                    self._add_issue(
                        issues,
                        raw_line.row_num,
                        f"第 {raw_line.row_num} 行缺少批量，无法自动新建批量配置："
                        f"车间 {workshop_code} / 工序 {step_name}",
                    )
                    skipped_rows += 1
                    continue
            else:
                if batch_number is None or batch_number <= 0:
                    self._add_issue(
                        issues,
                        raw_line.row_num,
                        f"第 {raw_line.row_num} 行缺少批量，无法自动新建批量配置："
                        f"车间 {workshop_code} / 工序 {step_name}",
                    )
                    skipped_rows += 1
                    continue
                line_id = None
                batch_size_id = None
                batch_size_kg = batch_number
                action = "create"
                plan_nature = "formal" if workshop_block == "cephalosporin" else "mass_production"
                auto_batch_size = True
                record_new_batch(workshop_code, step_name, batch_number)

            cells: dict[date, PlanImportCell] = {}
            quantities = [quantity for _, quantity, _ in raw_line.numbers if quantity > 0]
            use_batch_count_mode = False
            if quantities and batch_size_kg > 0:
                limit = daily_limit if daily_limit is not None else 31
                all_small_integers = all(
                    quantity == quantity.to_integral_value() and quantity <= limit for quantity in quantities
                )
                any_not_multiple = any(
                    (quantity / batch_size_kg) != (quantity / batch_size_kg).to_integral_value()
                    for quantity in quantities
                )
                use_batch_count_mode = all_small_integers and any_not_multiple
            for plan_date, quantity, row_num in raw_line.numbers:
                if batch_size_kg <= 0:
                    self._add_issue(issues, row_num, f"第 {row_num} 行批量无效：{batch_size_kg}，已跳过量值")
                    continue
                if quantity <= 0:
                    continue
                if use_batch_count_mode:
                    if quantity != quantity.to_integral_value():
                        self._add_issue(
                            issues, row_num, f"第 {row_num} 行 {plan_date.isoformat()} 批数不是整数，已跳过该格"
                        )
                        continue
                    batches = int(quantity)
                    if daily_limit is not None and batches > daily_limit:
                        self._add_issue(
                            issues,
                            row_num,
                            f"第 {row_num} 行 {plan_date.isoformat()} 批数 {batches} 超过日批上限 {daily_limit}，"
                            "已跳过该格",
                        )
                        continue
                    existing_cell = cells.get(plan_date)
                    if existing_cell is not None and existing_cell.batch_count not in (None, batches):
                        self._add_issue(
                            issues,
                            row_num,
                            f"第 {row_num} 行 {plan_date.isoformat()} 在表格中重复出现且批数不同，保留先出现的值",
                        )
                        continue
                    if existing_cell is None:
                        cells[plan_date] = PlanImportCell(plan_date=plan_date, batch_count=batches)
                    else:
                        existing_cell.batch_count = batches
                    continue
                batches_decimal = quantity / batch_size_kg
                if batches_decimal != batches_decimal.to_integral_value():
                    self._add_issue(
                        issues,
                        row_num,
                        f"第 {row_num} 行 {plan_date.isoformat()} 产量 {quantity} KG "
                        f"不能被批量 {batch_size_kg} KG 整除，已跳过该格",
                    )
                    continue
                batches = int(batches_decimal)
                if batches <= 0:
                    continue
                if daily_limit is not None and batches > daily_limit:
                    self._add_issue(
                        issues,
                        row_num,
                        f"第 {row_num} 行 {plan_date.isoformat()} 批数 {batches} 超过日批上限 {daily_limit}，"
                        "已跳过该格",
                    )
                    continue
                existing_cell = cells.get(plan_date)
                if existing_cell is not None and existing_cell.batch_count not in (None, batches):
                    self._add_issue(
                        issues,
                        row_num,
                        f"第 {row_num} 行 {plan_date.isoformat()} 在表格中重复出现且批数不同，保留先出现的值",
                    )
                    continue
                if existing_cell is None:
                    cells[plan_date] = PlanImportCell(plan_date=plan_date, batch_count=batches)
                else:
                    existing_cell.batch_count = batches

            for plan_date, text, row_num in raw_line.notes:
                existing_cell = cells.get(plan_date)
                if existing_cell is None:
                    cells[plan_date] = PlanImportCell(plan_date=plan_date, note=text)
                elif existing_cell.note is None:
                    existing_cell.note = text
                elif existing_cell.note != text:
                    self._add_issue(
                        issues,
                        row_num,
                        f"第 {row_num} 行 {plan_date.isoformat()} 备注重复且内容不同，保留先出现的内容",
                    )

            events = [
                PlanImportEvent(event_type=event_type, start_date=start_date, end_date=end_date)
                for event_type, start_date, end_date, _ in raw_line.events
            ]
            events.sort(key=lambda item: (item.start_date, item.end_date))
            if auto_batch_size:
                max_batches = max(
                    (cell.batch_count for cell in cells.values() if cell.batch_count is not None),
                    default=1,
                )
                daily_limit = max(1, max_batches)

            result_lines.append(
                PlanImportLine(
                    row_num=raw_line.row_num,
                    workshop_id=workshop.id if workshop is not None else None,
                    workshop_code=workshop_code,
                    workshop_name=workshop_name,
                    workshop_block=workshop_block,
                    step_id=step.id if step is not None else None,
                    step_code=step_code,
                    step_name=step_name,
                    batch_size_id=batch_size_id,
                    batch_size_kg=batch_size_kg,
                    batch_size_text=raw_line.batch_raw or None,
                    daily_batch_limit=daily_limit,
                    auto_create_workshop=auto_workshop,
                    auto_create_step=auto_step,
                    auto_create_batch_size=auto_batch_size,
                    line_id=line_id,
                    action=action,
                    plan_nature=plan_nature,
                    cells=sorted(cells.values(), key=lambda item: item.plan_date),
                    events=events,
                )
            )

        matched_rows = sum(1 for line in result_lines if line.action == "existing")
        new_rows = sum(1 for line in result_lines if line.action == "create")
        return PlanImportPreviewResponse(
            file_name=filename or None,
            period_start=plan.period_start,
            period_end=plan.period_end,
            has_existing_data=False,
            total_rows=len(result_lines) + skipped_rows,
            matched_rows=matched_rows,
            new_rows=new_rows,
            skipped_rows=skipped_rows,
            cell_count=sum(1 for line in result_lines for cell in line.cells if cell.batch_count is not None),
            event_count=sum(len(line.events) for line in result_lines),
            note_count=sum(1 for line in result_lines for cell in line.cells if cell.note),
            new_workshops=new_workshops,
            new_steps=new_steps,
            new_batch_sizes=new_batch_sizes,
            lines=result_lines,
            issues=issues,
        )
