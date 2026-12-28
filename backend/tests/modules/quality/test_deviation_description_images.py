"""偏差描述图片：上传类别、图片/大小/数量限制、基础信息可编辑环节校验与删除权限（无数据库/对象存储）。"""

from __future__ import annotations

import io
import uuid
from typing import Any

import pytest
from fastapi import UploadFile
from starlette.datastructures import Headers

from app.core import storage as core_storage
from app.core.exceptions import BadRequestException, ForbiddenException
from app.modules.quality.qms import deviation_ledger_service as service_module
from app.modules.quality.qms.deviation_ledger_constants import LedgerStatus
from app.modules.quality.qms.deviation_ledger_service import _has_investigation_material
from tests.modules.quality.test_deviation_cross_dept_records import _row_ledger, _service


def _upload(filename: str = "现场照片.png", content_type: str = "image/png", data: bytes = b"img-bytes") -> UploadFile:
    return UploadFile(
        file=io.BytesIO(data),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


def _image_attachment(file_id: uuid.UUID | None = None) -> dict[str, Any]:
    return {
        "file_id": str(file_id or uuid.uuid4()),
        "file_name": "现场照片.png",
        "object_key": "deviation-ledger/x/y-现场照片.png",
        "size": 100,
        "content_type": "image/png",
        "kind": "description_image",
    }


def _patch_storage(monkeypatch: pytest.MonkeyPatch) -> list[tuple[Any, ...]]:
    uploaded: list[tuple[Any, ...]] = []

    def fake_upload(module: str, key: str, data: bytes, length: int, content_type: str) -> None:
        uploaded.append((module, key, data, length, content_type))

    monkeypatch.setattr(core_storage, "is_enabled", lambda: True)
    monkeypatch.setattr(core_storage, "upload_object", fake_upload)
    return uploaded


async def test_upload_description_image_at_pending_ai_analysis(monkeypatch: pytest.MonkeyPatch) -> None:
    """待 AI 分析（基础信息可编辑）可上传偏差描述图片，类别与元数据正确落库。"""
    uploaded = _patch_storage(monkeypatch)
    row = _row_ledger(status=LedgerStatus.PENDING_AI_ANALYSIS.value)
    service, db = _service(row)

    await service.add_attachment(
        row.id,
        _upload(),
        actor_id=row.reporter_id,
        actor_name="上报人",
        kind="description_image",
    )

    assert len(row.attachments) == 1
    entry = row.attachments[0]
    assert entry["kind"] == "description_image"
    assert entry["content_type"] == "image/png"
    assert entry["file_name"] == "现场照片.png"
    assert entry["object_key"].startswith(f"deviation-ledger/{row.id}/")
    assert uploaded and uploaded[0][0] == "quality"
    assert db.commits == 1


async def test_description_image_rejects_non_image_type(monkeypatch: pytest.MonkeyPatch) -> None:
    """偏差描述图片只接受图片，PDF 等文档类型拦截。"""
    _patch_storage(monkeypatch)
    row = _row_ledger(status=LedgerStatus.PENDING_AI_ANALYSIS.value)
    service, _db = _service(row)

    with pytest.raises(BadRequestException, match="仅支持"):
        await service.add_attachment(
            row.id,
            _upload(filename="报告.pdf", content_type="application/pdf", data=b"%PDF"),
            actor_id=row.reporter_id,
            actor_name="上报人",
            kind="description_image",
        )

    assert not row.attachments


async def test_description_image_rejects_oversize(monkeypatch: pytest.MonkeyPatch) -> None:
    """单张偏差描述图片超过 10MB 拦截。"""
    _patch_storage(monkeypatch)
    monkeypatch.setattr(service_module, "_DESCRIPTION_IMAGE_MAX_BYTES", 4)
    row = _row_ledger(status=LedgerStatus.PENDING_AI_ANALYSIS.value)
    service, _db = _service(row)

    with pytest.raises(BadRequestException, match="不能超过 10MB"):
        await service.add_attachment(
            row.id,
            _upload(data=b"12345"),
            actor_id=row.reporter_id,
            actor_name="上报人",
            kind="description_image",
        )


async def test_description_image_rejects_over_count(monkeypatch: pytest.MonkeyPatch) -> None:
    """最多 9 张，超出拦截。"""
    _patch_storage(monkeypatch)
    row = _row_ledger(
        status=LedgerStatus.PENDING_AI_ANALYSIS.value,
        attachments=[_image_attachment() for _ in range(9)],
    )
    service, _db = _service(row)

    with pytest.raises(BadRequestException, match="最多上传 9 张"):
        await service.add_attachment(
            row.id,
            _upload(),
            actor_id=row.reporter_id,
            actor_name="上报人",
            kind="description_image",
        )


async def test_description_image_rejected_at_review_stage(monkeypatch: pytest.MonkeyPatch) -> None:
    """审核阶段不允许再改偏差描述图片。"""
    _patch_storage(monkeypatch)
    row = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value)
    service, _db = _service(row)

    with pytest.raises(BadRequestException, match="当前状态不允许修改偏差描述图片"):
        await service.add_attachment(
            row.id,
            _upload(),
            actor_id=row.reporter_id,
            actor_name="上报人",
            kind="description_image",
        )


async def test_description_image_rejected_for_non_investigator_when_returned(monkeypatch: pytest.MonkeyPatch) -> None:
    """被退回时仅上报人/调查人可改描述图片。"""
    _patch_storage(monkeypatch)
    row = _row_ledger(
        status=LedgerStatus.PENDING_INVESTIGATION.value,
        returned_step="investigation",
        returned_by=uuid.uuid4(),
    )
    service, _db = _service(row)

    with pytest.raises(ForbiddenException, match="只有上报人或调查人"):
        await service.add_attachment(
            row.id,
            _upload(),
            actor_id=uuid.uuid4(),
            actor_name="路人",
            kind="description_image",
        )


async def test_remove_description_image_uses_basic_edit_window(monkeypatch: pytest.MonkeyPatch) -> None:
    """删除偏差描述图片按基础信息可编辑判定：待 AI 分析可删，审核阶段不可删。"""
    attachment = _image_attachment()
    row = _row_ledger(status=LedgerStatus.PENDING_AI_ANALYSIS.value, attachments=[attachment])
    service, _db = _service(row)

    await service.remove_attachment(
        row.id,
        uuid.UUID(attachment["file_id"]),
        actor_id=row.reporter_id,
    )
    assert row.attachments[0]["is_deleted"] is True

    review_row = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value, attachments=[_image_attachment()])
    review_service, _db = _service(review_row)
    with pytest.raises(BadRequestException, match="当前状态不允许修改偏差描述图片"):
        await review_service.remove_attachment(
            review_row.id,
            uuid.UUID(review_row.attachments[0]["file_id"]),
            actor_id=review_row.reporter_id,
        )


def test_description_image_does_not_count_as_investigation_material() -> None:
    """偏差描述图片不能顶替调查报告/佐证材料让「二选一」校验通过。"""
    with_image = _row_ledger(
        status=LedgerStatus.PENDING_INVESTIGATION.value,
        attachments=[_image_attachment()],
    )
    assert _has_investigation_material(with_image) is False

    with_report = _row_ledger(
        status=LedgerStatus.PENDING_INVESTIGATION.value,
        attachments=[{**_image_attachment(), "kind": "report", "file_name": "调查报告.pdf"}],
    )
    assert _has_investigation_material(with_report) is True
