"""Service for the 2026 入职台账 (ticket #199).

The ledger is manual: every field is entered by hand, nothing is resolved
from Feishu, and deletes are soft so mistakes stay auditable. The shared
ledger shell supplies list/get/create/update/delete; this class only wires the
onboarding table and its display name.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from app.core.secrets import decrypt_secret, encrypt_secret
from app.modules.hr.ledger_service import LedgerRecordService
from app.modules.hr.models import OnboardingRecord
from app.modules.hr.offboarding_domain import mask_id_card
from app.modules.hr.onboarding_repository import OnboardingRecordRepository


def mask_id_card_enc(enc_value: str | None) -> str | None:
    if not enc_value:
        return None
    try:
        plain = decrypt_secret(enc_value)
    except RuntimeError:
        return "****"
    return mask_id_card(plain)


def serialize_onboarding_record(record: OnboardingRecord) -> dict[str, Any]:
    return {
        "id": record.id,
        "serial_no": record.serial_no,
        "department_level1": record.department_level1,
        "department_level2": record.department_level2,
        "name": record.name,
        "position": record.position,
        "position_level": record.position_level,
        "personnel_identity": record.personnel_identity,
        "hire_date": record.hire_date,
        "join_category": record.join_category,
        "education": record.education,
        "gender": record.gender,
        "age": record.age,
        "mobile": record.mobile,
        "group_classification": record.group_classification,
        "has_id_card": bool(record.id_card_no_enc),
        "id_card_masked": mask_id_card_enc(record.id_card_no_enc),
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }


class OnboardingRecordService(LedgerRecordService[OnboardingRecord]):
    repository = OnboardingRecordRepository
    not_found_label = "入职记录"

    async def create_record(self, payload: Any) -> OnboardingRecord:
        data = payload.model_dump()
        raw_id_card = data.pop("id_card_no", None)
        if raw_id_card and str(raw_id_card).strip():
            data["id_card_no_enc"] = encrypt_secret(str(raw_id_card).strip())
        record = self.repo.model(**data)
        return await self.repo.create(record)

    async def update_record(self, record_id: UUID, payload: Any) -> OnboardingRecord:
        record = await self.get_record(record_id)
        changes = {field: value for field, value in payload.model_dump(exclude_unset=True).items() if value is not None}
        raw_id_card = changes.pop("id_card_no", None)
        if raw_id_card is not None:
            cleaned = str(raw_id_card).strip()
            record.id_card_no_enc = encrypt_secret(cleaned) if cleaned else None
        self._validate_update(record, changes)
        for field, value in changes.items():
            setattr(record, field, value)
        self._after_update(record)
        return await self.repo.update(record)
