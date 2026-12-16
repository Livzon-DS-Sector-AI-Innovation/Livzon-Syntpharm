"""把分子式/代号形态的物料名补成中文名。

为什么需要：物料名有两个来源——方程式解析（结构文件里就是 `K2CO3`、`C5H11N` 这种
分子式或内部代号）和工艺描述（文本里是「碳酸钾」「哌啶」）。PubChem 只回英文 IUPAC，
于是报告表1 会出现 `K2CO3` 这种不规范写法。

中文名有两个来源，都不联网：
1. 平台已有的法规清单条目（`sa_regulatory_hits.material_name` 就是中文名，按 CAS 查）；
2. 内置常用物质字典（无机盐、酸碱、常用溶剂，约 150 条）。

代号（如 `MN-IN1 DM003 A`）不翻译：它没有 CAS，也确实没有中文名。
"""

from __future__ import annotations

import logging
import re
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.research.safety_assessment.models import SaMaterial, SaRegulatoryHit

logger = logging.getLogger(__name__)

#: 内置常用物质中文名：CAS → 中文名。
#: 只收「常见且名字唯一」的条目；有歧义的（如"乙醇溶液"）不收，避免写错。
COMMON_NAMES: dict[str, str] = {
    # ---- 无机盐 / 碱 / 酸
    "584-08-7": "碳酸钾",
    "497-19-8": "碳酸钠",
    "144-55-8": "碳酸氢钠",
    "298-14-6": "碳酸氢钾",
    "7447-40-7": "氯化钾",
    "7647-14-5": "氯化钠",
    "12125-02-9": "氯化铵",
    "1310-73-2": "氢氧化钠",
    "1310-58-3": "氢氧化钾",
    "7647-01-0": "盐酸",
    "7664-93-9": "硫酸",
    "7697-37-2": "硝酸",
    "7664-38-2": "磷酸",
    "64-19-7": "乙酸",
    "7664-41-7": "氨",
    "1336-21-6": "氨水",
    "7757-82-6": "硫酸钠",
    "7487-88-9": "硫酸镁",
    "7778-80-5": "硫酸钾",
    "7757-83-7": "亚硫酸钠",
    "7632-00-0": "亚硝酸钠",
    "7772-98-7": "硫代硫酸钠",
    "7722-64-7": "高锰酸钾",
    "13472-45-2": "钨酸钠",
    "12179-04-3": "四硼酸钠",
    "7732-18-5": "水",
    # ---- 氧化剂 / 还原剂
    "7722-84-1": "过氧化氢",
    "7553-56-2": "碘",
    "7681-11-0": "碘化钾",
    "7789-00-6": "铬酸钾",
    "1313-82-2": "硫化钠",
    "7439-89-6": "铁",
    "7440-66-6": "锌",
    "7440-50-8": "铜",
    "7440-44-0": "活性炭",
    # ---- 常用有机溶剂
    "67-56-1": "甲醇",
    "64-17-5": "乙醇",
    "67-63-0": "异丙醇",
    "67-64-1": "丙酮",
    "78-93-3": "丁酮",
    "141-78-6": "乙酸乙酯",
    "123-86-4": "乙酸丁酯",
    "75-09-2": "二氯甲烷",
    "67-66-3": "三氯甲烷",
    "107-06-2": "1,2-二氯乙烷",
    "108-88-3": "甲苯",
    "100-41-4": "乙苯",
    "1330-20-7": "二甲苯",
    "71-43-2": "苯",
    "110-54-3": "正己烷",
    "8032-32-4": "石油醚",
    "109-99-9": "四氢呋喃",
    "75-05-8": "乙腈",
    "68-12-2": "N,N-二甲基甲酰胺",
    "67-68-5": "二甲基亚砜",
    "108-24-7": "乙酸酐",
    "109-89-7": "二乙胺",
    "121-44-8": "三乙胺",
    "110-86-1": "吡啶",
    "288-32-4": "咪唑",
    "110-89-4": "哌啶",
    "100-46-9": "苄胺",
    "62-53-3": "苯胺",
    "872-50-4": "N-甲基吡咯烷酮",
    "96-49-1": "碳酸乙烯酯",
    "616-38-6": "碳酸二甲酯",
    "108-95-2": "苯酚",
    "100-51-6": "苯甲醇",
    "56-81-5": "甘油",
    "107-21-1": "乙二醇",
    "111-46-6": "二甘醇",
    "50-00-0": "甲醛",
    "75-07-0": "乙醛",
    "75-21-8": "环氧乙烷",
    "75-34-3": "1,1-二氯乙烷",
    "107-02-8": "丙烯醛",
    "79-10-7": "丙烯酸",
    "79-06-1": "丙烯酰胺",
    "57-13-6": "尿素",
    "57-50-1": "蔗糖",
    "50-99-7": "葡萄糖",
    "69-72-7": "水杨酸",
    "121-57-3": "对氨基苯磺酸",
    "5470-11-1": "盐酸羟胺",
    "7803-49-8": "羟胺",
    "506-87-6": "碳酸铵",
    "3012-65-5": "柠檬酸氢二铵",
    "77-92-9": "柠檬酸",
    "87-69-4": "酒石酸",
    "110-15-6": "丁二酸",
    "124-04-9": "己二酸",
    "65-85-0": "苯甲酸",
    "100-21-0": "对苯二甲酸",
    "88-99-3": "邻苯二甲酸",
    "85-44-9": "邻苯二甲酸酐",
    "108-31-6": "马来酸酐",
    "110-16-7": "马来酸",
    "506-30-9": "花生酸",
    "57-10-3": "棕榈酸",
    "112-80-1": "油酸",
    "143-07-7": "月桂酸",
    "544-63-8": "肉豆蔻酸",
    "57-11-4": "硬脂酸",
}

