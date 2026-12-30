"""质量检验试剂管理 Service

提供质量检验模块试剂/标准品管理的业务逻辑。
"""

import json
import logging
import re
import uuid
from datetime import date
from typing import Any, cast

from sqlalchemy import Table, func, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.ai.service import AiLogService
from app.modules.quality.qms.reagent_models import ReagentQuality

logger = logging.getLogger(__name__)


class ReagentService:
    """试剂管理服务"""

    # AI识别提示词
    SYSTEM_PROMPT_REAGENT_LABEL = """你是制药QC实验室试剂标签识别专家。
请仔细分析试剂/标准品标签图片，提取以下信息：
1. 试剂名称（reagent_name）
2. 批号（lot_no）
3. 生产厂家（manufacturer）
4. 生产日期（production_date，格式 YYYY-MM-DD，如无法识别则返回 null）
5. 有效期（expiration_date，格式 YYYY-MM-DD，如无法识别则返回 null）
6. 含量/纯度（content，从以下选项中选择最匹配的）：
   - （A溶剂）
   - （B滴定剂）
   - /
   - GC
   - GR(优级纯)
   - HPLC
   - HPLC梯度级
   - IND（指示剂）
   - 单元素标准溶液
   - 分析纯AR
   - 分析纯II类ARII
   - 光谱纯SP
   - 化学纯CP
   - 缓冲液标准品
   - 基准试剂
   - 色谱HPLC级
   - 色谱级
   - 试剂级
   - 液相色谱纯
7. 规格（含单位，如 500g、1Kg、250ml、1L 等）

如果无法从图片中识别某些信息，请标注为 null。含量如果没有匹配的请填"/"。
请以JSON格式返回：
{
    "reagent_name": "...",
    "lot_no": "...",
    "manufacturer": "...",
    "production_date": "...",
    "expiration_date": "...",
    "content": "...",
    "specification": "...",
    "confidence": 0.85
}
confidence 表示识别置信度（0-1之间）。
"""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def list_reagents(
        self,
        keyword: str | None = None,
        category: str | None = None,
        status: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[dict[str, Any]], int]:
        """获取试剂列表（默认排除已软删除记录）"""
        table = ReagentQuality.__table__
        filters = [table.c.is_deleted == False]  # noqa: E712

        if keyword:
            like = f"%{keyword}%"
            filters.append(
                or_(
                    table.c.reagent_name.ilike(like),
                    table.c.lot_no.ilike(like),
                    table.c.reagent_no.ilike(like),
                    table.c.manufacturer.ilike(like),
                )
            )

        if category:
            filters.append(table.c.category == category)

        if status:
            filters.append(table.c.status == status)

        # 查询总数
        count_stmt = select(func.count()).select_from(table).where(*filters)
        total = (await self.session.execute(count_stmt)).scalar() or 0

        # 分页查询
        query_stmt = (
            select(table)
            .where(*filters)
            .order_by(table.c.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )

        result = await self.session.execute(query_stmt)
        reagents = [dict(row) for row in result.mappings().all()]

        return reagents, total

    async def get_reagent_by_id(self, reagent_id: str) -> dict[str, Any] | None:
        """根据ID获取试剂详情（已软删除的视为不存在）"""
        query_sql = text("""
            SELECT *
            FROM qms.qms_reagent_quality
            WHERE id = :id AND is_deleted = false
        """)
        result = await self.session.execute(query_sql, {"id": reagent_id})
        row = result.fetchone()

        if not row:
            return None

        columns = result.keys()
        return dict(zip(columns, row))

    async def get_next_incoming_lot_no(self, target_date: date = None) -> str:  # type: ignore[assignment]
        """获取当天的下一个入场批号
        格式：年月日9序号
        例如：260609901 表示2026年6月9日第1个
        """
        if target_date is None:
            target_date = date.today()

        # 格式化日期部分：YYMMDD (例如 260609)
        date_str = target_date.strftime("%y%m%d")

        # 查询当天最大的入场批号
        query_sql = text("""
            SELECT incoming_lot_no
            FROM qms.qms_reagent_quality
            WHERE incoming_lot_no LIKE :prefix
            ORDER BY incoming_lot_no DESC
            LIMIT 1
        """)
        prefix = f"{date_str}9%"

        result = await self.session.execute(query_sql, {"prefix": prefix})
        row = result.fetchone()

        next_seq = 1
        if row and row[0]:
            # 解析最大序号
            last_lot_no = str(row[0])
            if len(last_lot_no) >= 9:
                try:
                    # 格式: YYMMDD9XX，取最后2位
                    last_seq = int(last_lot_no[-2:])
                    next_seq = last_seq + 1
                except (ValueError, IndexError):
                    next_seq = 1

        # 生成新的入场批号：年月日9序号(2位)，如 260609901
        return f"{date_str}9{next_seq:02d}"

    async def create_reagent(
        self,
        data: dict[str, Any],
        operator: str | None = None,
    ) -> dict[str, Any]:
        """创建试剂记录"""
        reagent_id = str(uuid.uuid4())

        insert_sql = text("""
            INSERT INTO qms.qms_reagent_quality (
                id, reagent_label_urls, reagent_name, arrival_date,
                production_date, lot_no, incoming_lot_no, expiration_date,
                specification, category, reagent_no, content, manufacturer,
                quantity, unit, status, created_by
            ) VALUES (
                :id, CAST(:reagent_label_urls AS jsonb), :reagent_name, :arrival_date,
                :production_date, :lot_no, :incoming_lot_no, :expiration_date,
                :specification, :category, :reagent_no, :content, :manufacturer,
                :quantity, :unit, :status, :created_by
            )
            RETURNING *
        """)

        params = {
            "id": reagent_id,
            # 原生 SQL 无法推断 JSONB 目标类型，必须显式序列化 + CAST
            "reagent_label_urls": json.dumps(data.get("reagent_label_urls") or [], ensure_ascii=False),
            "reagent_name": data["reagent_name"],
            "arrival_date": data["arrival_date"],
            "production_date": data.get("production_date"),
            "lot_no": data["lot_no"],
            "incoming_lot_no": data.get("incoming_lot_no"),
            "expiration_date": data["expiration_date"],
            "specification": data.get("specification"),
            "category": data["category"],
            "reagent_no": data.get("reagent_no"),
            "content": data.get("content"),
            "manufacturer": data.get("manufacturer"),
            "quantity": data.get("quantity", 0),
            "unit": data["unit"],
            "status": data.get("status", "available"),
            "created_by": operator,
        }

        result = await self.session.execute(insert_sql, params)
        await self.session.commit()

        row = result.fetchone()
        columns = result.keys()
        return dict(zip(columns, row))  # type: ignore[arg-type]

    async def update_reagent(
        self,
        reagent_id: str,
        data: dict[str, Any],
    ) -> dict[str, Any] | None:
        """更新试剂记录"""
        table = cast(Table, ReagentQuality.__table__)
        # 只允许更新表中真实存在的列，非表字段直接拒绝，避免列名拼接
        unknown = set(data) - set(table.c.keys()) - {"id", "created_at"}
        if unknown:
            raise ValueError(f"不支持更新的字段: {', '.join(sorted(unknown))}")

        values = {
            key: value
            for key, value in data.items()
            if value is not None and key not in ("id", "created_at") and key in table.c
        }

        if not values:
            return await self.get_reagent_by_id(reagent_id)

        # JSONB 字段由 SQLAlchemy 类型负责序列化
        update_stmt = update(table).where(table.c.id == uuid.UUID(reagent_id)).values(**values).returning(*table.c)

        result = await self.session.execute(update_stmt)
        await self.session.commit()

        row = result.mappings().first()
        if not row:
            return None

        return dict(row)

    async def delete_reagent(self, reagent_id: str) -> bool:
        """软删除试剂记录（模型继承 BaseModel，默认不物理删除）。"""
        delete_sql = text("""
            UPDATE qms.qms_reagent_quality
            SET is_deleted = true, updated_at = now()
            WHERE id = :id AND is_deleted = false
        """)
        result = await self.session.execute(delete_sql, {"id": reagent_id})
        await self.session.commit()

        return result.rowcount > 0  # type: ignore[attr-defined,no-any-return]

    async def recognize_label(
        self,
        image_urls: list[str],
        operator: str = "system",
    ) -> dict[str, Any]:
        """AI识别试剂标签图片"""
        from app.core.llm import LLMFeatureConfigError, llm_client
        from app.modules.quality.ai import prepare_vision_image_urls
        from app.shared.module_settings import resolve_feature_llm

        choice = await resolve_feature_llm(
            "quality",
            "REAGENT_LABEL_OCR_AI_CONFIG",
            feature_label="试剂标签识别",
            expected_type="vision",
            db=self.session,
        )

        ai_response = None
        try:
            image_data_urls = prepare_vision_image_urls(image_urls)
            ai_response = await llm_client.chat_vision(
                text_prompt=self.SYSTEM_PROMPT_REAGENT_LABEL,
                image_urls=image_data_urls,
                config_id=choice.config_id,
                model_name=choice.model_name,
                feature_name=choice.feature_name,
            )

            # 解析AI响应
            # MiniMax-M3 可能返回包含 思考过程，需要提取JSON部分

            def safe_print(msg) -> Any:  # type: ignore[no-untyped-def]
                """安全打印，避免GBK编码问题"""
                try:
                    print(msg)
                except Exception:
                    logger.exception("Failed to print debug message in safe_print for reagent label recognition")
                    print(repr(msg[:100]) if len(msg) > 100 else repr(msg))

            safe_print(f"[DEBUG] AI响应长度: {len(ai_response)}")
            safe_print(f"[DEBUG] AI响应前100字符: {repr(ai_response[:100])}")
            try:
                # 尝试直接解析JSON
                result = json.loads(ai_response)
                safe_print(f"[DEBUG] 直接解析成功: {result}")
            except json.JSONDecodeError:
                # 如果直接解析失败，清理思考过程标签后提取JSON
                safe_print("[DEBUG] 直接解析失败，尝试清理思考标签...")
                # 清理思考过程标签（包括嵌套情况）
                clean_response = ai_response
                # 循环清理所有 思考标签
                while "<think>" in clean_response and "" in clean_response:
                    clean_response = re.sub(r"<think>[\s\S]*?", "", clean_response)
                clean_response = clean_response.strip()
                safe_print(f"[DEBUG] 清理后前100字符: {repr(clean_response[:100])}")

                # 查找JSON代码块（可能用```json包裹）
                json_match = re.search(r"```json\s*(\{[\s\S]*?\})\s*```", clean_response, re.DOTALL)
                if json_match:
                    json_str = json_match.group(1)
                else:
                    # 尝试直接在清理后的文本中找JSON对象
                    json_match = re.search(r"\{[\s\S]*\}", clean_response, re.DOTALL)
                    if json_match:
                        json_str = json_match.group(0)
                    else:
                        json_str = clean_response

                safe_print(f"[DEBUG] 提取的JSON前100字符: {repr(json_str[:100])}")
                try:
                    result = json.loads(json_str)
                    safe_print("[DEBUG] JSON提取解析成功")
                except json.JSONDecodeError as e2:
                    safe_print(f"[DEBUG] JSON提取解析失败: {e2}")
                    result = {
                        "reagent_name": None,
                        "lot_no": None,
                        "manufacturer": None,
                        "production_date": None,
                        "expiration_date": None,
                        "category": None,
                        "specification": None,
                        "confidence": 0.0,
                    }

            # 保存AI日志（解析成功后再保存，避免编码问题中断流程）
            try:
                ai_log_service = AiLogService(self.session)
                await ai_log_service.save_ai_log(
                    operate_type="试剂标签识别",
                    operator=operator,
                    system_prompt=self.SYSTEM_PROMPT_REAGENT_LABEL,
                    user_input=f"图片URLs: {image_urls}",
                    ai_response=ai_response[:1000] if ai_response else None,  # 截断避免过长
                )
            except Exception:
                safe_print("[DEBUG] 保存AI日志失败（不影响结果）")

            return result  # type: ignore[no-any-return]

        except LLMFeatureConfigError:
            raise
        except Exception as e:
            # 保存错误日志
            safe_print(f"[DEBUG] AI识别异常: {str(e)[:100]}")
            try:
                ai_log_service = AiLogService(self.session)
                await ai_log_service.save_ai_log(
                    operate_type="试剂标签识别",
                    operator=operator,
                    system_prompt=self.SYSTEM_PROMPT_REAGENT_LABEL,
                    user_input=f"图片URLs: {image_urls}",
                    error_message=str(e),
                )
            except Exception:
                logger.exception("Failed to save AI error log for reagent label recognition")
                pass
            raise
