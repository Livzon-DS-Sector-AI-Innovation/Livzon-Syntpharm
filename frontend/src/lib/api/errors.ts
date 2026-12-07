import { AppError, ERROR_COPY, normalizeError, type DisplayableError } from '@/lib/errors'

/**
 * 403（权限不足）的语义化错误。
 *
 * 展示规则：不把「请求失败: 403」这类技术文案抛给用户，
 * 统一由 `AppError.display` 提供中文标题与说明。
 */
export class PermissionDeniedError extends AppError {
  /**
   * @param input 已归一结果（优先，保留 traceId）/ 后端中文说明 / 空（用默认文案）
   */
  constructor(input?: DisplayableError | string) {
    const display: DisplayableError =
      typeof input === 'object' && input !== null
        ? { ...input, kind: 'forbidden', status: 403 }
        : typeof input === 'string' && input.trim()
          ? normalizeError(
              { kind: 'forbidden', message: input.trim() },
              { fallbackTitle: ERROR_COPY.forbidden.title },
            )
          : { kind: 'forbidden', ...ERROR_COPY.forbidden, status: 403 }
    super(display)
    this.name = 'PermissionDeniedError'
  }
}

export function isPermissionDeniedError(error: unknown): error is PermissionDeniedError {
  if (error instanceof PermissionDeniedError) return true
  const record = error as { status?: number; kind?: string } | null
  return record?.status === 403 || record?.kind === 'forbidden'
}