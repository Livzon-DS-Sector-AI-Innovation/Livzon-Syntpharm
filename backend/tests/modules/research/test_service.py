from __future__ import annotations

import uuid

import pytest

from app.modules.research import service
from app.modules.research.schemas import (
    RdExperimentLogCreate,
    RdPilotStudyCreate,
    RdProjectCreate,
    RdProjectUpdate,
    RdStageDeliverableCreate,
)

# ============ RdProject ============


async def test_create_and_get_rd_project(db_session):
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"测试研发项目-{uuid.uuid4().hex[:6]}",
            api_name="阿莫西林",
        ),
    )
    assert proj.id is not None
    fetched = await service.get_rd_project(db_session, proj.id)
    assert fetched.name == proj.name


async def test_get_rd_project_not_found(db_session):
    from app.core.exceptions import NotFoundException

    with pytest.raises(NotFoundException):
        await service.get_rd_project(db_session, uuid.uuid4())


async def test_update_rd_project(db_session):
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"待更新项目-{uuid.uuid4().hex[:6]}",
            api_name="头孢",
            cas_number="123-45-6",
        ),
    )

    updated = await service.update_rd_project(
        db_session,
        proj.id,
        RdProjectUpdate(name="已更新项目", cas_number=None),
    )

    assert updated.name == "已更新项目"
    # 显式提交的 None 必须清空字段，而不是被跳过
    assert updated.cas_number is None
    # 未提交的字段保持原值
    assert updated.api_name == "头孢"


async def test_create_rd_project_with_status(db_session):
    """创建研发项目时可直接指定状态（概览页「进行中/已完成」卡片依赖该字段）。"""
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"指定状态项目-{uuid.uuid4().hex[:6]}",
            api_name="阿莫西林",
            status="active",
        ),
    )

    assert proj.status == "active"
    fetched = await service.get_rd_project(db_session, proj.id)
    assert fetched.status == "active"


async def test_update_rd_project_status(db_session):
    """状态可通过更新接口写入，且未提交 status 时不覆盖原值。"""
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"状态流转项目-{uuid.uuid4().hex[:6]}",
            api_name="头孢",
            status="active",
        ),
    )
    assert proj.status == "active"

    updated = await service.update_rd_project(
        db_session,
        proj.id,
        RdProjectUpdate(status="completed"),
    )
    assert updated.status == "completed"

    # 只改其它字段时，status 保持原值
    other = await service.update_rd_project(
        db_session,
        proj.id,
        RdProjectUpdate(notes="仅更新备注"),
    )
    assert other.status == "completed"


async def test_rd_project_status_invalid_rejected(db_session):
    """非法状态值必须被 schema 拒绝，不能写入任意字符串。"""
    with pytest.raises(ValueError):
        RdProjectUpdate(status="not-a-valid-status")


async def test_delete_rd_project(db_session):
    from app.core.exceptions import NotFoundException

    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"待删除项目-{uuid.uuid4().hex[:6]}",
            api_name="头孢",
        ),
    )
    await service.delete_rd_project(db_session, proj.id)
    with pytest.raises(NotFoundException):
        await service.get_rd_project(db_session, proj.id)


# ============ RdStageDeliverable ============


async def test_create_deliverable(db_session):
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"测试项目-{uuid.uuid4().hex[:6]}",
            api_name="阿莫西林",
        ),
    )
    deliverable = await service.create_rd_stage_deliverable(
        db_session,
        RdStageDeliverableCreate(
            project_id=proj.id,
            stage="development",
            deliverable_type="report",
            title="工艺开发报告",
        ),
    )
    assert deliverable.title == "工艺开发报告"


async def test_get_deliverable(db_session):
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"测试项目-{uuid.uuid4().hex[:6]}",
            api_name="阿莫西林",
        ),
    )
    d = await service.create_rd_stage_deliverable(
        db_session,
        RdStageDeliverableCreate(
            project_id=proj.id,
            stage="development",
            deliverable_type="report",
            title="工艺开发报告",
        ),
    )
    fetched = await service.get_rd_stage_deliverable(db_session, d.id)
    assert fetched is not None


# ============ RdPilotStudy ============


async def test_create_pilot_study(db_session):
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"测试项目-{uuid.uuid4().hex[:6]}",
            api_name="阿莫西林",
        ),
    )
    study = await service.create_pilot_study(
        db_session,
        RdPilotStudyCreate(
            project_id=proj.id,
            batch_no="PILOT-001",
        ),
    )
    assert study.batch_no == "PILOT-001"


# ============ RdExperimentLog ============


async def test_create_experiment_log(db_session):
    proj = await service.create_rd_project(
        db_session,
        RdProjectCreate(
            name=f"测试项目-{uuid.uuid4().hex[:6]}",
            api_name="阿莫西林",
        ),
    )
    log = await service.create_experiment_log(
        db_session,
        RdExperimentLogCreate(
            project_id=proj.id,
            title="结晶条件优化实验",
            experiment_type="optimization",
        ),
    )
    assert log.title == "结晶条件优化实验"


# ============ 阶段交付物附件上传校验 ============


@pytest.mark.parametrize(
    "filename",
    ["report.pdf", "REPORT.PDF", "draft.doc", "draft.docx", "sub/dir/report.pdf"],
)
def test_validate_deliverable_upload_accepts_pdf_and_word(filename):
    from app.modules.research.api import _validate_deliverable_upload

    assert _validate_deliverable_upload(filename, 1024) == filename.split("/")[-1]


@pytest.mark.parametrize(
    "filename,size",
    [
        ("notes.txt", 100),
        ("image.png", 100),
        ("archive.zip", 100),
        ("no_extension", 100),
        ("big.pdf", 50 * 1024 * 1024 + 1),
    ],
)
def test_validate_deliverable_upload_rejects_other_types_and_oversize(filename, size):
    from app.core.exceptions import BadRequestException
    from app.modules.research.api import _validate_deliverable_upload

    with pytest.raises(BadRequestException):
        _validate_deliverable_upload(filename, size)


@pytest.mark.parametrize(
    "stage,deliverable_type",
    [
        ("initiation", "literature_review"),
        ("initiation", "development_plan"),
        ("route_dev", "route_confirmation"),
        ("filing", "impurity_study"),
    ],
)
def test_validate_deliverable_stage_type_accepts_configured_pairs(stage, deliverable_type):
    from app.modules.research.api import _validate_deliverable_stage_type

    # 合法配对：不抛异常即通过（函数返回 None，断言其返回值会触发 mypy func-returns-value）
    _validate_deliverable_stage_type(stage, deliverable_type)


@pytest.mark.parametrize(
    "stage,deliverable_type",
    [
        # 前端表单漏字段时会提交字符串 "undefined"
        ("undefined", "undefined"),
        ("undefined", "literature_review"),
        ("initiation", "undefined"),
        # 阶段存在但该阶段下无此交付物类型
        ("initiation", "route_confirmation"),
        # 未知阶段
        ("unknown_stage", "literature_review"),
    ],
)
def test_validate_deliverable_stage_type_rejects_invalid_pairs(stage, deliverable_type):
    from app.core.exceptions import BadRequestException
    from app.modules.research.api import _validate_deliverable_stage_type

    with pytest.raises(BadRequestException):
        _validate_deliverable_stage_type(stage, deliverable_type)
