"""cleanup orphan cpv standard bindings

Revision ID: 0255_quality_cleanup_cpv_standard_binding
Revises: 0254_quality_qc_batch_standard
Create Date: 2026-12-09

修补历史遗漏：删除 CPV 品种时没有联动软删 cpv_product_standards，
导致指向「已删品种」的绑定行仍然有效。

影响：
- 质检台账删除标准时按 qc_standard_id 查绑定，会同时查到「有效品种」和
  「已删品种残留」，`scalar_one_or_none()` 遇到 2 行抛 MultipleResultsFound，
  前端表现成「服务暂时内部错误」。
- 本迁移把这些孤儿绑定行标记为已删除，属于补一个漏掉的软删动作，
  不物理删除任何记录，也不影响任何有效绑定。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0264_quality_cleanup_cpv_standard_binding"
down_revision: str | None = "0263_quality_qc_batch_standard"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    bind = op.get_bind()

    scanned = bind.execute(
        sa.text(
            f"""
            SELECT count(*)
              FROM {_SCHEMA}.cpv_product_standards AS cps
              JOIN {_SCHEMA}.cpv_products AS p ON p.id = cps.cpv_product_id
             WHERE p.is_deleted = true
               AND cps.is_deleted = false
            """
        )
    ).scalar_one()
    print(f"[0264] 待清理的孤儿标准绑定行: {scanned}")

    if not scanned:
        return

    bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.cpv_product_standards AS cps
               SET is_deleted = true,
                   updated_at = now()
              FROM {_SCHEMA}.cpv_products AS p
             WHERE p.id = cps.cpv_product_id
               AND p.is_deleted = true
               AND cps.is_deleted = false
            """
        )
    )
    print(f"[0264] 已清理 {scanned} 条孤儿绑定行")


def downgrade() -> None:
    # 数据清理类迁移：不恢复（恢复会重新引入 500 问题），仅保留空实现保持可回滚
    print("[0264] 数据清理迁移，回退不恢复已清理的孤儿绑定行")
