import { http, HttpResponse, type HttpHandler } from 'msw'
import type { paths } from '@/types/generated/schema'

type JsonContent<C> =
  C extends { 'application/json; charset=utf-8': infer R }
    ? R
    : C extends { 'application/json': infer R }
      ? R
      : never

export type GetResponse200<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: infer C } } }
}
  ? JsonContent<C>
  : never

export type PostResponse200<P extends keyof paths> = paths[P] extends {
  post: { responses: { 200: { content: infer C } } }
}
  ? JsonContent<C>
  : paths[P] extends {
        post: { responses: { 201: { content: infer C } } }
      }
    ? JsonContent<C>
    : never

export type PutResponse200<P extends keyof paths> = paths[P] extends {
  put: { responses: { 200: { content: infer C } } }
}
  ? JsonContent<C>
  : never

export interface CapturedRequest {
  method: string
  pathname: string
  searchParams: URLSearchParams
  /** 写操作（POST/PUT）的 JSON 请求体，便于断言提交字段 */
  body?: Record<string, unknown>
}

export interface RequestRecorder {
  requests: CapturedRequest[]
  byPath: (pathname: string) => CapturedRequest[]
  clear: () => void
}

export function createRequestRecorder(): RequestRecorder {
  const requests: CapturedRequest[] = []
  return {
    requests,
    byPath: (pathname: string) => requests.filter((r) => r.pathname === pathname),
    clear: () => {
      requests.length = 0
    },
  }
}

export interface TypedResolverContext {
  url: URL
  params: Record<string, string | readonly string[] | undefined>
  request: Request
}

/**
 * 安全读取 JSON 请求体（通过 `request.clone()`，不消费原 `request` 的一次性流）。
 *
 * 写操作 handler 需要先捕获请求体供 recorder 断言提交字段，resolver 里又可能自己
 * 读一次 `request.json()` / `request.formData()`；对非 JSON（如 multipart/form-data
 * 文件上传）跳过读取，避免破坏或阻塞流。
 */
async function tryReadJsonBody(request: Request): Promise<Record<string, unknown> | undefined> {
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType && !contentType.includes('application/json') && !contentType.includes('text/plain')) {
    return undefined
  }
  try {
    const rawBody = await request.clone().text()
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : undefined
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

function toMswPath(openApiPath: string): string {
  // OpenAPI `/api/v1/energy/devices/{config_id}` -> MSW `*/api/v1/energy/devices/:config_id`
  // 去掉尾部斜杠以兼容 FastAPI 路由注册带 `/` 而前端请求不带 `/` 的常见写法
  const normalized = openApiPath.length > 1 ? openApiPath.replace(/\/+$/, '') : openApiPath
  return `*${normalized.replace(/\{([^}]+)\}/g, ':$1')}`
}

/**
 * 基于 Generated Types（`@/types/generated/schema`）构造类型化 GET MSW handler。
 * 后端路径改名或响应信封字段变更时，`pnpm typecheck` 会直接编译失败。
 */
export function mockTypedGet<P extends keyof paths>(
  path: P,
  resolver: (ctx: TypedResolverContext) => GetResponse200<P> | Promise<GetResponse200<P>>,
  recorder?: RequestRecorder,
): HttpHandler {
  return http.get(toMswPath(String(path)), async ({ request, params }) => {
    const url = new URL(request.url)
    recorder?.requests.push({
      method: request.method,
      pathname: url.pathname,
      searchParams: url.searchParams,
    })
    const body = await resolver({ url, params, request })
    return HttpResponse.json(body as Record<string, unknown>, {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  })
}

export function mockTypedPost<P extends keyof paths>(
  path: P,
  resolver: (ctx: TypedResolverContext) => PostResponse200<P> | Promise<PostResponse200<P>>,
  recorder?: RequestRecorder,
  status = 200,
): HttpHandler {
  return http.post(toMswPath(String(path)), async ({ request, params }) => {
    const url = new URL(request.url)
    const parsedBody = await tryReadJsonBody(request)
    recorder?.requests.push({
      method: request.method,
      pathname: url.pathname,
      searchParams: url.searchParams,
      body: parsedBody,
    })
    const body = await resolver({ url, params, request })
    return HttpResponse.json(body as Record<string, unknown>, {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  })
}

export function mockTypedPut<P extends keyof paths>(
  path: P,
  resolver: (ctx: TypedResolverContext) => PutResponse200<P> | Promise<PutResponse200<P>>,
  recorder?: RequestRecorder,
  status = 200,
): HttpHandler {
  return http.put(toMswPath(String(path)), async ({ request, params }) => {
    const url = new URL(request.url)
    const parsedBody = await tryReadJsonBody(request)
    recorder?.requests.push({
      method: request.method,
      pathname: url.pathname,
      searchParams: url.searchParams,
      body: parsedBody,
    })
    const body = await resolver({ url, params, request })
    return HttpResponse.json(body as Record<string, unknown>, {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  })
}

/** 构造指定 HTTP 错误状态响应，用于断言页面错误态/降级态。 */
export function mockHttpError<P extends keyof paths>(
  path: P,
  status: number,
  body: Record<string, unknown> = { code: status, message: '服务暂不可用', detail: '服务暂不可用' },
  method: 'get' | 'post' = 'get',
  recorder?: RequestRecorder,
): HttpHandler {
  const handlerFactory = method === 'post' ? http.post : http.get
  return handlerFactory(toMswPath(String(path)), ({ request }) => {
    const url = new URL(request.url)
    recorder?.requests.push({
      method: request.method,
      pathname: url.pathname,
      searchParams: url.searchParams,
    })
    return HttpResponse.json(body, {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  })
}
