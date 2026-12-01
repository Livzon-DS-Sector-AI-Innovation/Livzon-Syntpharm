import { locateMenu } from '@/lib/menu/locate'

/**
 * 访问记录上报（页面访问 / 外部跳转）。
 *
 * 设计约束：
 * - 全程静默：任何失败都不抛错、不弹提示、不进 React Query 错误态；
 * - 离开页面补报停留时长走 `navigator.sendBeacon`（浏览器保证发出），
 *   兜底用 `fetch(..., { keepalive: true })`；
 * - 中文名称由前端算（`locateMenu` 是菜单唯一真源），后端只存快照。
 */
const ENDPOINT = '/api/v1/audit/access-events'

/**
 * 页面访问上报成功事件（window 自定义事件）。
 * 「访问记录」页监听它，在上报落库后立即补拉一次，避免「刚进入本页的记录要手动刷新才出现」。
 */
export const ACCESS_PAGE_VIEW_EVENT = 'access:page-view-recorded'

interface TrackBody {
  event_type: 'page_view' | 'external_link'
  client_route: string
  page_label?: string
  module_path?: string
  referrer_route?: string
  target?: string
  duration_ms?: number
}

function buildBody(eventType: TrackBody['event_type'], route: string): TrackBody {
  const location = locateMenu(route)
  const body: TrackBody = { event_type: eventType, client_route: route }
  if (location) {
    body.page_label = location.pageLabel
    body.module_path = location.modulePath
  }
  return body
}

function beacon(body: TrackBody): boolean {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false
    const blob = new Blob([JSON.stringify(body)], { type: 'application/json' })
    return navigator.sendBeacon(ENDPOINT, blob)
  } catch {
    return false
  }
}

function post(body: TrackBody): void {
  try {
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
      credentials: 'same-origin',
    })
      .then((response) => {
        if (!response.ok) return
        // 只在「进入页面」写入成功后通知，停留时长补报不触发（避免多余拉取）
        if (body.event_type !== 'page_view' || body.duration_ms !== undefined) return
        window.dispatchEvent(new Event(ACCESS_PAGE_VIEW_EVENT))
      })
      .catch(() => undefined)
  } catch {
    // 静默：埋点失败不影响业务
  }
}

/**
 * 上报一次页面访问。
 * - 不传 `durationMs`：进入页面（服务端 5 秒内同路由去重）；
 * - 传 `durationMs`：离开页面补报停留时长，服务端回填原记录。
 */
export function reportPageView(route: string, referrer: string | null, durationMs?: number): void {
  if (!route) return
  const body = buildBody('page_view', route)
  if (referrer && referrer !== route) body.referrer_route = referrer
  if (durationMs !== undefined) {
    // 离开页面补报：beacon 不保证被浏览器接受，失败时用 keepalive fetch 兜底
    body.duration_ms = Math.max(0, Math.round(durationMs))
    if (!beacon(body)) post(body)
    return
  }
  post(body)
}

/** 上报一次「跳转到外部系统」。调用方随后立即 `window.open`，不等待上报结果。 */
export function reportExternalLink(target: string): void {
  if (!target) return
  if (typeof window === 'undefined') return
  const body = buildBody('external_link', window.location.pathname || '/')
  body.target = target
  beacon(body)
}