"""合并组子列名的兜底规则。

结果表里有些合并组，第二行表头只有部分列写了名称（如可见异物的 毛 / 点 / 备注），
其余列要么是标准值（`一致`、`≤Y6/YG6/OY6`），要么整列空着，导致表头出现空格子。

这里按「组名关键字 + 组内序号」给出兜底名称。优先级始终是：
**Excel 第 5 行真实写的名称 > 本规则**，所以「毛 / 点 / 备注」不会被覆盖。

规则只针对药典里结构固定的合并组，新增品种时按组名匹配，不绑定具体品种。
"""

from __future__ import annotations

SUB_LABEL_FALLBACK: tuple[tuple[str, dict[int, str]], ...] = (
    # 溶液颜色：第一格是色系（K 列第 6 行也写着「色系」），第二格是色号标准
    ("溶液颜色", {0: "色系", 1: "标准"}),
    # 可见异物初检 / 复检：首列讲的是总体要求
    ("可见异物", {0: "应符合规定"}),
)


def fallback_sub_label(group_name: str, offset: int) -> str | None:
    """按组名与组内序号取兜底子列名，取不到返回 None。

    只认「关键词 + 左括号」的组名（`溶液颜色（1.2g→10ml）`、`可见异物（2.0g）初检`）。
    `溶液颜色-比较`、`溶液颜色-色号` 这类独立列虽然也含关键词，但不是合并组，必须排除。
    """
    if not group_name:
        return None
    compact = group_name.replace("\n", "").strip()
    for keyword, labels in SUB_LABEL_FALLBACK:
        if compact.startswith(f"{keyword}（") or compact.startswith(f"{keyword}("):
            return labels.get(offset)
    return None


__all__ = ["SUB_LABEL_FALLBACK", "fallback_sub_label"]
