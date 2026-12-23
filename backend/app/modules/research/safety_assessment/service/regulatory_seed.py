"""内置法规清单补种：剧毒化学品目录。

原系统的剧毒清单不是单独文件，而是从《危险化学品目录（2015 版）》里筛 `note == '剧毒'`
的 148 条得来（`report_parser.parse_highly_toxic_json` 的注释写明了这个来源）。
平台当初只 seed 了四份清单、漏了这份，导致报告的「剧毒辨识」段只能留空——
代码里也留了注释：不能凭空写「不涉及」。

这里把 148 条作为内置数据随代码走（data/highly_toxic_chemicals.json），
启动后调一次 `seed_highly_toxic` 即补齐；重复执行不会产生重复条目。
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.safety_assessment.models import SaRegulatoryHit, SaRegulatoryList
from app.modules.research.safety_assessment.service import regulatory

logger = logging.getLogger(__name__)

#: 剧毒清单的固定编码：报告与命中查询都靠它识别，不要改
HIGHLY_TOXIC_CODE = "highly_toxic"
HIGHLY_TOXIC_NAME = "剧毒化学品目录（2015 版）"

_DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "highly_toxic_chemicals.json"


def load_highly_toxic_entries() -> dict[str, Any]:
    payload = json.loads(_DATA_FILE.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise AppException(status_code=500, message="剧毒化学品清单数据格式不正确")
    return payload


async def seed_highly_toxic(db: AsyncSession, user_id: Any = None) -> dict[str, Any]:
    """补种剧毒清单；已存在则只补缺失条目。"""
    payload = load_highly_toxic_entries()
    entries = payload.get("entries") or []

    stmt = select(SaRegulatoryList).where(
        SaRegulatoryList.code == HIGHLY_TOXIC_CODE, SaRegulatoryList.is_deleted.is_(False)
    )
    target = (await db.execute(stmt)).scalar_one_or_none()

    if target is None:
        target = SaRegulatoryList(
            code=HIGHLY_TOXIC_CODE,
            name=HIGHLY_TOXIC_NAME,
            authority=payload.get("authority"),
            version=payload.get("version"),
            description=payload.get("note"),
            is_active=True,
            sort_order=5,
            source="seed",
            created_by=user_id,
            updated_by=user_id,
        )
        db.add(target)
        await db.flush()

    existing = {
        (hit.cas_number or "").strip()
        for hit in (
            await db.execute(
                select(SaRegulatoryHit).where(
                    SaRegulatoryHit.list_id == target.id, SaRegulatoryHit.is_deleted.is_(False)
                )
            )
        ).scalars()
    }

    inserted = 0
    for entry in entries:
        cas = regulatory.normalize_cas(str(entry.get("cas_number") or ""))
        if cas is None or cas in existing:
            continue
        db.add(
            SaRegulatoryHit(
                list_id=target.id,
                cas_number=cas,
                material_name=str(entry.get("name") or "")[:200],
                matched_item=str(entry.get("name") or "")[:500],
                category="剧毒",
                source="seed",
                created_by=user_id,
                updated_by=user_id,
            )
        )
        existing.add(cas)
        inserted += 1

    await db.flush()
    logger.info(
        "highly toxic list seeded",
        extra={"biz_module": "research", "list_id": str(target.id), "inserted": inserted},
    )
    return {"list_id": str(target.id), "total": len(existing), "inserted": inserted}
