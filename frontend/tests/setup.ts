import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { useSyncExternalStore } from 'react'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { server } from './mocks/server'

// 并行跑全量 Ant Design / React Query 套件时，CI 双核环境首屏渲染偶发超过默认 1s；
// 提高异步断言上限不影响通过用例耗时，可避免并行压力下的偶发超时。
configure({ asyncUtilTimeout: 5000 })

// 让服务端 API（${API_BASE_URL}/api/v1/...）与客户端相对路径（/api/v1/...）
// 汇聚到同一 origin，全部经由唯一的 MSW fetch 接缝拦截。
process.env.API_BASE_URL = 'http://localhost:3000'

// ── Next.js 运行时上下文垫片（仅框架原语，严禁 mock 自有业务/API 模块） ──

const testCookies = new Map<string, string>([['auth_token', 'test-auth-token']])
let testPathname = '/'
let testParams: Record<string, string> = {}

// ── URL 变更订阅 ──
// Next App Router 的 `useSearchParams` 会跟随 `history.replaceState` / `pushState` 同步；
// 静态 mock 会让「筛选条件回链 URL」的组件读不到自己刚写入的参数
// （例如列表页回车搜索：输入框改了，但 filters 仍是旧值）。
// 这里用极简外部 store 复刻「URL 变化 → 订阅者重渲染」这一条链路。
const urlListeners = new Set<() => void>()
let urlSnapshot = ''

function readUrlSnapshot(): string {
  if (typeof window === 'undefined') return ''
  return `${window.location.pathname}?${window.location.search}`
}

function notifyUrlListeners(): void {
  const next = readUrlSnapshot()
  if (next === urlSnapshot) return
  urlSnapshot = next
  urlListeners.forEach((listener) => listener())
}

function subscribeUrl(listener: () => void): () => void {
  urlListeners.add(listener)
  return () => {
    urlListeners.delete(listener)
  }
}

if (typeof window !== 'undefined') {
  const originalReplaceState = window.history.replaceState.bind(window.history)
  const originalPushState = window.history.pushState.bind(window.history)
  window.history.replaceState = (...args: Parameters<History['replaceState']>) => {
    originalReplaceState(...args)
    notifyUrlListeners()
  }
  window.history.pushState = (...args: Parameters<History['pushState']>) => {
    originalPushState(...args)
    notifyUrlListeners()
  }
  window.addEventListener('popstate', notifyUrlListeners)
}

export function setTestCookie(name: string, value: string | null): void {
  if (value === null) {
    testCookies.delete(name)
  } else {
    testCookies.set(name, value)
  }
}

export function setTestNavigation(options: {
  pathname?: string
  search?: string
  params?: Record<string, string>
}): void {
  if (options.pathname !== undefined) testPathname = options.pathname
  if (options.params !== undefined) testParams = { ...options.params }
  // 同步到地址栏：`useSearchParams` 以 window.location 为唯一来源，
  // 不同步的话「首屏带筛选参数」的用例会读不到参数。
  if (typeof window !== 'undefined') {
    const query = options.search ?? window.location.search.replace(/^\?/, '')
    const pathname = options.pathname ?? window.location.pathname
    window.history.replaceState(null, '', `${pathname}${query ? `?${query}` : ''}`)
    urlSnapshot = readUrlSnapshot()
  }
}

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = testCookies.get(name)
      return value !== undefined ? { name, value } : undefined
    },
    set: (name: string, value: string) => {
      testCookies.set(name, value)
    },
    delete: (name: string) => {
      testCookies.delete(name)
    },
  }),
  headers: async () => new Headers(),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => testPathname,
  // 与真实 Next 一致：URL 变化（replaceState / pushState / popstate）时返回新的 searchParams，
  // 否则「筛选回链 URL」的组件读不到自己刚写入的参数。
  useSearchParams: () => {
    const search = useSyncExternalStore(
      subscribeUrl,
      () => readUrlSnapshot(),
      () => readUrlSnapshot(),
    )
    const query = search.includes('?') ? search.slice(search.indexOf('?') + 1) : ''
    return new URLSearchParams(query)
  },
  useParams: () => testParams,
  useServerInsertedHTML: () => {},
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

// ── jsdom / Ant Design 浏览器环境 polyfill ──

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })

  window.scrollTo = () => {}

  const originalGetComputedStyle = window.getComputedStyle.bind(window)
  window.getComputedStyle = (elt: Element, _pseudoElt?: string | null) => originalGetComputedStyle(elt)
}

class MockResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

class MockIntersectionObserver implements IntersectionObserver {
  readonly root = null
  readonly rootMargin = ''
  readonly thresholds: ReadonlyArray<number> = []
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = MockResizeObserver
}

if (typeof globalThis.IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = MockIntersectionObserver
}

// 轻量 Canvas 2D 兜底，防止图表库在 jsdom 下初始化报错
if (typeof HTMLCanvasElement !== 'undefined') {
  const noop = () => {}
  const canvasStub = new Proxy(
    {
      canvas: null,
      measureText: (text: string) => ({
        width: text.length * 8,
        actualBoundingBoxAscent: 8,
        actualBoundingBoxDescent: 2,
        fontBoundingBoxAscent: 10,
        fontBoundingBoxDescent: 2,
      }),
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      createPattern: () => null,
      getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop as keyof typeof target]
        return noop
      },
    },
  )

  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    writable: true,
    value: () => canvasStub,
  })
}

// ── MSW 生命周期管理 ──

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})

afterEach(async () => {
  cleanup()
  // 让已卸载组件在当前 tick 内排队的权限/清理微任务完成收尾，再重置 MSW handlers
  await new Promise((resolve) => setTimeout(resolve, 0))
  server.resetHandlers()
  testCookies.clear()
  testCookies.set('auth_token', 'test-auth-token')
  testPathname = '/'
  testParams = {}
  // 复位地址栏与 URL 订阅快照，避免用例之间互相污染
  if (typeof window !== 'undefined') {
    window.history.replaceState(null, '', '/')
    urlSnapshot = readUrlSnapshot()
  }
})

afterAll(() => {
  server.close()
})
