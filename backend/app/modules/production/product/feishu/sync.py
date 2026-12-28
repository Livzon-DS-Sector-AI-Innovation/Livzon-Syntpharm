"""Bidirectional sync service for product outputs and Feishu Bitable."""

import logging
from datetime import date
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.production.product.feishu.bitable import (
    ProductBitableClient,
    _extract_date,
    _extract_number,
    _extract_text,
    _to_ms_timestamp,
)
from app.modules.production.product.output_schemas import PreviewPullResponse, PreviewPushResponse
from app.modules.production.product.sync_operation_log_model import SyncOperationLog

logger = logging.getLogger(__name__)

__all__ = ["MAX_SYNC_RETRIES", "ProductSyncService", "SyncOperationLog"]

# 推送失败记录自动重试上限（product_sync_scheduler 周期任务据此筛选，避免无限重试）
MAX_SYNC_RETRIES = 3

# 与「产品管理」多维表格列名一一对应（字段名含全角括号，勿随手改）。
DEFAULT_FIELD_MAPPING = {
    "workshop": "车间（生产车间）",
    "product_name": "产品名称（产品）",
    "batch_no": "批号（批次编号）",
    "production_date": "生产日期（生产开始日）",
    "end_date": "结束日期（完工日）",
    "weight": "重量（产出量）",
    "unit": "单位（计量单位）",
    "notes": "备注（说明）",
}


def _lookup_field(fields: dict[str, Any], name: str) -> Any:
    """按配置的列名取值；找不到时用全角括号前的短名兜底（兼容旧版映射/简写列名）。"""
    if name in fields:
        return fields[name]
    short = name.split("（")[0]
    for key, value in fields.items():
        if key.split("（")[0] == short:
            return value
    return None


