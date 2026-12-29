# ADR-016: Backend Mypy Calibrated Strictness and File-Level Ignore Ban

## Status

Accepted — implemented across backend configuration, application and test codebases, and CI enforcement (GitHub Issue #108, sub-issues #151–#161).

## Context

Backend CI runs `uv run mypy app tests --explicit-package-bases` with `strict = true` in `backend/pyproject.toml` and reported green builds, yet type-checking coverage had quietly eroded:

1. **Silent opt-out via file-level headers**: When Issue #108 was filed, 92 files (61 test files, 31 application files) carried `# mypy: ignore-errors` at the top of the file; by implementation time this had already grown to **133 files** (105 test files, 28 application files), proving that without a mechanical guard, coverage continues to leak whenever contributors hit friction.
2. **Real runtime bugs hidden behind ignore headers**: Stripping file-level headers exposed hundreds of findings, including real production bugs:
   - An un-awaited async coroutine `start_ws_client()` in `backend/app/main.py` lifespan;
   - A post-#219 HR profile attribute-access crash in `backend/app/modules/safety/feishu/bitable_handler.py` (`_resolve_person` read `.id`/`.name`/`.feishu_open_id` on a `dict[str, Any]` returned by `IdentityResolver`);
   - A bare `return` (`None` instead of `bool`) in `bitable_handler.py` (`_match_target`) and an extra format argument (`TypeError`) in a `logger.info` call.
3. **Half the headers were dead weight**: 57 of the 133 headers (14 application, 43 test) suppressed zero errors, and dozens of stale inline `# type: ignore` comments accumulated alongside them.
4. **Misaligned friction in tests**: Requiring full function-signature annotations (`-> None` and parameter types on every pytest test and fixture) created low-value paperwork in `tests/`, driving contributors to slap `# mypy: ignore-errors` onto entire test files—which accidentally disabled checking of test bodies too.

## Decision

Adopt **Calibrated Strictness** enforced mechanically by CI:

1. **Application code (`backend/app/`) remains full `strict = true`.**
   All 28 application file-level `# mypy: ignore-errors` headers are removed and their findings fixed rather than suppressed.
2. **Test code (`backend/tests/`) checks test bodies while relaxing only the two function-signature rules.**
   `backend/pyproject.toml` declares a single flag-based `[[tool.mypy.overrides]]` block scoped to `module = ["tests.*"]`:
   ```toml
   [[tool.mypy.overrides]]
   module = ["tests.*"]
   disallow_untyped_defs = false
   disallow_incomplete_defs = false
   ```
   `check_untyped_defs = true` (inherited from `strict = true`) stays enabled so errors inside untyped test bodies—including un-awaited coroutines, `None` handling errors, and mismatched call arguments—are still reported. `disallow_untyped_calls` remains enabled so shared typed helpers and fixtures maintain sound signatures.
3. **Zero-exemption CI mechanical ban on file-level ignore headers.**
   `backend/scripts/ci/check_mypy_directives.py` runs inside `backend/scripts/ci/ci.sh typecheck` before `mypy` across `app/`, `tests/`, and `scripts/` with zero file exemptions. Using Python's `tokenize` module (preventing false positives in string literals and docstrings), it fails the build if any file contains:
   - Any `# mypy:` directive comment anywhere in the file (e.g. `# mypy: ignore-errors`, `# mypy: disable-error-code=...`, `# mypy: follow-imports=skip`), or
   - Any standalone `# type: ignore` comment before the first non-docstring code statement.
   Inline, code-specific `# type: ignore[<code>]` comments on code lines remain allowed when strictly justified by third-party stub limitations (and `warn_unused_ignores = true` rejects stale ones).
4. **One visible door for sanctioned exemptions (`backend/pyproject.toml`).**
   Source files may never opt themselves out. Any sanctioned module-level exemption must be centralized in `backend/pyproject.toml` (`[tool.mypy].exclude` or a maintainer-approved `[[tool.mypy.overrides]]` block) with a written rationale comment. Adding new exemptions without written justification and maintainer approval is prohibited.

   **Current sanctioned centralized entries in `backend/pyproject.toml`:**
   - `[tool.mypy].exclude`: `app/modules/safety/ai_rectification_review/tests/` and `app/modules/safety/ai_hazard_identification/tests/` (legacy standalone plugin test suites, out of scope for #108).
   - `[[tool.mypy.overrides]]` (`app.modules.*.repository`, `app.modules.*.repository.*`): `disable_error_code = ["arg-type"]` (SQLAlchemy ORM column binding ergonomics).
   - `[[tool.mypy.overrides]]` (`app.modules.registration.docx_translator.extractor`, `app.modules.registration.docx_translator.writer`): `ignore_errors = true` (1:1 port relying heavily on untyped `python-docx` lxml dynamic attributes; public entry signatures are typed and callers remain under strict checking).

   *(Third-party `ignore_missing_imports = true` overrides declare missing external stubs, and the `tests.*` override calibrates signature strictness rather than disabling type checking.)*

## Alternatives Considered and Rejected

1. **Full strict everywhere (including test function signatures).**
   *Rejected*: Forces repetitive `-> None` and fixture parameter annotations on hundreds of pytest functions with negligible defect-detection gain over `check_untyped_defs = true`. This exact friction caused contributors to copy `# mypy: ignore-errors` across 105 test files in the first place.
2. **Allowlist of file-level ignore headers.**
   *Rejected*: Keeping per-file opt-out headers scattered across source files creates hidden backdoors that are easy to copy and hard to audit. Centralizing sanctioned entries in `backend/pyproject.toml` makes every exemption immediately visible in one diffable location.
3. **Remove mypy from backend CI.**
   *Rejected*: Mypy demonstrably pays for itself—removing file-level headers in this codebase immediately exposed real runtime bugs (including an un-awaited coroutine in application startup and a production `AttributeError` in Feishu Bitable person resolution) that unit tests did not cover.

## Consequences

- **Trustworthy CI signal**: A green `backend-typecheck` job now mechanically guarantees zero file-level opt-outs across `app/`, `tests/`, and `scripts/` and full strict checking across application code.
- **Pragmatic test ergonomics**: Contributors can write concise pytest functions without signature boilerplate while still getting full type checking inside test bodies and shared fixtures.
- **Auditable governance**: Every module-level exception lives in one place (`backend/pyproject.toml`) with explicit rationale, and contributor documentation (`backend/docs/development-guide.md`) matches what CI enforces.
