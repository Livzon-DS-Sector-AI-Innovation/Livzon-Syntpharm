/**
 * API 响应信封（`{code, data, message, meta}`）的统一解包工具。
 *
 * 放在 `lib/api/` 顶层而不是 `server/` 下，是因为 Server Action 的返回值同样带信封，
 * Client Component 需要解包却无法导入 `server/base.ts`（它会拉入 `next/headers`）。
 * `server/base.ts` 从这里再导出，保持既有导入路径不变。
 */

export interface ResponseEnvelope<T> {
  code: number
  data?: T | null
  message?: string
  meta?: { total?: number; page?: number; page_size?: number } & Record<string, unknown>
}

/** 取信封里的 `data`。调用点禁止再手写 `.data` 访问。 */
export function unwrapResponse<T>(raw: { code: number; data?: T | null; message?: string; meta?: unknown }): T {
  return raw.data as T
}

/** 列表接口：取 `data` 与分页 `meta`，缺省值与原调用点保持一致。 */
export function unwrapPaginated<T>(raw: {
  code: number
  data?: T[] | null
  message?: string
  meta?: { total?: number; page?: number; page_size?: number } | null
}): { items: T[]; total: number; page: number; page_size: number } {
  return {
    items: unwrapResponse<T[]>(raw) ?? [],
    total: raw.meta?.total ?? 0,
    page: raw.meta?.page ?? 1,
    page_size: raw.meta?.page_size ?? 20,
  }
}
