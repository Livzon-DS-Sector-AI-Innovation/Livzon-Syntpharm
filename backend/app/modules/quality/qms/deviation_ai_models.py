"""偏差台账 AI 分析历史模型。

每次「保存 AI 分析」都独立落一条记录，永久保留；主表 ``deviation_ledger.ai_analysis``
仅作为「最新快照」供详情与一键填写使用，历史对比与按版本切换读本表。
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel

from .deviation_ledger_constants import AI_ANALYSIS_TYPES

_TYPE_IN = ", ".join(f"'{value}'" for value in AI_ANALYSIS_TYPES)


class DeviationAiAnalysisRecord(BaseModel):
    """一次 AI 分析的留痕记录（不覆盖、不清空，永久保留）。"""

    __tablename__ = "deviation_ai_analysis_record"
    __table_args__ = (
        CheckConstraint(f"analysis_type IN ({_TYPE_IN})", name="ck_deviation_ai_analysis_type"),
        Index("ix_deviation_ai_analysis_ledger_time", "ledger_id", "created_at"),
        Index("ix_deviation_ai_analysis_ledger_version", "ledger_id", "document_version", "is_deleted"),
        {"schema": "quality"},
    )

    ledger_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("quality.deviation_ledger.id"),
        nullable=False,
        comment="所属偏差台账",
    )
    analysis_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="logic",
        server_default=text("'logic'"),
        comment="分析类型 logic / regulation / proofread",
    )
    result: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
        comment="分析结果 {description, reason, risk_assessment, capa_suggestion, issues[]}",
    )
    model: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="生成模型标识")
    prompt_version: Mapped[str | None] = mapped_column(String(16), nullable=True, comment="prompt 版本")
    document_file_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), nullable=True, comment="分析所针对的报告附件 file_id"
    )
    document_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="报告文件名快照")
    document_version: Mapped[int | None] = mapped_column(
        Integer, nullable=True, comment="文档版本序号（按报告上传顺序，1 起）"
    )
    document_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="报告内容哈希（换版识别）")
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="操作人"
    )
    actor_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="操作人姓名快照")


__all__ = ["DeviationAiAnalysisRecord"]
