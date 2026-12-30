"""seed research reaction safety assessment AI model choice setting

Replaces legacy free-text `SA_LLM_CONFIG_ID` with explicit `llm_choice`
`SA_AI_CONFIG` (config_id + model_name), aligned with ADR 0011.

Revision ID: 0311_research_sa_ai_config
Revises: 0310_sa_comment_align_report_export_fk
Create Date: 2026-12-28
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0311_research_sa_ai_config"
down_revision: str | None = "0310_sa_comment_align_report_export_fk"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_KEY = "SA_AI_CONFIG"
_LEGACY_KEY = "SA_LLM_CONFIG_ID"


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            INSERT INTO research.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
            )
            VALUES (
                gen_random_uuid(), :key, '', 'llm_choice', :desc, :label, 'AI 模型选择', false, 'text', false
            )
            ON CONFLICT (key) DO NOTHING
            """
        ).bindparams(
            key=_KEY,
            label="反应安全评估模型",
            desc=(
                "反应安全评估（物质命名翻译、工艺描述提取、SDS 解析、放热报告解析、报告正文起草与 HAZOP 分析）"
                "所选文本模型配置"
            ),
        )
    )
    # 旧的自由文本配置键已被显式模型选择（config_id + model_name）取代
    op.execute(sa.text("DELETE FROM research.module_settings WHERE key = :key").bindparams(key=_LEGACY_KEY))


def downgrade() -> None:
    op.execute(sa.text("DELETE FROM research.module_settings WHERE key = :key").bindparams(key=_KEY))
    op.execute(
        sa.text(
            """
            INSERT INTO research.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
            )
            VALUES (
                gen_random_uuid(), :key, '', 'string', :desc, '模型配置', '反应安全评估', false, NULL, false
            )
            ON CONFLICT (key) DO NOTHING
            """
        ).bindparams(
            key=_LEGACY_KEY,
            desc="反应安全评估使用的 LLM 配置（配置名称或 id；留空=全局默认活跃配置）",
        )
    )
