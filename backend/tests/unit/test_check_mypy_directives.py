"""Unit tests for backend/scripts/ci/check_mypy_directives.py.

All violating samples are generated dynamically under pytest's `tmp_path` so that
no file-level ignore headers are ever committed into `backend/tests/`.
"""

from __future__ import annotations

import pathlib

from scripts.ci.check_mypy_directives import check_file, main, scan_paths


def test_clean_file_passes(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "clean.py"
    target.write_text('"""Module docstring."""\n\nimport os\n\nVALUE: int = len(os.sep)\n', encoding="utf-8")
    assert check_file(target) == []


def test_top_mypy_ignore_errors_rejected(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "top_ignore.py"
    target.write_text("# mypy: ignore-errors\nx: int = 1\n", encoding="utf-8")
    violations = check_file(target)
    assert len(violations) == 1
    assert violations[0].line == 1


def test_mypy_disable_error_code_rejected(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "disable_code.py"
    target.write_text("# mypy: disable-error-code=attr-defined\nx = 1\n", encoding="utf-8")
    violations = check_file(target)
    assert len(violations) == 1
    assert violations[0].line == 1


def test_trailing_mypy_directive_at_eof_rejected(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "eof_directive.py"
    target.write_text("x: int = 1\n\n# MYPY: ignore-errors\n", encoding="utf-8")
    violations = check_file(target)
    assert len(violations) == 1
    assert violations[0].line == 3


def test_top_standalone_type_ignore_rejected(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "top_type_ignore.py"
    target.write_text("# type: ignore\nx = 1\n", encoding="utf-8")
    violations = check_file(target)
    assert len(violations) == 1
    assert violations[0].line == 1


def test_type_ignore_after_multiline_docstring_rejected(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "after_docstring.py"
    target.write_text(
        '"""Multi-line\nmodule docstring.\n"""  # inline note on docstring\n# type: ignore\nimport sys\n',
        encoding="utf-8",
    )
    violations = check_file(target)
    assert len(violations) == 1
    assert violations[0].line == 4


def test_comment_only_file_with_type_ignore_rejected(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "comments_only.py"
    target.write_text("# header comment\n# type: ignore\n", encoding="utf-8")
    violations = check_file(target)
    assert len(violations) == 1
    assert violations[0].line == 2


def test_inline_type_ignore_on_code_line_allowed(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "inline_ok.py"
    target.write_text("x: int = 'ok'  # type: ignore[assignment]\n", encoding="utf-8")
    assert check_file(target) == []


def test_string_literals_and_docstrings_do_not_false_positive(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "strings_ok.py"
    target.write_text(
        '"""Docs mentioning # mypy: ignore-errors and # type: ignore."""\n'
        'SAMPLE_A = "# mypy: ignore-errors"\n'
        'SAMPLE_B = "# type: ignore"\n',
        encoding="utf-8",
    )
    assert check_file(target) == []


def test_main_cli_exit_codes(tmp_path: pathlib.Path) -> None:
    clean = tmp_path / "ok.py"
    clean.write_text("x = 1\n", encoding="utf-8")
    assert main([str(tmp_path)]) == 0

    bad = tmp_path / "sub" / "bad.py"
    bad.parent.mkdir()
    bad.write_text("# mypy: ignore-errors\n", encoding="utf-8")
    assert len(scan_paths([tmp_path])) == 1
    assert main([str(tmp_path)]) == 1
