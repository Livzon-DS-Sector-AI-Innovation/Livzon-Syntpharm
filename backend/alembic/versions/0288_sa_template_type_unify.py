"""反应安全评估报告母本类型并入交付物类型 safety_assessment

Revision ID: 0288_sa_template_type_unify
Revises: 0287_sa_thermal_waived
Create Date: 2026-12-18

需求 #255 决策 13：报告母本复用现有「工艺安全评估报告」交付物类型
（`schemas.DELIVERABLE_TYPES.route_dev -> safety_assessment`），不再保留
`report.py` 里独立的 `safety_assessment_report` 类型字符串。否则交付物模板页
看不到这条母本，形成双轨。

只改 `rd_deliverable_templates.deliverable_type` 一个字段，不动文件与其它列。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0288_sa_template_type_unify"
down_revision: str | None = "0287_sa_thermal_waived"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"
#: 母本记录的名字：回退时只还原这条，避免误伤用户自建的同类型交付物模板
_TEMPLATE_NAME = "反应安全评估报告模板"


def upgrade() -> None:
    op.execute(
        f"UPDATE {_SCHEMA}.rd_deliverable_templates "
        "SET deliverable_type = 'safety_assessment' "
        "WHERE deliverable_type = 'safety_assessment_report'"
    )


def downgrade() -> None:
    op.execute(
        f"UPDATE {_SCHEMA}.rd_deliverable_templates "
        "SET deliverable_type = 'safety_assessment_report' "
        f"WHERE deliverable_type = 'safety_assessment' AND name = '{_TEMPLATE_NAME}'"
    )
