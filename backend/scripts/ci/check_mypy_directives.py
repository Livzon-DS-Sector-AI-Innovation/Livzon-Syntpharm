#!/usr/bin/env python3
"""机械禁令：禁止在后端 Python 源文件中出现文件级 mypy ignore / 配置指令头。

规则（零文件例外，默认扫描 backend/app、backend/tests、backend/scripts）：
1. 文件任意位置禁止出现 `# mypy:` 配置指令注释（包括 `# mypy: ignore-errors`、
   `# mypy: disable-error-code=...`、`# mypy: follow-imports=skip` 等）。
2. 首条非模块 docstring 代码语句之前禁止出现独立成行的 `# type: ignore` 注释
   （该写法在 mypy 中等价于忽略全文件）；代码行尾局部 `# type: ignore[code]` 正常放行。

唯一受控豁免出口为 backend/pyproject.toml 中的集中配置（exclude 或经审批且附书面理由的
受限 overrides）。决策依据见 docs/adr/0016-mypy-calibrated-strictness.md。
"""

from __future__ import annotations

import io
import pathlib
import re
import sys
import tokenize
from dataclasses import dataclass

_MYPY_DIRECTIVE_RE = re.compile(r"^#\s*mypy\s*:", re.IGNORECASE)
_TYPE_IGNORE_RE = re.compile(r"^#\s*type\s*:\s*ignore\b", re.IGNORECASE)

_SKIP_DIRS = frozenset(
    {
        "__pycache__",
        ".venv",
        ".mypy_cache",
        ".pytest_cache",
        ".ruff_cache",
        "node_modules",
    }
)

_DEFAULT_TARGETS = ("app", "tests", "scripts")


@dataclass(frozen=True)
class DirectiveViolation:
    path: pathlib.Path
    line: int
    directive: str
    reason: str


def check_file(path: pathlib.Path) -> list[DirectiveViolation]:
    """使用 tokenize 检查单个 Python 源文件是否存在违规的文件级 mypy 指令头。"""
    source = path.read_text(encoding="utf-8")
    violations: list[DirectiveViolation] = []

    seen_code = False
    skipped_docstring = False
    pending_docstring = False

    tokens = tokenize.generate_tokens(io.StringIO(source).readline)
    for tok in tokens:
        tok_type = tok.type
        if tok_type in (tokenize.ENCODING, tokenize.NL, tokenize.INDENT, tokenize.DEDENT):
            continue

        if tok_type == tokenize.ENDMARKER:
            break

        if tok_type == tokenize.NEWLINE:
            if pending_docstring:
                pending_docstring = False
                skipped_docstring = True
            continue

        if tok_type == tokenize.COMMENT:
            comment = tok.string.strip()
            if _MYPY_DIRECTIVE_RE.match(comment):
                violations.append(
                    DirectiveViolation(
                        path=path,
                        line=tok.start[0],
                        directive=comment,
                        reason="禁止在源文件中使用 `# mypy:` 配置指令，请统一收敛至 backend/pyproject.toml",
                    )
                )
                continue

            is_standalone = tok.line.strip() == comment
            if not seen_code and is_standalone and _TYPE_IGNORE_RE.match(comment):
                violations.append(
                    DirectiveViolation(
                        path=path,
                        line=tok.start[0],
                        directive=comment,
                        reason="禁止在文件顶部使用独立 `# type: ignore` 跳过整文件类型检查",
                    )
                )
            continue

        if tok_type == tokenize.STRING and not seen_code:
            if not skipped_docstring and not pending_docstring:
                pending_docstring = True
            else:
                pending_docstring = False
                seen_code = True
            continue

        if not seen_code:
            pending_docstring = False
            seen_code = True

    return violations


def iter_python_files(targets: list[pathlib.Path]) -> list[pathlib.Path]:
    """收集目标路径下的全部 .py 文件（仅跳过构建与缓存目录，零业务文件例外）。"""
    files: list[pathlib.Path] = []
    for target in targets:
        if target.is_file():
            if target.suffix == ".py":
                files.append(target)
            continue
        if not target.exists():
            continue
        for p in sorted(target.rglob("*.py")):
            if any(part in _SKIP_DIRS for part in p.parts):
                continue
            files.append(p)
    return files


def scan_paths(targets: list[pathlib.Path]) -> list[DirectiveViolation]:
    """扫描目标路径集合并返回所有违规记录。"""
    violations: list[DirectiveViolation] = []
    for py_file in iter_python_files(targets):
        violations.extend(check_file(py_file))
    return violations


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    backend_root = pathlib.Path(__file__).resolve().parents[2]
    if args:
        targets = [pathlib.Path(a) for a in args]
    else:
        targets = [backend_root / name for name in _DEFAULT_TARGETS]

    violations = scan_paths(targets)
    if not violations:
        return 0

    print("❌ 检测到禁止的文件级 mypy ignore / 配置指令头：", file=sys.stderr)
    for v in violations:
        try:
            rel = v.path.resolve().relative_to(backend_root.resolve()).as_posix()
        except ValueError:
            rel = v.path.as_posix()
        print(f"  {rel}:{v.line}: {v.directive}  ({v.reason})", file=sys.stderr)
    print(
        "\n修复方式：删除文件级 ignore 头并修复类型问题；确需豁免的模块必须经维护者审批后"
        "集中配置于 backend/pyproject.toml 并附书面理由（见 backend/docs/development-guide.md）。",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
