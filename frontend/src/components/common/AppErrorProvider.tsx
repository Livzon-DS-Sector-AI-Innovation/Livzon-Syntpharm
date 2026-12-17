'use client'

import { App } from 'antd'
import { useEffect, useMemo, type ReactNode } from 'react'
import {
  TRACE_LABEL,
  displayText,
  isUserReadable,
  normalizeError,
  truncate,
  type DisplayableError,
  type NotifyOptions,
} from '@/lib/errors'
import { setGlobalErrorListener } from '@/lib/errors/notifier'

type AppApi = ReturnType<typeof App.useApp>
type MessageApi = AppApi['message']
type NotificationApi = AppApi['notification']
type MessageHandle = ReturnType<MessageApi['error']>

const DEFAULT_DURATION_MS = 4
const DEDUPE_WINDOW_MS = 3000
const DEDUPE_MAX_SIZE = 50

const NOOP_HANDLE = (() => undefined) as unknown as MessageHandle

/** 模块级去重表：同一错误 3 秒内只弹一次，多组件同时失败不刷屏。 */
const recent = new Map<string, number>()

function shouldSkip(key: string): boolean {
  const now = Date.now()
  const last = recent.get(key)
  if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return true
  if (recent.size >= DEDUPE_MAX_SIZE) {
    for (const [k, ts] of recent) {
      if (now - ts >= DEDUPE_WINDOW_MS) recent.delete(k)
    }
    if (recent.size >= DEDUPE_MAX_SIZE) recent.clear()
  }
  recent.set(key, now)
  return false
}

function traceLine(traceId?: string): string | undefined {
  return traceId ? `${TRACE_LABEL}：${traceId}` : undefined
}

function toNode(text: string, traceId?: string): ReactNode {
  const trace = traceLine(traceId)
  if (!trace) return text
  return (
    <span>
      {text}
      <br />
      <span style={{ fontSize: 'var(--fs-caption)', opacity: 0.75 }}>{trace}</span>
    </span>
  )
}

function withOverrides(error: DisplayableError, options?: NotifyOptions): DisplayableError {
  if (!options || (!options.title && !options.description)) return error
  return normalizeError(error, {
    fallbackTitle: options.title ?? error.title,
    fallbackDescription: options.description ?? error.description,
  })
}

function isMessageConfig(input: unknown): input is { content: unknown; duration?: number; key?: string } {
  return typeof input === 'object' && input !== null && 'content' in input
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * 统一轻提示入口。
 *
 * 返回的 `message` / `notification` 与 antd 原生 API 同名同参，但 `error` / `warning`
 * 会先经过语义层归一：英文原文、SQL、错误码、堆栈一律不会上屏，缺省时给中文说明。
 * 因此存量组件只需把 `App.useApp()` 换成 `useAppError()`，无需逐条改写调用。
 */
export function useAppError() {
  const app = App.useApp()
  const message = app.message
  const notification = app.notification

  return useMemo(() => {
    const notifyError = (input: unknown, options?: NotifyOptions): MessageHandle => {
      const duration = options?.duration ?? DEFAULT_DURATION_MS
      // 可读中文字符串 = 调用方已经拼好的成品文案（`formatError(...)` 结果、业务提示），
      // 必须原样展示。若再次归一会被当成「未知异常」，标题变成「操作失败」，
      // 上屏表现为「操作失败：删除失败」。英文 / SQL / 错误码字符串不满足可读性，
      // 仍走下面的归一兜底。
      if (typeof input === 'string' && isUserReadable(input)) {
        const text = truncate(input.trim())
        if (shouldSkip(options?.key ?? `text:${text}`)) return NOOP_HANDLE
        return message.error(toNode(text, options?.traceId), duration)
      }
      const display = withOverrides(normalizeError(input), options)
      const text = displayText(display)
      const traceId = options?.traceId ?? display.traceId
      if (shouldSkip(options?.key ?? `${display.kind}:${text}`)) return NOOP_HANDLE
      return message.error(toNode(text, traceId), duration)
    }

    const notifyWarning = (input: unknown, options?: NotifyOptions): MessageHandle => {
      // 业务提醒（如「请选择一条记录」）保持原样；非中文内容视为异常并归一
      if (typeof input === 'string' && isUserReadable(input)) {
        const duration = options?.duration ?? DEFAULT_DURATION_MS
        if (shouldSkip(options?.key ?? `warning:${input}`)) return NOOP_HANDLE
        return message.warning(input, duration)
      }
      return notifyError(input, options)
    }

    const notifySuccess = (input: unknown, options?: NotifyOptions): MessageHandle => {
      const text = typeof input === 'string' && isUserReadable(input) ? input : '操作成功'
      return message.success(text, options?.duration ?? DEFAULT_DURATION_MS)
    }

    const wrappedMessage = {
      ...message,
      error: (input: unknown, options?: number | NotifyOptions, _onClose?: () => void) => {
        if (isMessageConfig(input)) {
          return notifyError(input.content, { duration: input.duration, key: input.key })
        }
        return notifyError(input, typeof options === 'number' ? { duration: options } : options)
      },
      warning: (input: unknown, options?: number | NotifyOptions, _onClose?: () => void) => {
        if (isMessageConfig(input)) {
          return notifyWarning(input.content, { duration: input.duration, key: input.key })
        }
        return notifyWarning(input, typeof options === 'number' ? { duration: options } : options)
      },
      success: (input: unknown, duration?: number, _onClose?: () => void) => {
        if (isMessageConfig(input)) return notifySuccess(input.content, { duration: input.duration })
        return notifySuccess(input, { duration })
      },
    } as unknown as MessageApi

    const wrappedNotification = {
      ...notification,
      error: (args: unknown) => {
        const config = (typeof args === 'object' && args !== null ? args : { message: args }) as Record<
          string,
          unknown
        >
        const display = normalizeError(config)
        return notification.error({
          message: display.title,
          description: toNode(display.detail ?? display.description, display.traceId),
          ...(readNumber(config.duration) !== undefined ? { duration: readNumber(config.duration) } : {}),
          ...(typeof config.key === 'string' ? { key: config.key } : {}),
        })
      },
      warning: (args: unknown) => {
        const config = (typeof args === 'object' && args !== null ? args : { message: args }) as Record<
          string,
          unknown
        >
        const display = normalizeError(config)
        return notification.warning({
          message: display.title,
          description: toNode(display.detail ?? display.description, display.traceId),
          ...(readNumber(config.duration) !== undefined ? { duration: readNumber(config.duration) } : {}),
          ...(typeof config.key === 'string' ? { key: config.key } : {}),
        })
      },
    } as unknown as NotificationApi

    return {
      ...app,
      message: wrappedMessage,
      notification: wrappedNotification,
      showError: notifyError,
      showWarning: notifyWarning,
      showSuccess: notifySuccess,
    }
  }, [app, message, notification])
}

/**
 * 挂载在 antd `<App>` 内：注册 React Query 的全局错误出口。
 *
 * 未挂载时（极早期渲染/SSR）全局通知静默丢弃，不影响业务错误继续向上抛。
 */
export function AppErrorProvider({ children }: { children: ReactNode }) {
  const { showError } = useAppError()

  useEffect(() => setGlobalErrorListener((error) => showError(error)), [showError])

  return <>{children}</>
}