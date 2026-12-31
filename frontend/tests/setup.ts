import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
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
let testSearchParams = new URLSearchParams()
let testParams: Record<string, string> = {}

/** useSearchParams 的订阅者：URL 变化后通知组件重渲染 */
const searchParamsSubscribers = new Set<(params: URLSearchParams) => void>()

function notifySearchParamsChanged() {
  for (const listener of [...searchParamsSubscribers]) {
    listener(testSearchParams)
  }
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
  if (options.search !== undefined) {
    testSearchParams = new URLSearchParams(options.search)
    notifySearchParamsChanged()
  }
  if (options.params !== undefined) testParams = { ...options.params }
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

vi.mock('next/navigation', async () => {
  // useUrlFilterState 用 history.replaceState 写筛选 URL，Next App Router 会把该调用
  // 同步进 useSearchParams。这里用订阅者复刻同一同步：replaceState 后通知订阅者，
  // useSearchParams 返回新对象 → 组件重渲染 → 筛选条与地址栏保持一致。
  const React = await vi.importActual<typeof import('react')>('react')
  return {
    useRouter: () => ({
      push: vi.fn(),
      replace: vi.fn(),
      refresh: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      prefetch: vi.fn(),
    }),
    usePathname: () => testPathname,
    useSearchParams: () => {
      const [params, setParams] = React.useState(testSearchParams)
      React.useEffect(() => {
        const listener = (next: URLSearchParams) => setParams(next)
        searchParamsSubscribers.add(listener)
        return () => {
          searchParamsSubscribers.delete(listener)
        }
      }, [])
      return params
    },
    useParams: () => testParams,
    useServerInsertedHTML: () => {},
    redirect: (url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`)
    },
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND')
    },
  }
})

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

  // useUrlFilterState 用 history.replaceState 写筛选 URL，Next App Router 会把它
  // 同步进 useSearchParams。测试里 next/navigation 已被 mock 成静态 searchParams，
  // 这里复刻同一同步，否则「地址栏已变、筛选条未变」会漂移。
  const originalReplaceState = window.history.replaceState.bind(window.history)
  window.history.replaceState = ((
    state: unknown,
    title: string,
    url?: string | URL | null,
  ) => {
    const href = url == null ? '' : String(url)
    const queryIndex = href.indexOf('?')
    testSearchParams = new URLSearchParams(queryIndex >= 0 ? href.slice(queryIndex + 1) : '')
    notifySearchParamsChanged()
    return originalReplaceState(state, title, url)
  }) as typeof window.history.replaceState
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
  testSearchParams = new URLSearchParams()
  testParams = {}
})

afterAll(() => {
  server.close()
})
