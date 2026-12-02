/**
 * 统一的 API 客户端工具
 * 提供增强的错误处理，避免 JSON 解析错误导致页面崩溃
 */

import { locateMenu } from '@/lib/menu/locate'

export class ApiError extends Error {
  constructor(
    public status: number,
    public statusText: string,
    public message: string,
    public data?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/**
 * Get auth token from cookies (client-side)
 */
export function getAuthToken(): string | null {
  if (typeof document === 'undefined') return null
  const cookies = document.cookie.split(';')
  for (const cookie of cookies) {
    const [name, value] = cookie.trim().split('=')
    if (name === 'auth_token') {
      return value
    }
  }
  return null
}

/**
 * 会话过期统一处理：记住当前地址再跳登录页，登录成功后由落地页跳回。
 * 抽出来给 XHR 上传通道复用（fetchApi 与上传必须共用一套跳转逻辑，避免两处漂移）。
 */
export function redirectToLogin(): void {
  if (typeof window === 'undefined') return
  const target = `${window.location.pathname}${window.location.search}`
  if (target.startsWith('/login')) return
  // SameSite=Lax 防跨站携带；Secure 只在 https 下加，避免本地 http 开发时 cookie 写不进去
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `login_redirect=${encodeURIComponent(target)}; path=/; max-age=600; SameSite=Lax${secure}`
  window.location.href = '/login'
}

/**
 * 来源页面上下文头：当前页面路由 + 「模块 / 功能栏」名称快照。
 *
 * 供操作记录标注来源页面使用，仅供展示与筛选，不参与鉴权。
 * 中文名必须 encodeURIComponent（HTTP header 只允许 latin-1）。
 */
function getClientContextHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  const route = window.location.pathname
  if (!route) return {}

  const contextHeaders: Record<string, string> = { 'X-Client-Route': encodeURIComponent(route) }
  const location = locateMenu(route)
  if (location) {
    contextHeaders['X-Client-Page'] = encodeURIComponent(location.pageLabel)
  }
  return contextHeaders
}

/**
 * 增强的 fetch 函数
 * - 检查 HTTP 状态码
 * - 检查 Content-Type
 * - 统一错误格式
 * - 避免 JSON 解析错误
 */
export async function fetchApi<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  let response: Response

  // Get auth token from cookies
  const authToken = getAuthToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {}),
    ...getClientContextHeaders(),
    ...(options?.headers as Record<string, string> || {}),
  }

  try {
    response = await fetch(url, {
      ...options,
      headers,
    })
  } catch (error) {
    // 网络错误
    console.error('[API] Network error:', url, error)
    throw new ApiError(0, 'Network Error', '网络连接失败，请检查网络')
  }

  // 检查 HTTP 状态码
  if (!response.ok) {
    const errorMessages: Record<number, string> = {
      400: '请求参数错误',
      401: '未授权，请重新登录',
      403: '当前用户权限不足',
      404: '请求的资源不存在',
      408: '请求超时',
      500: '服务器内部错误',
      502: '网关错误',
      503: '服务不可用',
      504: '网关超时',
    }

    const message = errorMessages[response.status] || `请求失败: ${response.status}`

    // 401：会话过期 → 记住当前地址并带去登录页，登录成功后由落地页跳回
    if (response.status === 401) redirectToLogin()

    // 尝试解析错误响应（可能是 JSON 格式的错误信息）
    let errorData: unknown = null
    const contentType = response.headers.get('content-type')
    
    if (contentType?.includes('application/json')) {
      try {
        errorData = await response.json()
      } catch {
        // 忽略 JSON 解析错误
      }
    }

    console.error('[API] HTTP error:', url, response.status, errorData)
    // 后端业务异常（AppException）会把具体原因放在 detail / message 里，
    // 优先透出给用户，避免统一退化成「请求参数错误」这类泛化文案
    const serverMessage = (() => {
      if (!errorData || typeof errorData !== 'object') return undefined
      const detail = (errorData as { detail?: unknown }).detail
      if (typeof detail === 'string' && detail.trim()) return detail
      const msg = (errorData as { message?: unknown }).message
      if (typeof msg === 'string' && msg.trim()) return msg
      return undefined
    })()
    throw new ApiError(response.status, response.statusText, serverMessage || message, errorData)
  }

  // 检查 Content-Type
  const contentType = response.headers.get('content-type')
  
  // 如果是 JSON 响应，解析并返回
  if (contentType?.includes('application/json')) {
    try {
      return await response.json()
    } catch (error) {
      console.error('[API] JSON parse error:', url, error)
      throw new ApiError(
        response.status,
        response.statusText,
        '响应格式错误：无法解析 JSON'
      )
    }
  }

  // 如果是空响应（204 No Content）
  if (response.status === 204 || !contentType) {
    return {} as T
  }

  // 其他类型的响应（text/html 等）
  console.warn('[API] Unexpected content type:', contentType, url)
  throw new ApiError(
    response.status,
    response.statusText,
    `响应格式错误：期望 JSON，实际为 ${contentType}`
  )
}

