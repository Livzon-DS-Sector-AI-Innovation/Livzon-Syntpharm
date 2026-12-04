import { PermissionDeniedError } from '@/lib/api/errors'
import {
  AppError,
  displayText,
  normalizeError,
  normalizeHttpError,
  sanitizeTraceId,
} from '@/lib/errors'
import { locateMenu } from '@/lib/menu/locate'

export function getApiBaseUrl(): string {
  if (process.env.API_BASE_URL) {
    return process.env.API_BASE_URL
  }
  
  throw new Error(
    'API_BASE_URL environment variable is not set. ' +
    'Please set it to the backend API base URL (e.g., http://localhost:8000 for development).'
  )
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { cookies } = await import('next/headers')
    const cookieStore = await cookies()
    const authCookie = cookieStore.get('auth_token')
    if (authCookie?.value) {
      return { Authorization: `Bearer ${authCookie.value}` }
    }
  } catch {
    // Not in a request context
  }
  return {}
}

function stripQuery(pathname: string): string {
  const cut = pathname.search(/[?#]/)
  return cut >= 0 ? pathname.slice(0, cut) : pathname
}

/**
 * 解析当前页面路由：优先取 `proxy.ts` 注入的 `x-client-route`，
 * 缺失时退回 `Referer` 的 pathname（同源请求默认带完整 Referer）。
 */
function resolveClientRoute(injected: string | null, referer: string | null): string | null {
  if (injected && injected.startsWith('/')) return stripQuery(injected)
  if (!referer) return null
  try {
    const url = new URL(referer)
    if (url.host && url.pathname) return stripQuery(url.pathname)
    return null
  } catch {
    return null
  }
}

/**
 * 来源页面上下文头：页面路由 + 「模块 / 功能栏」名称快照。
 *
 * 操作记录据此标注「这个操作发生在哪个板块的哪个功能栏」。中文名必须
 * `encodeURIComponent`（HTTP header 只允许 latin-1），后端负责 unquote。
 * 仅供展示与筛选，不参与鉴权；拿不到上下文时返回空对象，不影响业务请求。
 */
async function getClientContextHeaders(): Promise<Record<string, string>> {
  try {
    const { headers } = await import('next/headers')
    const headerStore = await headers()
    const route = resolveClientRoute(headerStore.get('x-client-route'), headerStore.get('referer'))
    if (!route) return {}

    const contextHeaders: Record<string, string> = { 'X-Client-Route': encodeURIComponent(route) }
    const location = locateMenu(route)
    if (location) {
      contextHeaders['X-Client-Page'] = encodeURIComponent(location.pageLabel)
    }
    return contextHeaders
  } catch {
    // Not in a request context（构建期预渲染、脚本调用等）
    return {}
  }
}

async function fetchWithRetry(url: string, options: RequestInit, maxRetries = 2): Promise<Response> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fetch(url, options)
    } catch (error) {
      if (attempt === maxRetries) throw error
      await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)))
    }
  }
  throw new Error('unreachable')
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- apiFetch is used by 755+ call sites; changing default from any to unknown would require updating all call sites with explicit type parameters or assertions
export async function apiFetch<T = any>(url: string, options?: RequestInit): Promise<T> {
  const authHeaders = await getAuthHeaders()
  const clientContextHeaders = await getClientContextHeaders()

  // 当 body 是 FormData 时，不设置 Content-Type，让浏览器自动设置 multipart/form-data
  const isFormData = options?.body instanceof FormData || 
    (options?.body && typeof FormData !== 'undefined' && options?.body.constructor?.name === 'FormData')
  const response = await fetchWithRetry(url.startsWith('http') ? url : `${getApiBaseUrl()}${url}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...authHeaders,
      ...clientContextHeaders,
      ...options?.headers,
    },
    cache: options?.cache ?? 'no-store',
  })
  if (!response.ok) {
    let errorPayload: unknown = null
    try {
      errorPayload = await response.json()
    } catch {
      // 非 JSON 响应：由状态码映射兜底
    }
    console.error('[API:server] HTTP error:', response.status, url, errorPayload)
    // 后端 message / detail 只有通过中文可读性校验才会展示，技术原文一律丢弃
    const traceId = sanitizeTraceId(response.headers.get('x-request-id'))
    const display = normalizeHttpError(response.status, errorPayload, traceId)
    // 403 单独语义化：页面守卫据此渲染「权限不足」边界页
    if (response.status === 403) {
      throw new PermissionDeniedError(display)
    }
    throw new AppError(display)
  }
  // 204 No Content（如软删除接口）或空响应体：没有 JSON 可解析，直接返回 null。
  // 否则 response.json() 会抛 "Unexpected end of JSON input"，调用方误报「操作失败」，
  // 而数据其实已经删除成功。
  if (response.status === 204) return null as T
  const text = await response.text()
  if (!text) return null as T
  return JSON.parse(text) as T
}

/**
 * 在 `apiFetch` 基础上直接返回信封里的 `data`。
 * 需要响应的业务数据、又不想在每个调用点重复 `.data` 解包时使用。
 */
export async function apiFetchData<T>(url: string, options?: RequestInit): Promise<T> {
  const result = await apiFetch<T>(url, options)
  if (result && typeof result === 'object' && 'data' in (result as Record<string, unknown>)) {
    return (result as unknown as { data: T }).data
  }
  return result
}

export async function apiFetchRaw(url: string, options?: RequestInit): Promise<Response> {
  const authHeaders = await getAuthHeaders()
  const clientContextHeaders = await getClientContextHeaders()

  // 当 body 是 FormData 时，不设置 Content-Type，让浏览器自动设置 multipart/form-data
  const isFormData = options?.body instanceof FormData || 
    (options?.body && typeof FormData !== 'undefined' && options?.body.constructor?.name === 'FormData')
  const response = await fetch(url.startsWith('http') ? url : `${getApiBaseUrl()}${url}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...authHeaders,
      ...clientContextHeaders,
      ...options?.headers,
    },
    cache: options?.cache ?? 'no-store',
  })
  if (!response.ok) {
    // 响应体可能是 HTML/纯文本，一律不展示；仅保留状态码归类的可读文案
    console.error('[API:server] raw HTTP error:', response.status, url)
    const traceId = sanitizeTraceId(response.headers.get('x-request-id'))
    throw new AppError(normalizeHttpError(response.status, null, traceId))
  }
  return response
}

