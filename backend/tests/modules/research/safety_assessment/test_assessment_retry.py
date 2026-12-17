"""评估自动重试：配置与重试前清理的接线检查。

真实重试要跑后台任务与数据库，单测只锁住这两件事：
1. 重试次数上限 >= 2（失败至少能再跑一次）；
2. execute_run 接受 attempt 参数，且重试分支会调用半成品清理——
   否则重试会把投料/三废/结论重复写一遍。
"""

from __future__ import annotations

import inspect

from app.modules.research.safety_assessment.service import assessment


def test_retry_allows_at_least_two_attempts() -> None:
    assert assessment.MAX_ATTEMPTS >= 2
    assert assessment.RETRY_DELAY_SECONDS >= 0


def test_execute_run_accepts_attempt() -> None:
    signature = inspect.signature(assessment.execute_run)
    assert "attempt" in signature.parameters


def test_retry_clears_partial_output() -> None:
    source = inspect.getsource(assessment.execute_run)
    assert "_clear_partial_output" in source


def test_partial_clear_deletes_three_tables() -> None:
    source = inspect.getsource(assessment._clear_partial_output)
    for model in ("SaFeedingRisk", "SaWasteStream", "SaAssessmentFinding"):
        assert model in source


def test_batch_submit_exists() -> None:
    assert inspect.iscoroutinefunction(assessment.submit_project_assessments)

