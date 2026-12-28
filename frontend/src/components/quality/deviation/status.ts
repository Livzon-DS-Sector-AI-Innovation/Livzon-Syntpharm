import { defineStatusMap, resolveStatusMeta } from '@/lib/design'

/**
 * 偏差流转状态字典（语义色唯一来源）。
 *
 * 文案仍以后端随行下发的 `status_label` 为准（避免前后端各维护一份 12 态中文），
 * 这里只提供语义色与兜底文案；新增状态必须在后端 `LedgerStatus` 与本表同时补。
 */
export const DEVIATION_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  pending_ai_analysis: { label: '待 AI 分析', tone: 'info' },
  pending_investigation: { label: '待调查', tone: 'info' },
  pending_dept_head_review: { label: '待部门负责人审核', tone: 'warning' },
  pending_cross_dept_head_review: { label: '待跨部门负责人审核', tone: 'warning' },
  pending_qa_review: { label: '待所属 QA 审核', tone: 'warning' },
  pending_qa_head_review: { label: '待 QA 负责人审核', tone: 'warning' },
  pending_production_head_review: { label: '待生产负责人审核', tone: 'warning' },
  pending_quality_head_review: { label: '待质量负责人审核', tone: 'warning' },
  pending_final_code: { label: '待确认最终编号', tone: 'info' },
  returned: { label: '已退回', tone: 'error' },
  closed: { label: '已关闭', tone: 'success' },
  cancelled: { label: '已取消', tone: 'neutral' },
})

/** 审核意见结果（时间轴圆点与状态徽标同源，禁止在组件内再写映射）。 */
export const DEVIATION_REVIEW_RESULT = defineStatusMap({
  approved: { label: '通过', tone: 'success' },
  rejected: { label: '退回', tone: 'error' },
  resubmitted: { label: '重新提交', tone: 'info' },
})

export function deviationReviewResultMeta(result: string | null | undefined) {
  return resolveStatusMeta(
    DEVIATION_REVIEW_RESULT,
    result as keyof typeof DEVIATION_REVIEW_RESULT | null | undefined,
  )
}

/** 看盘实时动态动作字典（与后端 ACTIVITY_ACTIONS 对齐，文案仍以后端 action_label 为准）。 */
export const DEVIATION_ACTIVITY_ACTION = defineStatusMap({
  submitted: { label: '提交偏差', tone: 'info' },
  approved: { label: '审核通过', tone: 'success' },
  rejected: { label: '退回', tone: 'error' },
  resubmitted: { label: '重新提交', tone: 'info' },
  closed: { label: '关闭偏差', tone: 'success' },
})

export function deviationActivityActionMeta(action: string | null | undefined) {
  return resolveStatusMeta(
    DEVIATION_ACTIVITY_ACTION,
    action as keyof typeof DEVIATION_ACTIVITY_ACTION | null | undefined,
  )
}

/** 偏差分级字典（微小 / 中等 / 严重）。 */
export const DEVIATION_LEVEL = defineStatusMap({
  minor: { label: '微小', tone: 'info' },
  moderate: { label: '中等', tone: 'warning' },
  major: { label: '严重', tone: 'error' },
})

/** 状态元信息（后端 status 为普通字符串，这里做一次收窄，缺失时回落「未知/中性」）。 */
export function deviationStatusMeta(status: string | null | undefined) {
  return resolveStatusMeta(DEVIATION_STATUS, status as keyof typeof DEVIATION_STATUS | null | undefined)
}

/** 分级元信息（同上，缺失时回落「未知/中性」）。 */
export function deviationLevelMeta(level: string | null | undefined) {
  return resolveStatusMeta(DEVIATION_LEVEL, level as keyof typeof DEVIATION_LEVEL | null | undefined)
}
