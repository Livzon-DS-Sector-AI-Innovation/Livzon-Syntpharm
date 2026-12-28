"""drop is_active and make model_name nullable on core.llm_configs

废除「同一类型只有一个激活配置」的互斥语义：
1. 对存量 available_models 为 NULL 的记录回填 [model_name]（空模型名则 []）；
2. model_name 置为可空（仅兼容延后处置的 agent 存量个人 Key，系统配置以 available_models 为准）；
3. 删除 is_active 列。

Revision ID: 0282_core_llm_drop_is_active
Revises: 0281_add_operator_id_to_rd_research_findings
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0282_core_llm_drop_is_active"
down_revision: str | None = "0281_add_operator_id_to_rd_research_findings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE core.llm_configs
            SET available_models = CASE
                WHEN model_name IS NOT NULL AND btrim(model_name) <> ''
                    THEN json_build_array(btrim(model_name))
                ELSE '[]'::json
            END
            WHERE available_models IS NULL
            """
        )
    )
    op.alter_column(
        "llm_configs",
        "model_name",
        existing_type=sa.String(length=128),
        nullable=True,
        server_default="",
        comment="Legacy default model name (personal key compatibility)",
        schema="core",
    )
    op.alter_column(
        "llm_configs",
        "available_models",
        existing_type=sa.JSON(),
        nullable=True,
        comment="该配置可选的模型清单",
        schema="core",
    )
    op.execute(sa.text("COMMENT ON TABLE core.llm_configs IS 'LLM configuration catalog table'"))
    op.drop_column("llm_configs", "is_active", schema="core")


def downgrade() -> None:
    op.execute(sa.text("COMMENT ON TABLE core.llm_configs IS NULL"))
    op.alter_column(
        "llm_configs",
        "available_models",
        existing_type=sa.JSON(),
        nullable=True,
        comment="该配置可选的模型清单；空=只有 model_name（兼容一配置一模型）",
        schema="core",
    )
    op.add_column(
        "llm_configs",
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
            comment="Is active config",
        ),
        schema="core",
    )
    op.execute(
        sa.text(
            """
            UPDATE core.llm_configs
            SET model_name = ''
            WHERE model_name IS NULL
            """
        )
    )
    op.alter_column(
        "llm_configs",
        "model_name",
        existing_type=sa.String(length=128),
        nullable=False,
        server_default=None,
        comment="Model name",
        schema="core",
    )
