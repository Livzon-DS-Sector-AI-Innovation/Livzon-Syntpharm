"""LIKE 模式构造单测：用户输入里的元字符必须被转义，不能退化成通配符。"""

from app.shared.sql_utils import LIKE_ESCAPE, contains_pattern, escape_like


def test_escapes_like_metacharacters() -> None:
    assert escape_like("%") == "\\%"
    assert escape_like("_") == "\\_"
    assert escape_like("a\\b") == "a\\\\b"


def test_contains_pattern_wraps_escaped_keyword() -> None:
    assert contains_pattern("张三") == "%张三%"
    assert contains_pattern("%") == "%\\%%"
    assert contains_pattern("a_b") == "%a\\_b%"


def test_like_escape_constant() -> None:
    assert LIKE_ESCAPE == "\\"