/**
 * 安全的 JSON 解析
 * 避免 JSON.parse 抛出 SyntaxError
 */
export function safeJsonParse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

export async function apiGet<T>(url: string, options?: RequestInit): Promise<T> {
  const json = await fetchApi<{ code: number; data: T; message?: string; meta?: unknown }>(url, { ...options, method: 'GET' })
  return json.data
}

export async function apiGetWithMeta<
  T,
  M = { page?: number; page_size?: number; total?: number },
>(url: string, options?: RequestInit): Promise<{ data: T; meta: M }> {
  const json = await fetchApi<{ code: number; data: T; message?: string; meta?: M }>(url, {
    ...options,
    method: 'GET',
  })
  return { data: json.data, meta: (json.meta ?? {}) as M }
}

/**
 * 统一的上传入口（multipart/form-data）。
 *
 * 不能复用 fetchApi：它会强制 `Content-Type: application/json`，
 * 覆盖掉浏览器为 FormData 自动生成的 boundary，导致后端解析失败。
 * 401 与会话过期跳转逻辑与 fetchApi 保持一致。
 */
export async function apiUpload<T>(url: string, formData: FormData): Promise<T> {
  const authToken = getAuthToken()
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      body: formData,
      cache: 'no-store',
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...getClientContextHeaders(),
      },
    })
  } catch (error) {
    console.error('[API] Upload network error:', url, error)
    throw new ApiError(0, 'Network Error', '网络连接失败，请检查网络')
  }

  if (!response.ok) {
    if (response.status === 401) redirectToLogin()
    let errorData: unknown = null
    try {
      errorData = await response.json()
    } catch {
      // 非 JSON 错误体：保留状态码兜底文案
    }
    const serverMessage = (() => {
      if (!errorData || typeof errorData !== 'object') return undefined
      const detail = (errorData as { detail?: unknown }).detail
      if (typeof detail === 'string' && detail.trim()) return detail
      const msg = (errorData as { message?: unknown }).message
      if (typeof msg === 'string' && msg.trim()) return msg
      return undefined
    })()
    throw new ApiError(response.status, response.statusText, serverMessage || `上传失败: ${response.status}`, errorData)
  }

  const body = (await response.json()) as { data?: T }
  return (body.data ?? ({} as T)) as T
}

export async function apiFetchPaginated<T>(
  url: string,
  options?: RequestInit,
): Promise<{ items: T[]; total: number; page: number; page_size: number }> {
  const result = await fetchApi<{ code: number; data: T[]; message?: string; meta?: { page?: number; page_size?: number; total?: number } }>(url, options)
  return {
    items: result.data || [],
    total: result.meta?.total || 0,
    page: result.meta?.page || 1,
    page_size: result.meta?.page_size || 20,
  }
}
