/**
 * 生产计划详情页纯逻辑工具（矩阵草稿历史、框选复制粘贴、校验定位、状态流转）。
 *
 * 只做数据变换，不依赖 React 与网络，便于在组件外复用与单测。
 */

import type { components } from '@/types/generated/schema'
import { PERM, type PermissionCode } from '@/lib/permissions/codes'

type PlanSchemas = components['schemas']

/** 未保存改动：key = `${lineId}|${date}`，value 为整数批数或 null（清空） */
export type DraftMap = Record<string, number | null>

export interface DraftHistoryState {
  draft: DraftMap
  past: DraftMap[]
  future: DraftMap[]
}

export const MAX_DRAFT_HISTORY = 50

export interface PlanLocateTarget {
  lineId: string
  date?: string
  nonce: number
}

/** 锁定后待提交的变更明细（用于变更原因弹窗展示） */
export interface PlanMatrixChangeDetail {
  key: string
  lineLabel: string
  date: string
  oldValue: number | null
  newValue: number | null
}

export function createDraftHistory(draft: DraftMap = {}): DraftHistoryState {
  return { draft, past: [], future: [] }
}

function draftEquals(a: DraftMap, b: DraftMap): boolean {
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((key) => b[key] === a[key])
}

/** 写入一份新草稿并记录历史（相同内容不入栈），清空重做栈 */
export function pushDraftHistory(state: DraftHistoryState, next: DraftMap): DraftHistoryState {
  if (draftEquals(state.draft, next)) return state
  const past = [...state.past, state.draft]
  if (past.length > MAX_DRAFT_HISTORY) past.shift()
  return { draft: next, past, future: [] }
}

export function undoDraftHistory(state: DraftHistoryState): DraftHistoryState {
  if (state.past.length === 0) return state
  const previous = state.past[state.past.length - 1]
  return {
    draft: previous,
    past: state.past.slice(0, -1),
    future: [state.draft, ...state.future],
  }
}

export function redoDraftHistory(state: DraftHistoryState): DraftHistoryState {
  if (state.future.length === 0) return state
  const [next, ...rest] = state.future
  return {
    draft: next,
    past: [...state.past, state.draft],
    future: rest,
  }
}

export function cellKey(lineId: string, date: string): string {
  return `${lineId}|${date}`
}

export function parseCellKey(key: string): { lineId: string; date: string } | null {
  const index = key.indexOf('|')
  if (index <= 0) return null
  return { lineId: key.slice(0, index), date: key.slice(index + 1) }
}

/** 框选区域序列化为 TSV（按行列顺序，空值为空串） */
export function serializeSelectionTsv(
  lines: PlanSchemas['PlanMatrixLine'][],
  days: string[],
  selected: Set<string>,
  valueAt: (lineId: string, date: string) => number | null,
): string {
  if (selected.size === 0) return ''
  const lineIndex = new Map(lines.map((line, index) => [line.line_id, index]))
  const dayIndex = new Map(days.map((day, index) => [day, index]))
  const positions: { r: number; c: number }[] = []
  selected.forEach((key) => {
    const parsed = parseCellKey(key)
    if (!parsed) return
    const r = lineIndex.get(parsed.lineId)
    const c = dayIndex.get(parsed.date)
    if (r === undefined || c === undefined) return
    positions.push({ r, c })
  })
  if (positions.length === 0) return ''

  const minRow = Math.min(...positions.map((item) => item.r))
  const maxRow = Math.max(...positions.map((item) => item.r))
  const minCol = Math.min(...positions.map((item) => item.c))
  const maxCol = Math.max(...positions.map((item) => item.c))

  const rows: string[] = []
  for (let r = minRow; r <= maxRow; r += 1) {
    const cells: string[] = []
    for (let c = minCol; c <= maxCol; c += 1) {
      const value = valueAt(lines[r].line_id, days[c])
      cells.push(value === null || value === undefined ? '' : String(value))
    }
    rows.push(cells.join('\t'))
  }
  return rows.join('\n')
}

/**
 * 解析剪贴板 TSV：空串与 0 → null（清空）；非数字 → undefined（跳过该格）。
 * 完全没有可解析内容时返回 null。
 */
export function parseClipboardMatrix(text: string): (number | null | undefined)[][] | null {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/, '')
  if (!normalized.trim()) return null
  const rows = normalized.split('\n').map((row) => row.split('\t'))
  let usable = false
  const parsed = rows.map((row) =>
    row.map((raw) => {
      const trimmed = raw.trim()
      if (trimmed === '' || trimmed === '0') {
        usable = true
        return null
      }
      if (!/^\d+$/.test(trimmed)) return undefined
      usable = true
      const value = Number(trimmed)
      return value === 0 ? null : value
    }),
  )
  return usable ? parsed : null
}

/** 校验问题 → 矩阵定位目标（无行归属时不可定位） */
export function locateTargetForIssue(
  issue: PlanSchemas['PlanValidationIssue'],
  nonce: number,
): PlanLocateTarget | null {
  if (!issue.line_id) return null
  return { lineId: issue.line_id, date: issue.plan_date ?? undefined, nonce }
}

export interface PlanFlowStep {
  status: 'draft' | 'submitted' | 'reviewed' | 'approved'
  label: string
}

/** 主流程节点（批准后为锁定执行态，另由状态徽标表达） */
export const PLAN_FLOW_STEPS: PlanFlowStep[] = [
  { status: 'draft', label: '草稿' },
  { status: 'submitted', label: '已提交' },
  { status: 'reviewed', label: '已审核' },
  { status: 'approved', label: '已批准' },
]

/** 已批准之后的终态按「已批准为当前/已完成节点」处理 */
export const APPROVED_FAMILY_STATUSES = new Set(['approved', 'executing', 'completed'])

export interface PlanNextAction {
  action: 'submit' | 'review' | 'approve'
  label: string
  okText: string
  confirmTitle: string
  confirmContent: string
  permission: PermissionCode
  successText: string
}

/** 当前状态下允许推进的下一流程动作 */
export const PLAN_NEXT_ACTIONS: Record<string, PlanNextAction | undefined> = {
  draft: {
    action: 'submit',
    label: '提交',
    okText: '提交',
    confirmTitle: '确认提交计划？',
    confirmContent: '提交后状态变为「已提交」，进入审核环节。',
    permission: PERM.plansSubmit,
    successText: '已提交，当前状态：已提交',
  },
  submitted: {
    action: 'review',
    label: '审核',
    okText: '审核通过',
    confirmTitle: '确认审核通过？',
    confirmContent: '审核后状态变为「已审核」，等待批准。',
    permission: PERM.plansReview,
    successText: '已审核，当前状态：已审核',
  },
  reviewed: {
    action: 'approve',
    label: '批准',
    okText: '批准并锁定',
    confirmTitle: '确认批准并锁定？',
    confirmContent: '批准后状态变为「已批准」并锁定，后续改动需提交变更单。',
    permission: PERM.plansApprove,
    successText: '已批准并锁定',
  },
}
