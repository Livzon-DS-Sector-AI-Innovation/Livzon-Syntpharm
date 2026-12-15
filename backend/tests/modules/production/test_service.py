# mypy: ignore-errors
from __future__ import annotations

import uuid

import pytest

from app.modules.production.schemas import (
    BatchUpdate,
    ProcessStepCreate,
    ProductionRecordCreate,
)
from app.modules.production.service import ProductionService


@pytest.fixture
def svc(db_session):
    return ProductionService(session=db_session)


# ============ Batch Operations ============


async def test_create_batch(svc, sample_batch_create):
    batch = await svc.create_batch(sample_batch_create)
    assert batch.batch_no == sample_batch_create.batch_no
    assert batch.product_code == "PROD-001"


async def test_get_batch_not_found(svc):
    batch = await svc.get_batch(uuid.uuid4())
    assert batch is None


async def test_update_batch(svc, sample_batch_create):
    created = await svc.create_batch(sample_batch_create)
    update = BatchUpdate(batch_no="BATCH-UPDATED")
    updated = await svc.update_batch(created.id, update)
    assert updated.batch_no == "BATCH-UPDATED"


async def test_delete_batch(svc, sample_batch_create):
    created = await svc.create_batch(sample_batch_create)
    result = await svc.delete_batch(created.id)
    assert result is True

    deleted = await svc.get_batch(created.id)
    assert deleted is None


async def test_list_batches(svc, sample_batch_create):
    await svc.create_batch(sample_batch_create)
    items, total = await svc.get_batches()
    assert total >= 1


# ============ BatchMaterial Operations ============


async def test_add_batch_material(svc, sample_batch_create):
    batch = await svc.create_batch(sample_batch_create)
    mat = await svc.add_batch_material(
        batch.id,
        {
            "material_code": "MAT-001",
            "material_name": "原料A",
            "planned_qty": 50.0,
            "unit": "kg",
        },
    )
    assert mat.material_code == "MAT-001"


async def test_get_batch_materials(svc, sample_batch_create):
    batch = await svc.create_batch(sample_batch_create)
    await svc.add_batch_material(
        batch.id,
        {
            "material_code": "MAT-001",
            "material_name": "原料A",
            "planned_qty": 50.0,
            "unit": "kg",
        },
    )
    materials = await svc.get_batch_materials(batch.id)
    assert len(materials) >= 1


# 旧 /plans 与 /tasks 路由已下线（M1 起由 production.plan 子包替换，见 test_plan_api.py），
# 旧 ProductionService / ProductionRepository 的 plan 方法不再有可用调用方，用例随之移除。


# ============ ProcessSpec Operations ============


async def test_create_process_spec(svc, sample_process_spec_create):
    spec = await svc.create_process_spec(sample_process_spec_create)
    assert spec.product_code == "PROD-001"


async def test_get_process_spec_not_found(svc):
    spec = await svc.get_process_spec(uuid.uuid4())
    assert spec is None


async def test_delete_process_spec(svc, sample_process_spec_create):
    created = await svc.create_process_spec(sample_process_spec_create)
    result = await svc.delete_process_spec(created.id)
    assert result is True


# ============ ProcessStep Operations ============


async def test_create_process_step(svc, sample_process_spec_create, sample_process_step_data):
    spec = await svc.create_process_spec(sample_process_spec_create)
    step = await svc.create_process_step(
        ProcessStepCreate(
            spec_id=spec.id,
            **sample_process_step_data,
        )
    )
    assert step.step_name == "发酵"


# ============ ProductionRecord Operations ============


async def test_create_production_record(svc, sample_batch_create, sample_production_record_data):
    batch = await svc.create_batch(sample_batch_create)
    record = await svc.create_production_record(
        ProductionRecordCreate(
            batch_id=batch.id,
            **sample_production_record_data,
        )
    )
    assert record.record_no == "REC-001"
