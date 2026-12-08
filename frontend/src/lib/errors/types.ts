/**
 * 统一错误语义类型。
 *
 * 纯 TS，不依赖 React / DOM：
 * - 客户端组件（Toast、区块降级、整页边界）引用；
 * - Next 的边界渲染通道（`app/error.tsx`、`global-error.tsx`）也能安全引用，
 *   那里不能渲染 antd 组件，只能共享纯函数与常量。
 */

/** 固定 10 类错误。展示层按此选择文案与图标，不再各自拼字符串。 */
export type ErrorKind =
  | 'network'
  | 'unauthorized'
  | 'forbidden'
  | 'notFound'
  | 'conflict'
  | 'validation'
  | 'timeout'
  | 'rateLimit'
  | 'server'
  | 'unknown'

/**
 * 可直接上屏的错误。
 *
 * 约束：`title` 与 `description` 必须为中文；`detail` 仅在通过中文可读性校验时存在；
 * 原始状态码、SQL、堆栈、英文报错一律不得进入这些字段。
 */
export interface DisplayableError {
  kind: ErrorKind
  /** 一句话说明「发生了什么」 */
  title: string
  /** 一句话说明「下一步怎么办」 */
  description: string
  /** 后端返回的可读业务原因（中文），没有则为 undefined */
  detail?: string
  /** 错误编号（后端 X-Request-ID 或 Next digest），8–36 位安全字符 */
  traceId?: string
  /** 仅供内部判断，不上屏 */
  status?: number
  /** 字段级校验错误（字段名 → 中文说明） */
  fieldErrors?: Record<string, string>
}

/** 归一入口的兜底文案覆盖，用于「保存失败」「加载失败」这类场景化标题。 */
export interface NormalizeOptions {
  fallbackTitle?: string
  fallbackDescription?: string
}

/** 后端统一信封 / 前端 ApiError 的结构化字段。 */
export interface RawErrorLike {
  status?: unknown
  statusText?: unknown
  code?: unknown
  message?: unknown
  detail?: unknown
  request_id?: unknown
  traceId?: unknown
  data?: unknown
}

/** Toast 展示选项。 */
export interface NotifyOptions {
  /** 覆盖标题（如「保存失败」），仍受中文可读性约束 */
  title?: string
  /** 覆盖说明 */
  description?: string
  /** 去重键，默认由 kind + 文案生成 */
  key?: string
  /** 展示时长，默认 4 秒 */
  duration?: number
  /** 自定义错误编号（默认取 DisplayableError.traceId） */
  traceId?: string
}