#: 分子式的严格形态：元素+数字+括号/结晶水点，不含空格与短横线。
#: 内部代号（「MN-IN1 DM003 A」）有空格和短横线，会被这一步挡掉。
_FORMULA_STRICT = re.compile(r"^[A-Z][A-Za-z0-9()\[\]·\.]*$")
_CHINESE = re.compile(r"[\u4e00-\u9fa5]")


def has_chinese(text: str | None) -> bool:
    return bool(text and _CHINESE.search(text))


def looks_like_formula(name: str | None) -> bool:
    """`K2CO3`、`C5H11N` 这类纯元素式。

    代号（`MN-IN1 DM003 A`、`MN DM001`）含空格或短横线，一律判为非分子式——
    它们的名字是内部编号，翻译不出来也不该翻。
    """
    text = (name or "").strip()
    if not text or has_chinese(text):
        return False
    if " " in text or "-" in text or "," in text:
        return False
    if not _FORMULA_STRICT.match(text):
        return False
    return bool(re.search(r"[A-Z][a-z]?\d", text)) or text in {
        "KCl",
        "NaCl",
        "NaOH",
        "KOH",
        "HCl",
    }

async def lookup_zh_name(db: AsyncSession, cas_number: str | None) -> str | None:
    """按 CAS 找中文名：先查平台法规清单，再查内置字典。"""
    cas = (cas_number or "").strip()
    if not cas:
        return None

    # 内置字典优先：法规条目名常带浓度条件（「过氧化氢溶液（含量>8%）」），
    # 当物料名太长太拗口；字典给的是干净的名字。
    if cas in COMMON_NAMES:
        return COMMON_NAMES[cas]

    stmt = (
        select(SaRegulatoryHit.material_name)
        .where(SaRegulatoryHit.cas_number == cas, SaRegulatoryHit.is_deleted.is_(False))
        .limit(5)
    )
    for name in (await db.execute(stmt)).scalars():
        if has_chinese(name):
            # 兜底时也去掉括号里的含量/规格限定
            cleaned = re.sub(r"[（(][^）)]*(含量|浓度|规格)[^）)]*[）)]", "", str(name)).strip()
            if cleaned and has_chinese(cleaned):
                return cleaned

    return None


async def backfill_names(
    db: AsyncSession, reaction_id: uuid.UUID, user_id: Any = None
) -> dict[str, Any]:
    """把该反应里「分子式形态」的物料名换成中文名；只填空缺，不改已有中文。"""
    materials = list(
        (
            await db.execute(
                select(SaMaterial).where(
                    SaMaterial.reaction_id == reaction_id, SaMaterial.is_deleted.is_(False)
                )
            )
        ).scalars()
    )

    renamed: list[dict[str, str]] = []
    for material in materials:
        current = (material.name or "").strip()
        if has_chinese(current) or not current:
            continue
        zh = await lookup_zh_name(db, material.cas_number)
        if not zh or zh == current:
            continue
        # 原分子式保留到 molecular_formula，报告里仍能看到，不会丢信息
        if not (material.molecular_formula or "").strip() and looks_like_formula(current):
            material.molecular_formula = current
        material.name = zh[:200]
        material.updated_by = user_id
        renamed.append({"from": current, "to": zh})

    if renamed:
        await db.flush()
        logger.info(
            "material names translated",
            extra={"biz_module": "research", "reaction_id": str(reaction_id), "count": len(renamed)},
        )
    return {"renamed": len(renamed), "details": renamed}
