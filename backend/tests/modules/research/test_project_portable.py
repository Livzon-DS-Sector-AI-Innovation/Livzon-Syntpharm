"""项目数据搬运脚本的纯逻辑测试（不连数据库、不碰对象存储）。

覆盖：打包/解包往返、格式版本校验、列复制规则（跳审计字段 / 换外键 / 断开悬空外键）、类型还原。
真正落库的行为靠 `scripts/migration/export_project.py` + `import_project.py` 实跑验证。
"""

from __future__ import annotations

import sys
import uuid
import zipfile
from pathlib import Path

import pytest

_BACKEND_DIR = Path(__file__).resolve().parents[3]
_SCRIPT_DIR = _BACKEND_DIR / "scripts" / "migration"
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from project_portable import (  # type: ignore[import-not-found]  # noqa: E402
    BUNDLE_FORMAT,
    Bundle,
    _coerce,
    _copy_columns,
    read_bundle,
    write_bundle,
)

from app.core.exceptions import AppException  # noqa: E402
from app.modules.research.safety_assessment.models import SaMaterial  # noqa: E402


def _payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "format": BUNDLE_FORMAT,
        "exported_at": "2026-12-25T00:00:00+00:00",
        "project": {"id": str(uuid.uuid4()), "name": "米诺地尔"},
        "reaction_ids": [],
        "cas_numbers": ["7732-18-5"],
        "counts": {"sa_materials": 1},
        "file_keys": ["safety-assessment/demo/a.pdf"],
        "tables": {"sa_materials": [{"name": "水"}]},
    }
    payload.update(overrides)
    return payload


def test_bundle_roundtrip(tmp_path: Path) -> None:
    bundle = Bundle(payload=_payload(), files={"safety-assessment/demo/a.pdf": b"%PDF-1.4"})
    path = tmp_path / "demo.zip"

    write_bundle(bundle, path)
    loaded = read_bundle(path)

    assert loaded.payload["project"]["name"] == "米诺地尔"
    assert loaded.payload["counts"] == {"sa_materials": 1}
    assert loaded.files == {"safety-assessment/demo/a.pdf": b"%PDF-1.4"}

    with zipfile.ZipFile(path) as zf:
        assert "manifest.json" in zf.namelist()
        assert "data.json" in zf.namelist()


def test_read_bundle_rejects_unknown_format(tmp_path: Path) -> None:
    path = tmp_path / "bad.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("data.json", '{"format": 99}')

    with pytest.raises(AppException):
        read_bundle(path)


def test_copy_columns_skips_audit_fields_and_maps_foreign_key() -> None:
    old_reaction = uuid.uuid4()
    new_reaction = uuid.uuid4()
    data = {
        "id": str(uuid.uuid4()),
        "reaction_id": str(old_reaction),
        "name": "水",
        "cas_number": "7732-18-5",
        "sort_order": 1,
        "created_at": "2026-01-01T00:00:00+00:00",
        "is_deleted": False,
    }

    out = _copy_columns(SaMaterial, data, {old_reaction: new_reaction})

    assert "id" not in out
    assert "created_at" not in out
    assert out["reaction_id"] == new_reaction
    assert out["name"] == "水"


def test_copy_columns_drops_dangling_foreign_key_when_nullable() -> None:
    from app.modules.research.safety_assessment.models import SaSdsFile

    data = {"id": str(uuid.uuid4()), "hazard_id": str(uuid.uuid4()), "cas_number": "7732-18-5"}

    out = _copy_columns(SaSdsFile, data, {})

    # 危害档案不在包里：断开而不是留悬空外键
    assert out["hazard_id"] is None


def test_copy_columns_keeps_required_foreign_key() -> None:
    old_reaction = uuid.uuid4()
    data = {"id": str(uuid.uuid4()), "reaction_id": str(old_reaction), "name": "水"}

    out = _copy_columns(SaMaterial, data, {})

    # reaction_id 非空：宁保留原值（导入端会因外键失败而报错），也不要静默丢数据
    assert out["reaction_id"] == old_reaction


def test_coerce_restores_uuid_and_datetime() -> None:
    reaction_id = uuid.uuid4()
    reaction_col = SaMaterial.__table__.columns["reaction_id"]
    created_col = SaMaterial.__table__.columns["created_at"]

    assert _coerce(str(reaction_id), reaction_col.type) == reaction_id
    restored = _coerce("2026-12-25T08:00:00+00:00", created_col.type)
    assert restored.year == 2026
    assert _coerce(None, reaction_col.type) is None
