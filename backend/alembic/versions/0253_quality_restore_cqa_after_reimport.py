"""quality restore cqa flags after overwrite import

Revision ID: 0253_quality_restore_cqa_after_reimport
Revises: 0252_quality_qc_endotoxin_not_cqa
Create Date: 2026-12-04

覆盖导入会重建 QC 品种与检验项目，导致 CQA 标记全部丢失（is_cqa 全为 false）。
本迁移做两件事：

1. 按 0235 的关键词规则，给「存在检验项目但没有任何 CQA 标记」的品种回填标记；
   规则与顺序与 0235 完全一致（性状/溶液颜色/酸碱度/有关物质/水分/聚合物/可见异物/残留溶剂/无菌/含量）。
2. 恢复被删除的 CPV 品种并重绑到当前 QC 品种（该品种带 967 批 CPP 数据）；
   UUID 不存在时影响 0 行，不报错。

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0253_quality_restore_cqa_after_reimport"
down_revision: str = "0252_quality_qc_endotoxin_not_cqa"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"

_CQA_CASE = """
    CASE
        WHEN item_name LIKE '%残留%' OR item_name LIKE '%溶剂%' OR item_name LIKE '%甲醇%'
             OR item_name LIKE '%乙醇%' OR item_name LIKE '%乙腈%' OR item_name LIKE '%丙酮%'
             OR item_name LIKE '%二氯甲烷%' OR item_name LIKE '%乙酸乙酯%' THEN '残留溶剂'
        WHEN item_name LIKE '%有关物质%' OR item_name LIKE '%杂质%' OR item_name LIKE '%总杂%'
             OR item_name LIKE '%单杂%' THEN '有关物质'
        WHEN item_name LIKE '%水分%' OR item_name LIKE '%干燥失重%' THEN '水分'
        WHEN item_name LIKE '%pH%' OR item_name LIKE '%酸碱%' THEN '酸碱度'
        WHEN item_name LIKE '%溶液颜色%' OR item_name LIKE '%色号%' THEN '溶液颜色'
        WHEN item_name LIKE '%可见异物%' OR item_name LIKE '%不溶性微粒%' THEN '可见异物'
        WHEN item_name LIKE '%无菌%' OR item_name LIKE '%微生物%' THEN '无菌'
        WHEN item_name LIKE '%聚合物%' THEN '头孢曲松聚合物'
        WHEN item_name LIKE '%含量%' OR item_name LIKE '%含头孢曲松%'
             OR item_name LIKE '%按无水物计算%' THEN '含量'
        WHEN item_name LIKE '%性状%' THEN '性状'
        ELSE NULL
    END
"""

_CQA_ORDER_CASE = """
    CASE
        WHEN item_name LIKE '%残留%' OR item_name LIKE '%溶剂%' OR item_name LIKE '%甲醇%'
             OR item_name LIKE '%乙醇%' OR item_name LIKE '%乙腈%' OR item_name LIKE '%丙酮%'
             OR item_name LIKE '%二氯甲烷%' OR item_name LIKE '%乙酸乙酯%' THEN 8
        WHEN item_name LIKE '%有关物质%' OR item_name LIKE '%杂质%' OR item_name LIKE '%总杂%'
             OR item_name LIKE '%单杂%' THEN 4
        WHEN item_name LIKE '%水分%' OR item_name LIKE '%干燥失重%' THEN 5
        WHEN item_name LIKE '%pH%' OR item_name LIKE '%酸碱%' THEN 3
        WHEN item_name LIKE '%溶液颜色%' OR item_name LIKE '%色号%' THEN 2
        WHEN item_name LIKE '%可见异物%' OR item_name LIKE '%不溶性微粒%' THEN 7
        WHEN item_name LIKE '%无菌%' OR item_name LIKE '%微生物%' THEN 9
        WHEN item_name LIKE '%聚合物%' THEN 6
        WHEN item_name LIKE '%含量%' OR item_name LIKE '%含头孢曲松%'
             OR item_name LIKE '%按无水物计算%' THEN 10
        WHEN item_name LIKE '%性状%' THEN 1
        ELSE 99
    END
"""

# 带 967 批 CPP 数据的 CPV 品种（一次性数据修复）——按品种名定位，不写死 UUID
_CPV_PRODUCT_NAME = "头孢曲松钠原料药"
_QC_PRODUCT_NAME_LIKE = "头孢曲松钠%"


def _resolve_ids(bind: sa.engine.Connection) -> tuple[str, str] | None:
    """按品种名解析 (CPV 品种 id, 当前 QC 品种 id)；任一找不到返回 None。"""
    cpv_id = bind.execute(
        sa.text(f"SELECT id::text FROM {_SCHEMA}.cpv_products WHERE name = :name LIMIT 1"),
        {"name": _CPV_PRODUCT_NAME},
    ).scalar()
    if not cpv_id:
        return None
    qc_id = bind.execute(
        sa.text(
            f"SELECT id::text FROM {_SCHEMA}.qc_products "
            f"WHERE is_deleted = false AND name LIKE :name ORDER BY created_at DESC LIMIT 1"
        ),
        {"name": _QC_PRODUCT_NAME_LIKE},
    ).scalar()
    if not qc_id:
        return None
    return cpv_id, qc_id


def upgrade() -> None:
    bind = op.get_bind()
    resolved = _resolve_ids(bind)
    if resolved is None:
        print("[0253] 未找到目标 CPV/QC 品种，跳过（其它环境正常）")
        return
    cpv_product_id, qc_product_id = resolved

    # 1) 回填 CQA 标记：只在「该品种完全没有 CQA 标记」时执行，避免覆盖人工配置
    total = bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_items i
            SET is_cqa = true,
                cqa_name = {_CQA_CASE},
                cluster = {_CQA_CASE},
                cqa_order = {_CQA_ORDER_CASE}
            WHERE i.is_deleted = false
              AND i.is_cqa = false
              AND {_CQA_CASE} IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1 FROM {_SCHEMA}.qc_items j
                  WHERE j.product_id = i.product_id AND j.is_deleted = false AND j.is_cqa = true
              )
            """
        )
    ).rowcount
    print(f"[0253] 回填 CQA 标记行数: {total}")

    # 2) 恢复 CPV 品种并重绑 QC 品种
    restored = bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.cpv_products
            SET is_deleted = false,
                qc_product_id = :qc_product_id,
                updated_at = now()
            WHERE id = :cpv_product_id
            """
        ),
        {"cpv_product_id": cpv_product_id, "qc_product_id": qc_product_id},
    ).rowcount
    if restored == 0:
        print("[0253] 未找到待恢复的 CPV 品种，跳过（其它环境正常）")
    else:
        print(f"[0253] 恢复 CPV 品种行数: {restored}")


def downgrade() -> None:
    bind = op.get_bind()
    resolved = _resolve_ids(bind)
    if resolved is None:
        return
    cpv_product_id, qc_product_id = resolved
    bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_items
            SET is_cqa = false, cqa_name = NULL, cluster = NULL, cqa_order = 99
            WHERE is_deleted = false AND is_cqa = true
              AND product_id = :qc_product_id
            """
        ),
        {"qc_product_id": qc_product_id},
    )
    bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.cpv_products
            SET is_deleted = true, updated_at = now()
            WHERE id = :cpv_product_id
            """
        ),
        {"cpv_product_id": cpv_product_id},
    )
