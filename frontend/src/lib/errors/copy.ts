import type { ErrorKind } from './types'

/**
 * 全站唯一错误文案来源。
 *
 * 规则：用户可见文案只能是中文，且必须回答两件事——「发生了什么」「下一步怎么办」。
 * 任何状态码、错误码、英文原文都不得出现在这里，也不得由调用方拼接后绕过本表。
 */

export interface ErrorCopy {
  title: string
  description: string
}

/** 十类错误的固定文案。 */
export const ERROR_COPY: Record<ErrorKind, ErrorCopy> = {
  network: {
    title: '网络连接失败',
    description: '请检查网络后重试；若持续失败，请联系管理员。',
  },
  unauthorized: {
    title: '登录已过期',
    description: '为保护数据安全，请重新登录后继续。',
  },
  forbidden: {
    title: '当前用户权限不足',
    description: '请联系管理员为你的账号分配相应权限。',
  },
  notFound: {
    title: '数据不存在或已被删除',
    description: '可能已被他人删除，请刷新列表后重试。',
  },
  conflict: {
    // 409 既可能是「已存在」，也可能是「当前状态不允许此操作」（如组织架构同步进行中），
    // 标题必须取通用措辞，否则与后端返回的业务原因（detail）拼在一起会自相矛盾。
    title: '数据冲突，无法保存',
    description: '该记录可能已存在，或当前状态不允许此操作，请刷新后重试。',
  },
  validation: {
    title: '提交内容有误',
    description: '请检查必填项与格式后重新提交。',
  },
  timeout: {
    title: '请求超时',
    description: '服务响应较慢，请稍后重试。',
  },
  rateLimit: {
    title: '操作过于频繁',
    description: '请稍候片刻再试。',
  },
  server: {
    title: '服务暂时异常',
    description: '请稍后重试；若反复出现，请联系管理员。',
  },
  unknown: {
    title: '操作失败',
    description: '请稍后重试；若反复出现，请联系管理员。',
  },
}

/** 整页边界专用文案（保留既有措辞，避免用户与端到端用例的认知漂移）。 */
export const PAGE_COPY = {
  unauthorized: {
    title: '登录已过期',
    description: '为保护数据安全，请重新登录后继续。',
  },
  forbidden: {
    title: '当前用户权限不足',
    description: '请联系管理员为你的账号分配相应权限。',
  },
  notFound: {
    title: '页面不存在',
    description: '若你是从菜单点进来的，可能是该菜单的跳转路径配置有误。',
  },
  error: {
    title: '服务出错了',
    description: '可重试或返回首页；若反复出现，请把错误编号发给管理员。',
  },
  maintenance: {
    title: '系统维护中',
    description: '系统正在升级维护，请稍后再试。',
  },
} as const

/** 区块降级文案。`DATA_UNAVAILABLE_TITLE` 被端到端用例断言，不得修改。 */
export const DATA_UNAVAILABLE_TITLE = '数据暂时不可用'
export const DATA_UNAVAILABLE_DESCRIPTION = '请稍后重试；若反复出现，请联系管理员。'
export const RETRY_LABEL = '重试'
export const TRACE_LABEL = '错误编号'

/** 后端 409 可能既表示重复，也表示状态冲突；文案取更通用的冲突说明。 */
export const CONFLICT_DESCRIPTION = '该记录已存在或当前状态不允许此操作，请刷新后重试。'

export function copyOf(kind: ErrorKind): ErrorCopy {
  return ERROR_COPY[kind]
}

/** 按 HTTP 状态码归类。未识别的 4xx 归为「提交内容有误」，5xx 归为「服务暂时异常」。 */
export function kindFromStatus(status?: number): ErrorKind {
  if (!status) return 'unknown'
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'notFound'
  if (status === 409) return 'conflict'
  if (status === 422) return 'validation'
  if (status === 408) return 'timeout'
  if (status === 429) return 'rateLimit'
  if (status >= 500) return 'server'
  if (status >= 400) return 'validation'
  return 'unknown'
}

/**
 * 技术内容特征表：命中即判定「不可直接展示」。
 *
 * 覆盖后端可能透出的四类脏数据：
 *   1. 数据库异常（SQL 关键字、约束名、`duplicate key`）；
 *   2. 运行时异常（堆栈、`Traceback`、类名调用栈、文件路径 + 行号）；
 *   3. 错误码（`ERR_*`、`E_*`、全大写常量、UUID、长哈希）；
 *   4. 裸状态码（`HTTP 500`、`请求失败: 500`）。
 */
export const TECH_PATTERNS: readonly RegExp[] = [
  // SQL 语句与数据库异常
  /\b(select|insert\s+into|update\s+\w+\s+set|delete\s+from|alter\s+table|drop\s+table|create\s+table|truncate)\b/i,
  /\b(duplicate key|unique constraint|foreign key|check constraint|violates|not null constraint|null value in column)\b/i,
  /\bviolates\b/i,
  // 运行时异常与堆栈
  /\btraceback\b/i,
  /\bat\s+[\w$.<>]+\s*\(/,
  /\b(error|exception)\s*:/i,
  // 绝对路径与「文件:行号」
  /\/(?:home|app|usr|var|opt|srv|tmp|root)\//,
  /\b[\w.-]+\.(?:py|ts|tsx|js|jsx|java|go|sql|yaml|yml):\d+/i,
  // 错误码 / UUID / 长哈希
  /\b(?:ERR|ERROR|E)[-_][A-Z0-9_]{3,}\b/,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  /\b[0-9a-f]{24,}\b/i,
  // 裸状态码 / 框架文案
  /^http\s*\d{3}\b/i,
  /^请求失败[:：]\s*\d{3}/,
  /^\d{3}\s*(bad request|unauthorized|forbidden|not found|internal server error|gateway)/i,
  /\b(bad request|internal server error|service unavailable|gateway timeout)\b/i,
  // 纯英文技术片段（全大写常量 / 下划线命名）
  /^[A-Z][A-Z0-9_]{4,}$/,
]

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/

/** 是否包含中日韩字符。 */
export function hasChinese(text: string): boolean {
  return CJK_RE.test(text)
}

/**
 * 是否可直接展示给用户。
 *
 * 判定为「可展示」必须同时满足：含中文、长度合理、不含任何技术特征。
 * 纯英文（即使语义友好）一律不展示——用户看不懂，且可能是后端字段名或异常原文。
 */
export function isUserReadable(text: unknown): text is string {
  if (typeof text !== 'string') return false
  const value = text.trim()
  if (value.length < 2 || value.length > 200) return false
  if (!hasChinese(value)) return false
  if (TECH_PATTERNS.some((pattern) => pattern.test(value))) return false
  return true
}

/** 错误编号：只接受 8–36 位字母数字与连字符，避免把脏值当编号上屏。 */
export function sanitizeTraceId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!/^[A-Za-z0-9-]{8,36}$/.test(trimmed)) return undefined
  return trimmed
}

/** 超出长度截断，用于 Toast 单行展示。 */
export function truncate(text: string, max = 80): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}