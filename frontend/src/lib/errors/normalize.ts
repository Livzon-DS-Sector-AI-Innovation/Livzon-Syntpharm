import {
  CONFLICT_DESCRIPTION,
  ERROR_COPY,
  PAGE_COPY,
  copyOf,
  isUserReadable,
  kindFromStatus,
  sanitizeTraceId,
  truncate,
} from './copy'
import type { DisplayableError, ErrorKind, NormalizeOptions } from './types'

const KIND_SET = new Set<ErrorKind>([
  'network',
  'unauthorized',
  'forbidden',
  'notFound',
  'conflict',
  'validation',
  'timeout',
  'rateLimit',
  'server',
  'unknown',
])

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function asStatus(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) return value
  if (typeof value === 'string' && /^\d{3}$/.test(value)) {
    const parsed = Number(value)
    return parsed >= 100 && parsed <= 599 ? parsed : undefined
  }
  return undefined
}

function asKind(value: unknown): ErrorKind | undefined {
  return typeof value === 'string' && KIND_SET.has(value as ErrorKind) ? (value as ErrorKind) : undefined
}

/** 后端可能把可读中文放在 message 或 detail，两者都检查，优先 message。 */
function pickReadableMessage(candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (isUserReadable(candidate)) return candidate.trim()
  }
  return undefined
}

/** 字段级校验错误：字段名本身可能是英文，只有中文说明才展示。 */
function pickFieldErrors(payload: Record<string, unknown> | null): Record<string, string> | undefined {
  if (!payload) return undefined
  const raw = payload.fieldErrors
  const record = asRecord(raw)
  if (!record) return undefined
  const result: Record<string, string> = {}
  for (const [field, message] of Object.entries(record)) {
    if (isUserReadable(message) && isUserReadable(field)) {
      result[field] = message.trim()
    }
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function isDisplayableError(value: unknown): value is DisplayableError {
  const record = asRecord(value)
  if (!record) return false
  return asKind(record.kind) !== undefined && typeof record.title === 'string' && typeof record.description === 'string'
}

function applyFallback(kind: ErrorKind, options: NormalizeOptions): { title: string; description: string } {
  const copy = copyOf(kind)
  return {
    title: isUserReadable(options.fallbackTitle) ? options.fallbackTitle.trim() : copy.title,
    description: isUserReadable(options.fallbackDescription) ? options.fallbackDescription.trim() : copy.description,
  }
}

/**
 * 把任意异常归一为可直接展示的中文错误。
 *
 * 输入类型：ApiError / PermissionDeniedError / 原生 Error / 后端信封 /
 * 旧 Action 回执 `{success:false,message}` / 字符串 / 未知值。
 *
 * 输出保证：`title` 与 `description` 必为中文，且不含 SQL、堆栈、路径、状态码、英文原文。
 */
export function normalizeError(input: unknown, options: NormalizeOptions = {}): DisplayableError {
  // AppError 携带的已归一结果（跨函数传递时不再二次加工，避免标题重复叠加）
  const carried = asRecord(input)?.display
  if (isDisplayableError(carried)) {
    return normalizeError(carried, options)
  }

  // 已归一（幂等），允许调用方追加/覆盖场景化标题
  if (isDisplayableError(input)) {
    const fallback = applyFallback(input.kind, options)
    return {
      ...input,
      title: options.fallbackTitle && isUserReadable(options.fallbackTitle) ? fallback.title : input.title,
      description: input.description || fallback.description,
    }
  }

  // 字符串：只有中文可读才当作业务原因，否则按未知错误兜底
  if (typeof input === 'string') {
    const readable = pickReadableMessage([input])
    return {
      kind: 'unknown',
      ...applyFallback('unknown', options),
      ...(readable ? { detail: readable, description: readable } : {}),
      traceId: sanitizeTraceId(input),
    }
  }

  const record = asRecord(input)

  // 统一 Action 回执的失败分支：{ ok:false, error: {...} }
  if (record && record.ok === false && record.error !== undefined) {
    return normalizeError(record.error, options)
  }
  // 旧 Action 回执：{ success:false, message } / { code, message }
  if (record && record.success === false && record.message !== undefined) {
    return normalizeError({ message: record.message }, options)
  }

  // 网络层自造错误：status === 0
  const status =
    asStatus(record?.status) ?? asStatus(record?.statusCode) ?? asStatus(record?.code) ?? undefined
  if (record && record.status === 0) {
    return {
      kind: 'network',
      ...applyFallback('network', options),
      status: 0,
    }
  }

  const payload = asRecord(record?.data) ?? record
  const detail = pickReadableMessage([
    payload?.message,
    payload?.detail,
    record?.message,
    record?.detail,
    record?.error,
  ])
  const traceId = sanitizeTraceId(record?.traceId ?? record?.request_id ?? payload?.request_id ?? payload?.traceId)
  const fieldErrors = pickFieldErrors(payload)

  const explicitKind = asKind(record?.kind)
  const kind = status !== undefined ? kindFromStatus(status) : (explicitKind ?? 'unknown')
  const fallback = applyFallback(kind, options)
  const baseDescription =
    kind === 'conflict' && !detail ? CONFLICT_DESCRIPTION : fallback.description

  if (detail) {
    return {
      kind,
      title: fallback.title,
      description: detail,
      detail,
      ...(traceId ? { traceId } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(fieldErrors ? { fieldErrors } : {}),
    }
  }

  return {
    kind,
    title: fallback.title,
    description: baseDescription,
    ...(traceId ? { traceId } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(fieldErrors ? { fieldErrors } : {}),
  }
}

/** 由 HTTP 状态码 + 响应体构造错误（请求层专用）。 */
export function normalizeHttpError(status: number, payload: unknown, traceId?: string): DisplayableError {
  if (status === 0) {
    return { kind: 'network', ...ERROR_COPY.network, status: 0 }
  }
  const base = normalizeError({ status, data: payload, traceId })
  return base
}

/** 整页边界文案：权限类走页面级固定文案，其余统一为「服务出错了」。 */
export function pageErrorCopy(error: DisplayableError): { title: string; description: string } {
  if (error.kind === 'unauthorized') return PAGE_COPY.unauthorized
  if (error.kind === 'forbidden') return PAGE_COPY.forbidden
  if (error.kind === 'notFound') return PAGE_COPY.notFound
  return PAGE_COPY.error
}

/** Toast 正文：标题 + 明确原因/说明，超长截断为 80 字。 */
export function displayText(error: DisplayableError): string {
  const body = error.detail ?? error.description
  if (!body || body === error.title) return error.title
  // 已经是「标题：说明」形态（重复归一）时不再叠加前缀
  if (body.startsWith(`${error.title}：`)) return truncate(body)
  return truncate(`${error.title}：${body}`)
}

/**
 * 把任意异常转成一句可直接上屏的中文文案。
 *
 * 用于存量 try/catch 直接把 `err.message` 传给 UI 的场景：
 * `formatError(err, '保存失败')` —— 中文业务原因会保留，英文/SQL/状态码会被丢弃并换成说明。
 */
export function formatError(error: unknown, fallback?: string): string {
  const display = normalizeError(error, fallback ? { fallbackTitle: fallback } : undefined)
  return displayText(display)
}

/** 是否属于「不该弹 Toast、应由页面渲染边界页」的权限类错误。 */
export function isBoundaryKind(kind: ErrorKind): boolean {
  return kind === 'unauthorized' || kind === 'forbidden' || kind === 'notFound'
}