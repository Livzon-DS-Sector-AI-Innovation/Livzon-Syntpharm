# mypy: ignore-errors
"""Safety module test fixtures."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.hr.public_api import HrDepartment
from app.modules.safety.risk_grading import RISK_GRADING_DEPARTMENTS

# 组织目录里已被飞书移除的部门：组织树不展示，后端也不接受作为新值
REMOVED_DEPARTMENT_NAME = "已撤销车间"


@pytest.fixture(autouse=True)
async def seed_risk_grading_departments(db_session: AsyncSession):
    """风险分级台账的管控层级校验依赖 hr.departments。

    测试库默认没有部门数据；这里按需求文档的 28 个部门名种一份等价数据，
    另加一个 status_is_deleted=True 的负例（验证它既不进选项也不可提交）。
    """
    suffix = uuid.uuid4().hex[:8]
    db_session.add_all(
        [
            HrDepartment(name=name, code=f"RISK-{suffix}-{index:02d}")
            for index, name in enumerate(RISK_GRADING_DEPARTMENTS)
        ]
    )
    db_session.add(HrDepartment(name=REMOVED_DEPARTMENT_NAME, code=f"RISK-{suffix}-X", status_is_deleted=True))
    await db_session.flush()
    yield


@pytest.fixture
def fake_export_storage(monkeypatch: pytest.MonkeyPatch) -> dict[str, tuple[bytes, str]]:
    """导出任务的 MinIO 替身：进程内 dict 存取，不连真实对象存储。

    导出产物走 `app/core/storage.py` 的 upload_object/get_object；这里替换
    `api.risk_grading` 命名空间里的同名引用（runner 与下载端点都从这里取）。
    """
    from app.modules.safety.api import export_jobs as export_jobs_module
    from app.modules.safety.api import risk_grading as api_module

    store: dict[str, tuple[bytes, str]] = {}

    def _upload(module: str, key: str, data: bytes, length: int, content_type: str = "") -> str:
        assert module == "safety", f"导出产物必须落在 safety 桶，实际是 {module}"
        assert length == len(data)
        store[key] = (data, content_type)
        return key

    def _get(module: str, key: str):
        return store.get(key)

    monkeypatch.setattr(api_module, "upload_object", _upload)
    monkeypatch.setattr(api_module, "get_object", _get)
    monkeypatch.setattr(export_jobs_module, "upload_object", _upload)
    monkeypatch.setattr(export_jobs_module, "get_object", _get)
    return store


@pytest.fixture
def export_job_session(db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[AsyncSession]:
    """把后台导出 runner 的会话换成测试会话。

    真实运行时 runner 用 `async_session_factory()` 开独立会话（不占用请求会话）。
    但测试库是 savepoint 隔离：本用例创建的行只在本连接的事务里可见，
    runner 开新连接会读到空表。因此这里把 factory 替换为返回 `db_session`
    的替身（退出时不关闭，交给 db_session fixture 统一回滚回收）。
    """
    from app.modules.safety.api import export_jobs as export_jobs_module
    from app.modules.safety.api import risk_grading as api_module

    class _SessionProxy:
        async def __aenter__(self) -> AsyncSession:
            return db_session

        async def __aexit__(self, *exc_info: object) -> None:
            return None

    monkeypatch.setattr(api_module, "async_session_factory", lambda: _SessionProxy())
    monkeypatch.setattr(export_jobs_module, "async_session_factory", lambda: _SessionProxy())
    yield db_session


@pytest.fixture
def sample_hazard_data():
    return {
        "hazard_no": "HAZ-2026-001",
        "title": "化学品泄漏风险",
        "description": "存储区域存在泄漏风险",
        "risk_level": 2,
        "location": "化学品仓库A",
        "status": "open",
    }
