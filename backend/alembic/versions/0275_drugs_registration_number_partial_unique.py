"""drugs registration number partial unique

Revision ID: 0275_drugs_registration_number_partial_unique
Revises: 0274_add_drug_registration_and_resume
Create Date: 2026-12-20

药品登记号唯一性改为「仅对未删除行」生效（部分唯一索引 WHERE is_deleted = false）。
此前是全表唯一，软删除的品种仍占用登记号，导致删除后无法用同一登记号重新添加。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0275_drugs_registration_number_partial_unique"
down_revision: str | None = "0274_add_drug_registration_and_resume"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(
        "uq_drugs_registration_number",
        "drugs",
        type_="unique",
        schema="registration",
    )
    op.create_index(
        "uq_drugs_registration_number",
        "drugs",
        ["registration_number"],
        unique=True,
        schema="registration",
        postgresql_where=sa.text("is_deleted = false"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_drugs_registration_number",
        table_name="drugs",
        schema="registration",
    )
    op.create_unique_constraint(
        "uq_drugs_registration_number",
        "drugs",
        ["registration_number"],
        schema="registration",
    )