class ProductSyncService:
    """Bidirectional sync between product outputs and Feishu Bitable."""

    def __init__(self, db: AsyncSession, app_token: str, table_id: str, field_mapping: dict[str, Any] | None = None):
        self.db = db
        self.bitable = ProductBitableClient(app_token, table_id)
        self.field_mapping = field_mapping or DEFAULT_FIELD_MAPPING
        self.reverse_mapping = {v: k for k, v in self.field_mapping.items()}

    async def preview_push(self, product_id: str | None = None) -> PreviewPushResponse:
        """预览推送操作，不实际执行"""
        logger.info("预览推送到飞书", extra={"product_id": product_id})

        # 获取飞书所有记录
        all_feishu_records = await self.bitable.list_records(page_size=500)
        feishu_record_map = {}
        for record in all_feishu_records:
            data = self._extract_record_data(record.get("fields", {}))
            batch_no = str(data.get("batch_no", "")).strip()
            product_name = str(data.get("product_name", "")).strip()
            workshop = str(data.get("workshop", "")).strip()
            if batch_no and product_name and workshop:
                key = (batch_no, product_name, workshop)
                feishu_record_map[key] = record.get("record_id")

        # 查询平台记录
        query = text("""
            SELECT id, workshop, product_name, batch_no, production_date, end_date, weight, unit, notes
            FROM production.product_outputs
            WHERE is_deleted = false
            AND (product_id = :product_id OR :product_id IS NULL)
        """)
        result = await self.db.execute(query, {"product_id": product_id})
        rows = result.fetchall()

        # 分析变更
        to_create = []
        to_update = []
        to_skip: list[dict[str, Any]] = []

        for row in rows:
            record_id, workshop, product_name, batch_no, production_date, end_date, weight, unit, notes = row
            key = (batch_no, product_name, workshop)

            if key in feishu_record_map:
                to_update.append(
                    {
                        "batch_no": batch_no,
                        "product_name": product_name,
                        "workshop": workshop,
                        "production_date": str(production_date),
                        "weight": weight,
                        "action": "更新",
                    }
                )
            else:
                to_create.append(
                    {
                        "batch_no": batch_no,
                        "product_name": product_name,
                        "workshop": workshop,
                        "production_date": str(production_date),
                        "weight": weight,
                        "action": "新增",
                    }
                )

        return PreviewPushResponse(
            to_create=to_create,
            to_update=to_update,
            to_skip=to_skip,
        )

    async def preview_pull(self, product_id: str | None = None) -> PreviewPullResponse:
        """预览拉取操作，不实际执行"""
        logger.info("预览从飞书拉取", extra={"product_id": product_id})

        # 获取飞书所有记录
        all_feishu_records = await self.bitable.list_records(page_size=500)

        # 查询平台现有记录
        query = text("""
            SELECT batch_no, product_name, workshop, production_date
            FROM production.product_outputs
            WHERE is_deleted = false
            AND (product_id = :product_id OR :product_id IS NULL)
        """)
        result = await self.db.execute(query, {"product_id": product_id})
        existing_records = {(row[0], row[1], row[2], str(row[3])) for row in result.fetchall()}

        # 分析变更
        to_create = []
        to_update = []

        for record in all_feishu_records:
            data = self._extract_record_data(record.get("fields", {}))
            batch_no = str(data.get("batch_no", "")).strip()
            product_name = str(data.get("product_name", "")).strip()
            workshop = str(data.get("workshop", "")).strip()
            production_date = str(data.get("production_date", "")).strip()

            if not batch_no or not product_name or not workshop:
                continue

            key = (batch_no, product_name, workshop, production_date)
            weight = data.get("weight", 0.0)

            if key in existing_records:
                to_update.append(
                    {
                        "batch_no": batch_no,
                        "product_name": product_name,
                        "workshop": workshop,
                        "production_date": production_date,
                        "weight": weight,
                        "action": "更新",
                    }
                )
            else:
                to_create.append(
                    {
                        "batch_no": batch_no,
                        "product_name": product_name,
                        "workshop": workshop,
                        "production_date": production_date,
                        "weight": weight,
                        "action": "新增",
                    }
                )

        return PreviewPullResponse(
            to_create=to_create,
            to_update=to_update,
        )

    async def push_to_feishu(self, product_id: str | None = None, only_failed: bool = False) -> dict[str, Any]:
        """推送产量记录到飞书。

        only_failed=False 为手动全量推送：所有未删除记录都会对齐一次飞书；
        only_failed=True 供周期重试任务使用：只推 sync_status='failed' 且
        sync_retry_count 未达上限（MAX_SYNC_RETRIES）的记录。
        """
        logger.info("开始推送到飞书", extra={"product_id": product_id, "only_failed": only_failed})

        if only_failed:
            query = text("""
                SELECT id, workshop, product_name, batch_no, production_date, end_date, weight, unit, notes
                FROM production.product_outputs
                WHERE is_deleted = false
                AND sync_status = 'failed'
                AND sync_retry_count < :max_retries
                AND (product_id = :product_id OR :product_id IS NULL)
            """)
            result = await self.db.execute(query, {"product_id": product_id, "max_retries": MAX_SYNC_RETRIES})
        else:
            query = text("""
                SELECT id, workshop, product_name, batch_no, production_date, end_date, weight, unit, notes
                FROM production.product_outputs
                WHERE is_deleted = false
                AND (product_id = :product_id OR :product_id IS NULL)
            """)
            result = await self.db.execute(query, {"product_id": product_id})
        rows = result.fetchall()
        logger.info("待推送记录统计", extra={"count": len(rows), "only_failed": only_failed})
        if not rows:
            return {
                "imported": 0,
                "updated": 0,
                "skipped": 0,
                "errors": [],
                "message": "推送完成：新增 0 条，更新 0 条，失败 0 条",
            }

        # 一次性获取飞书所有记录，建立批号→record_id 映射
        logger.info("获取飞书所有记录", extra={"page_size": 500})
        all_feishu_records = await self.bitable.list_records(page_size=500)
        feishu_record_map = {}  # (batch_no, product_name, workshop) -> record_id
        for record in all_feishu_records:
            data = self._extract_record_data(record.get("fields", {}))
            batch_no = str(data.get("batch_no", "")).strip()
            product_name = str(data.get("product_name", "")).strip()
            workshop = str(data.get("workshop", "")).strip()
            if batch_no and product_name and workshop:
                key = (batch_no, product_name, workshop)
                feishu_record_map[key] = record.get("record_id")
        logger.info("飞书记录统计", extra={"count": len(feishu_record_map)})

        imported = 0
        updated = 0
        skipped = 0
        errors: list[str] = []
        to_create = []
        to_update = []

        for row in rows:
            record_id, workshop, product_name, batch_no, production_date, end_date, weight, unit, notes = row

            fields = self._build_feishu_fields(
                {
                    "workshop": workshop,
                    "product_name": product_name,
                    "batch_no": batch_no,
                    "production_date": production_date,
                    "end_date": end_date,
                    "weight": weight,
                    "unit": unit,
                    "notes": notes,
                }
            )

            # 直接从映射表查找，不再调用 API
            key = (batch_no, product_name, workshop)
            feishu_record_id = feishu_record_map.get(key)
            logger.info("批号匹配飞书记录", extra={"batch_no": batch_no, "feishu_record_id": feishu_record_id})

            try:
                if feishu_record_id:
                    await self.bitable.update_record(feishu_record_id, fields)
                    updated += 1
                    to_update.append({"batch_no": batch_no, "action": "update"})
                    await self.db.execute(
                        text("""
                        UPDATE production.product_outputs
                        SET feishu_record_id = :feishu_record_id, sync_status = 'synced',
                            sync_retry_count = 0
                        WHERE id = :record_id
                    """),
                        {"feishu_record_id": feishu_record_id, "record_id": record_id},
                    )
                else:
                    create_result = await self.bitable.create_record(fields)
                    feishu_record_id = create_result.get("record_id")
                    if not feishu_record_id:
                        raise RuntimeError("飞书创建记录未返回 record_id")
                    imported += 1
                    to_create.append({"batch_no": batch_no, "action": "create"})
                    await self.db.execute(
                        text("""
                        UPDATE production.product_outputs
                        SET feishu_record_id = :feishu_record_id, sync_status = 'synced',
                            sync_retry_count = 0
                        WHERE id = :record_id
                    """),
                        {"feishu_record_id": feishu_record_id, "record_id": record_id},
                    )
            except Exception as e:
                errors.append(f"批号 {batch_no}: {str(e)}")
                logger.exception(
                    "推送产量记录到飞书失败",
                    extra={
                        "biz_module": "production",
                        "product_id": product_id,
                        "batch_no": batch_no,
                        "record_id": str(record_id),
                    },
                )
                # 降级留痕（backend/AGENTS.md「降级策略」）：失败记录标 failed 并累计重试次数；
                # product_sync_scheduler 的周期任务会按 MAX_SYNC_RETRIES 上限自动重推开 failed 记录，
                # 手动推送（only_failed=False）则全量对齐所有未删除记录。
                try:
                    await self.db.execute(
                        text("""
                        UPDATE production.product_outputs
                        SET sync_status = 'failed', sync_retry_count = sync_retry_count + 1
                        WHERE id = :record_id
                    """),
                        {"record_id": record_id},
                    )
                except Exception:
                    logger.exception(
                        "标记同步失败状态出错",
                        extra={"biz_module": "production", "batch_no": batch_no, "record_id": str(record_id)},
                    )

        await self.db.commit()

        # 记录操作日志（无实际变更时不写，避免周期重试任务产生空日志）
        if to_create or to_update or errors:
            operation_records = [{"batch_no": r["batch_no"], "action": r["action"]} for r in (to_create + to_update)]
            await SyncOperationLog.log_operation(self.db, product_id or "", "push", operation_records)

        return {
            "imported": imported,
            "updated": updated,
            "skipped": skipped,
            "errors": errors,
            "message": f"推送完成：新增 {imported} 条，更新 {updated} 条，失败 {len(errors)} 条",
        }

    async def pull_from_feishu(self, product_id: str | None = None) -> dict[str, Any]:
        logger.info("开始从飞书拉取数据", extra={"product_id": product_id})
        feishu_records = await self.bitable.list_records()
        logger.info("飞书记录获取完成", extra={"count": len(feishu_records)})

        imported = 0
        updated = 0
        skipped = 0
        errors: list[str] = []
        to_create = []
        to_update = []

        for feishu_record in feishu_records:
            record_id = feishu_record.get("record_id", "")
            fields = feishu_record.get("fields", {})

            data = self._extract_record_data(fields)
            logger.info("飞书记录数据提取完成", extra={"record_id": record_id, "fields_count": len(data)})

            workshop = str(data.get("workshop", "")).strip()
            product_name = str(data.get("product_name", "")).strip()
            batch_no = str(data.get("batch_no", "")).strip()
            production_date_str = str(data.get("production_date", "")).strip()
            end_date_str = str(data.get("end_date", "")).strip()
            weight = data.get("weight", 0.0)
            unit = str(data.get("unit", "kg")).strip() or "kg"
            notes = str(data.get("notes", "")).strip() or None

            if not workshop or not product_name or not batch_no or not production_date_str:
                logger.warning(
                    "飞书记录缺少必填字段，已跳过",
                    extra={
                        "biz_module": "production",
                        "product_id": product_id,
                        "feishu_record_id": record_id,
                        "batch_no": batch_no,
                    },
                )
                continue

            try:
                production_date = date.fromisoformat(production_date_str)
                end_date = date.fromisoformat(end_date_str) if end_date_str else None
            except ValueError:
                logger.warning(
                    "飞书记录日期格式非法，已跳过",
                    extra={
                        "biz_module": "production",
                        "product_id": product_id,
                        "feishu_record_id": record_id,
                        "batch_no": batch_no,
                        "production_date": production_date_str,
                        "end_date": end_date_str,
                    },
                )
                continue

            try:
                result = await self.db.execute(
                    text("""
                    SELECT id, feishu_record_id, sync_status FROM production.product_outputs
                    WHERE is_deleted = false
                    AND workshop = :workshop
                    AND product_name = :product_name
                    AND batch_no = :batch_no
                    AND production_date = :production_date
                """),
                    {
                        "workshop": workshop,
                        "product_name": product_name,
                        "batch_no": batch_no,
                        "production_date": production_date,
                    },
                )
                existing = result.first()

                if existing:
                    local_id = existing[0]
                    await self.db.execute(
                        text("""
                        UPDATE production.product_outputs
                        SET weight = :weight, unit = :unit, notes = :notes,
                            end_date = :end_date, feishu_record_id = :feishu_record_id,
                            sync_status = 'synced'
                        WHERE id = :local_id
                    """),
                        {
                            "weight": weight,
                            "unit": unit,
                            "notes": notes,
                            "end_date": end_date,
                            "feishu_record_id": record_id,
                            "local_id": local_id,
                        },
                    )
                    updated += 1
                    to_update.append({"batch_no": batch_no, "action": "update"})
                else:
                    product_result = await self.db.execute(
                        text("""
                        SELECT id FROM production.products
                        WHERE name = :product_name AND workshop = :workshop AND is_deleted = false
                        LIMIT 1
                    """),
                        {"product_name": product_name, "workshop": workshop},
                    )
                    product_row = product_result.first()
                    pid = product_row[0] if product_row else None

                    await self.db.execute(
                        text("""
                        INSERT INTO production.product_outputs
                        (id, product_id, workshop, product_name, batch_no,
                         production_date, end_date, weight, unit, notes,
                         feishu_record_id, sync_status)
                        VALUES (gen_random_uuid(), :product_id, :workshop, :product_name, :batch_no,
                                :production_date, :end_date, :weight, :unit, :notes,
                                :feishu_record_id, 'synced')
                    """),
                        {
                            "product_id": pid,
                            "workshop": workshop,
                            "product_name": product_name,
                            "batch_no": batch_no,
                            "production_date": production_date,
                            "end_date": end_date,
                            "weight": weight,
                            "unit": unit,
                            "notes": notes,
                            "feishu_record_id": record_id,
                        },
                    )
                    imported += 1
                    to_create.append({"batch_no": batch_no, "action": "create"})
            except Exception as e:
                errors.append(f"批号 {batch_no}: {str(e)}")
                logger.exception(
                    "从飞书拉取产量记录失败",
                    extra={
                        "biz_module": "production",
                        "product_id": product_id,
                        "feishu_record_id": record_id,
                        "batch_no": batch_no,
                    },
                )

        await self.db.commit()

        # 记录操作日志
        operation_records = [{"batch_no": r["batch_no"], "action": r["action"]} for r in (to_create + to_update)]
        await SyncOperationLog.log_operation(self.db, product_id or "", "pull", operation_records)

        return {
            "imported": imported,
            "updated": updated,
            "skipped": skipped,
            "errors": errors,
            "message": f"拉取完成：新增 {imported} 条，更新 {updated} 条，失败 {len(errors)} 条",
        }

    async def bidirectional_sync(self, product_id: str | None = None) -> dict[str, Any]:
        push_result = await self.push_to_feishu(product_id)
        pull_result = await self.pull_from_feishu(product_id)

        return {
            "push": push_result,
            "pull": pull_result,
            "message": f"双向同步完成 - 推送: {push_result['message']} | 拉取: {pull_result['message']}",
        }

    def _build_feishu_fields(self, data: dict[str, Any]) -> dict[str, Any]:
        fields: dict[str, Any] = {}
        for system_field, feishu_field in self.field_mapping.items():
            value = data.get(system_field)
            if value is None:
                continue
            if system_field in ("production_date", "end_date"):
                fields[feishu_field] = _to_ms_timestamp(value)
            elif system_field == "weight":
                fields[feishu_field] = float(value)
            elif system_field == "notes":
                fields[feishu_field] = str(value) if value else ""
            else:
                fields[feishu_field] = str(value)
        return fields

    def _extract_record_data(self, fields: dict[str, Any]) -> dict[str, Any]:
        data: dict[str, Any] = {}
        text_fields = ("workshop", "product_name", "batch_no", "unit", "notes")
        number_fields = ("weight",)
        date_fields = ("production_date", "end_date")

        for feishu_field, system_field in self.reverse_mapping.items():
            raw_value = _lookup_field(fields, feishu_field)
            if raw_value is None:
                continue
            if system_field in text_fields:
                data[system_field] = _extract_text(raw_value)
            elif system_field in number_fields:
                data[system_field] = _extract_number(raw_value)
            elif system_field in date_fields:
                data[system_field] = _extract_date(raw_value)
        return data

    async def _find_feishu_record(
        self, batch_no: str, product_name: str, workshop: str, production_date: date
    ) -> str | None:
        # 飞书 filter API 不支持带括号的字段名，改用获取所有记录后在代码中匹配
        all_records = await self.bitable.list_records(page_size=500)
        for record in all_records:
            data = self._extract_record_data(record.get("fields", {}))
            record_batch = str(data.get("batch_no", "")).strip()
            record_product = str(data.get("product_name", "")).strip()
            record_workshop = str(data.get("workshop", "")).strip()
            if record_batch == batch_no and record_product == product_name and record_workshop == workshop:
                return record.get("record_id")
        return None
