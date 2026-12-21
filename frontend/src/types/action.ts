import type { ErrorKind } from '@/lib/errors'

/**
 * Server Action 的统一失败原因。
 *
 * 约束：`message` 必须是已归一的中文（不含 SQL、堆栈、错误码、英文原文），
 * 由 `lib/actions/result.ts` 的 `toActionError` 保证；调用方直接展示即可。
 */
export interface ActionError {
  kind: ErrorKind
  message: string
  /** 后端 X-Request-ID 或框架 digest，用于排查 */
  traceId?: string
  /** 仅供内部判断，不上屏 */
  status?: number
  /** 字段级校验错误（字段名与说明均为中文） */
  fieldErrors?: Record<string, string>
}

/**
 * Server Action 统一回执：成功带 data，失败带 error。
 *
 * 刻意不使用布尔 `success` 字段——用联合类型让调用方在类型层面必须处理失败分支。
 */
export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: ActionError }