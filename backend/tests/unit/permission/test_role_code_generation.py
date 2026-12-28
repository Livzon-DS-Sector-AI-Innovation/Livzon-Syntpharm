"""角色编码自动生成（界面不暴露编码）。

规则：
- 模块角色：`{module}:role-001`，模块内递增；
- 平台 / 全局角色：`platform:role-001`；
- 序号包含已软删角色（唯一约束不区分 is_deleted）；
- 三位补零，超过 999 继续递增不截断。
"""

from typing import Any, cast

from app.platform.permission.service.role_code import next_role_code, role_code_prefix


class _Scalars:
    def __init__(self, values: list[str]) -> None:
        self._values = values

    def all(self) -> list[str]:
        return self._values


class _Result:
    def __init__(self, values: list[str]) -> None:
        self._values = values

    def scalars(self) -> _Scalars:
        return _Scalars(self._values)


class _FakeSession:
    """记录收到的语句，并按语句是否过滤 is_deleted 模拟数据库返回。

    行用 `code` 或 `(code, is_deleted)` 表示；语句里带 is_deleted 过滤时排除软删行，
    不带时全部返回——这样「过滤口径」本身也能被单测验证。
    """

    def __init__(self, rows: list[str | tuple[str, bool]]) -> None:
        self._rows = [(row, False) if isinstance(row, str) else row for row in rows]
        self.statements: list[Any] = []

    async def execute(self, stmt: Any) -> _Result:
        self.statements.append(stmt)
        sql = str(stmt.compile(compile_kwargs={"literal_binds": True}))
        if "is_deleted" in sql:
            values = [code for code, is_deleted in self._rows if not is_deleted]
        else:
            values = [code for code, _ in self._rows]
        return _Result(values)


def test_prefix_uses_module_code_or_platform() -> None:
    assert role_code_prefix("quality") == "quality:role-"
    assert role_code_prefix(None) == "platform:role-"


async def test_first_code_is_001() -> None:
    assert await next_role_code(cast(Any, _FakeSession([])), "quality") == "quality:role-001"


async def test_increments_from_max_existing() -> None:
    db = _FakeSession(["quality:role-001", "quality:role-007", "quality:role-abc"])
    assert await next_role_code(cast(Any, db), "quality") == "quality:role-008"


async def test_platform_scope_is_independent() -> None:
    db = _FakeSession(["platform:role-003"])
    assert await next_role_code(cast(Any, db), None) == "platform:role-004"


async def test_padding_keeps_three_digits() -> None:
    db = _FakeSession(["quality:role-099"])
    assert await next_role_code(cast(Any, db), "quality") == "quality:role-100"


async def test_non_numeric_suffix_is_ignored() -> None:
    db = _FakeSession(["quality:role-002", "quality:role-deleted-"])
    assert await next_role_code(cast(Any, db), "quality") == "quality:role-003"


async def test_continues_past_999() -> None:
    db = _FakeSession(["quality:role-999"])
    assert await next_role_code(cast(Any, db), "quality") == "quality:role-1000"


async def test_query_does_not_filter_soft_deleted() -> None:
    db = _FakeSession(["quality:role-001"])
    await next_role_code(cast(Any, db), "quality")
    assert len(db.statements) == 1
    sql = str(db.statements[0].compile(compile_kwargs={"literal_binds": True}))
    assert "is_deleted" not in sql
    assert "quality:role-" in sql


async def test_soft_deleted_max_code_is_not_reused() -> None:
    """活跃 role-001 + 软删 role-002：不得再产出被唯一约束占住的 role-002。"""
    db = _FakeSession([("quality:role-001", False), ("quality:role-002", True)])
    assert await next_role_code(cast(Any, db), "quality") == "quality:role-003"


async def test_soft_deleted_code_is_counted() -> None:
    """软删的 role-001 必须计入，否则会再次生成 role-001 撞唯一约束。"""
    db = _FakeSession([("quality:role-001", True)])
    assert await next_role_code(cast(Any, db), "quality") == "quality:role-002"
