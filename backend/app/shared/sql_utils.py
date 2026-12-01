"""SQL LIKE 匹配工具。

用户输入里的 ``\\``、``%``、``_`` 都是 LIKE 元字符，直接拼进 ``ILIKE`` 模式会被当成
通配符（例如 ``keyword="%"`` 退化为全表匹配）。所有模糊搜索都必须经
:func:`contains_pattern` 构造模式，并把 :data:`LIKE_ESCAPE` 传给 ``ilike(..., escape=...)``。
"""

LIKE_ESCAPE = "\\"


def escape_like(value: str) -> str:
    """转义 LIKE 元字符（反斜杠必须最先替换，否则会二次转义）。"""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def contains_pattern(value: str) -> str:
    """构造「包含」匹配模式：``%<转义后的关键字>%``。"""
    return f"%{escape_like(value)}%"


__all__ = ["LIKE_ESCAPE", "contains_pattern", "escape_like"]
