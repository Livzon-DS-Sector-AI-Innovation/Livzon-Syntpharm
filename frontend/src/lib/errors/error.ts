import { displayText, normalizeError } from './normalize'
import type { DisplayableError, ErrorKind, NormalizeOptions } from './types'

/**
 * 统一异常类型。
 *
 * 断言/捕获此类型即可拿到已归一的中文文案，无需再解析原始 message：
 * - `message`：可直接上屏的中文（标题 + 说明，超长截断），保证不含 SQL/英文/状态码；
 * - `display`：结构化文案，展示层按场景选用 title / description / traceId。
 */
export class AppError extends Error {
  readonly display: DisplayableError
  readonly kind: ErrorKind
  readonly status?: number
  readonly traceId?: string
  readonly detail?: string
  readonly fieldErrors?: Record<string, string>

  constructor(input: unknown, options?: NormalizeOptions) {
    const display = normalizeError(input, options)
    super(displayText(display))
    this.name = 'AppError'
    this.display = display
    this.kind = display.kind
    this.status = display.status
    this.traceId = display.traceId
    this.detail = display.detail
    this.fieldErrors = display.fieldErrors
  }
}

/** 判定任意值是否为已归一的错误。 */
export function isAppError(value: unknown): value is AppError {
  if (value instanceof AppError) return true
  const record = value as { display?: unknown } | null
  return typeof record === 'object' && record !== null && typeof record.display === 'object' && record.display !== null
}