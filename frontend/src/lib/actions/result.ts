import { unstable_rethrow } from 'next/navigation'
import { normalizeError } from '@/lib/errors'
import type { ActionError, ActionResult } from '@/types/action'

/**
 * 把任意异常转成可上屏的 Action 失败原因（中文，无 SQL/堆栈/错误码/英文原文）。
 */
export function toActionError(thrown: unknown): ActionError {
  const display = normalizeError(thrown)
  return {
    kind: display.kind,
    message: display.detail ?? display.description,
    ...(display.traceId ? { traceId: display.traceId } : {}),
    ...(display.status !== undefined ? { status: display.status } : {}),
    ...(display.fieldErrors ? { fieldErrors: display.fieldErrors } : {}),
  }
}

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data }
}

export function fail(error: unknown): ActionResult<never> {
  return { ok: false, error: toActionError(error) }
}

/**
 * Server Action 包装器：统一 try/catch，异常转失败回执。
 *
 * ⚠️ `redirect()` / `notFound()` 抛的是框架控制流异常，必须原样重抛，
 * 否则登录跳转、404 会被当成业务失败（`unstable_rethrow` 负责识别并重抛）。
 */
export async function withAction<T>(handler: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return ok(await handler())
  } catch (error) {
    unstable_rethrow(error)
    return fail(error)
  }
}