export async function safeApiFetch<T>(
  endpoint: string,
  options?: RequestInit,
): Promise<{ code: number; message: string; data: T; meta?: { page?: number; page_size?: number; total?: number } }> {
  const authHeaders = await getAuthHeaders()
  const clientContextHeaders = await getClientContextHeaders()

  let response: Response
  try {
    response = await fetchWithRetry(`${getApiBaseUrl()}${endpoint}`, {
      ...options,
      headers: {
        ...authHeaders,
        ...clientContextHeaders,
        ...options?.headers,
      },
    })
  } catch {
    return {
      code: -1,
      message: displayText(normalizeError({ status: 0 })),
      data: null as unknown as T,
    }
  }

  if (!response.ok) {
    let errorPayload: unknown = null
    try {
      errorPayload = await response.json()
    } catch {
      // 非 JSON 响应体：由状态码映射兜底
    }
    const traceId = sanitizeTraceId(response.headers.get('x-request-id'))
    const display = normalizeHttpError(response.status, errorPayload, traceId)
    return { code: response.status, message: displayText(display), data: null as unknown as T }
  }

  try {
    return await response.json()
  } catch {
    return {
      code: -1,
      message: displayText(
        normalizeError(null, {
          fallbackTitle: '服务响应异常',
          fallbackDescription: '返回的数据无法识别，请稍后重试；若持续出现，请联系管理员。',
        }),
      ),
      data: null as unknown as T,
    }
  }
}

export async function apiFetchPaginated<T>(
  endpoint: string,
  options?: RequestInit,
): Promise<{ items: T[]; total: number; page: number; page_size: number }> {
  const result = await apiFetch<{ code: number; data: T[]; message?: string; meta?: { page?: number; page_size?: number; total?: number } }>(endpoint, options)
  return {
    items: unwrapResponse(result),
    total: result.meta?.total || 0,
    page: result.meta?.page || 1,
    page_size: result.meta?.page_size || 20,
  }
}

/**
 * Extract the `data` payload from a wrapped API response envelope.
 * All server-side API responses follow the shape `{code, data, message, meta}`.
 * Use this helper instead of ad-hoc `.data` access at call sites.
 */
export function unwrapResponse<T>(raw: { code: number; data?: T | null; message?: string; meta?: unknown }): T {
  return raw.data as T
}

export function buildQueryString(params: Record<string, unknown>): string {
  const searchParams = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value))
    }
  })
  const qs = searchParams.toString()
  return qs ? `?${qs}` : ''
}
