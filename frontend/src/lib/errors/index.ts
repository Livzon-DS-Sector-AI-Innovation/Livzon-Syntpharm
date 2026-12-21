/**
 * 统一错误语义层。
 *
 * 纯 TS：禁止在此目录引入 React / antd / DOM API ——
 * `app/error.tsx` 等 Next 边界渲染通道只能引用这里的纯函数与常量。
 */
export type {
  DisplayableError,
  ErrorKind,
  NormalizeOptions,
  NotifyOptions,
  RawErrorLike,
} from './types'

export {
  CONFLICT_DESCRIPTION,
  DATA_UNAVAILABLE_DESCRIPTION,
  DATA_UNAVAILABLE_TITLE,
  ERROR_COPY,
  PAGE_COPY,
  RETRY_LABEL,
  TECH_PATTERNS,
  TRACE_LABEL,
  copyOf,
  hasChinese,
  isUserReadable,
  kindFromStatus,
  sanitizeTraceId,
  truncate,
} from './copy'

export {
  displayText,
  formatError,
  isBoundaryKind,
  normalizeError,
  normalizeHttpError,
  pageErrorCopy,
} from './normalize'

export { AppError, isAppError } from './error'