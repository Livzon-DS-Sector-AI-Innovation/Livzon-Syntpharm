"""Review node configuration (static data)."""

from typing import Any


class ReviewNode:
    """审评节点配置。

    节点时长（days）来自 CDE 审评时限规则（如发补审评 66 个工作日等），属法规固定值、
    不随业务运营频繁变动，故作为代码常量维护（有变更随发版走评审与测试）；
    不放入 module_settings 以免误改导致全站进度预测漂移。
    """

    NODES = [
        {"index": 1, "name": "CDE通知核查", "days": 40},
        {"index": 2, "name": "企业向CFDI确认核查", "days": 20},
        {"index": 3, "name": "CFDI告知企业核查", "days": 5},
        {"index": 4, "name": "开展核查", "days": 40},
        {"index": 5, "name": "企业递交核查报告", "days": 15},
        {"index": 6, "name": "CFDI递交报告给CDE", "days": 40},
        {"index": 7, "name": "预计发补日期", "days": 40},
        {"index": 8, "name": "发补递交", "days": 80},
        {"index": 9, "name": "CDE发补审评结束", "days": 66},
        {"index": 10, "name": "获批时间", "days": 30},
    ]

    @classmethod
    def get_all(cls) -> list[dict[str, Any]]:
        return cls.NODES

    @classmethod
    def get_by_index(cls, index: int) -> dict[str, Any] | None:
        for node in cls.NODES:
            if node["index"] == index:
                return node
        return None
