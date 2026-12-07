"""报告单识别结果的结构化清洗（纯函数，不调用 LLM/OCR）。"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.modules.warehouse.report_extraction import SupplierReportExtractionPayload, validate_upload


def test_payload_cleans_quantity_units_and_dates() -> None:
    payload = SupplierReportExtractionPayload.model_validate(
        {
            "material_name": "  阿莫西林  ",
            "quantity": "1,200.5 kg",
            "production_date": "2026/01/02",
            "expiry_date": "2026.12.31",
            "confidence": 92,
        }
    )

    assert payload.material_name == "阿莫西林"
    assert payload.quantity == Decimal("1200.5")
    assert payload.production_date == date(2026, 1, 2)
    assert payload.expiry_date == date(2026, 12, 31)
    assert payload.confidence == 0.92


def test_payload_tolerates_missing_fields() -> None:
    payload = SupplierReportExtractionPayload.model_validate({"quantity": "", "production_date": None})

    assert payload.material_name is None
    assert payload.quantity is None
    assert payload.production_date is None
    assert payload.confidence == 0.0


def test_validate_upload_rejects_bad_mime_and_size() -> None:
    allowed = {"application/pdf", "image/png"}

    assert validate_upload(file_name="a.pdf", content_type="application/pdf", size=10, max_mb=1, allowed=allowed)

    cases = (
        ("text/plain", 10, "不支持的文件类型"),
        ("application/pdf", 2 * 1024 * 1024, "超过"),
        ("application/pdf", 0, "为空"),
    )
    for content_type, size, keyword in cases:
        try:
            validate_upload(
                file_name="a.pdf",
                content_type=content_type,
                size=size,
                max_mb=1,
                allowed=allowed,
            )
        except Exception as exc:  # noqa: BLE001 - 断言业务错误文案
            assert keyword in str(getattr(exc, "detail", exc))
        else:  # pragma: no cover - 防御性断言
            raise AssertionError(f"expected error containing {keyword}")
