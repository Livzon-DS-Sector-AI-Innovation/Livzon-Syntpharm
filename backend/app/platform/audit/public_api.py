"""Audit 模块对外公开的 API。

其他模块（权限绑定中间件、全局异常处理器等）需要写审计日志或访问记录时，
只能调用本文件导出的函数，不得直接 import ``audit.service`` / ``audit.access_service``
（AGENTS.md 模块所有权规则）。
"""

from app.platform.audit.access_service import (
    record_access_event_best_effort,
    record_denied_access,
)
from app.platform.audit.service import record_audit_log

__all__ = [
    "record_access_event_best_effort",
    "record_audit_log",
    "record_denied_access",
]
