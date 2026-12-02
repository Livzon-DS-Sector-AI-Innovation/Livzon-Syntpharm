import { reportAccessEvent } from '@/actions/access-records'
import { locateMenu } from '@/lib/menu/locate'
import type { components } from '@/types/generated/schema'

/**
 * 访问记录上报（页面访问 / 外部跳转）。
 *
 * 设计约束：
 * - 全程静默：任何失败都不抛错、不弹提示、不进 React Query 错误态；
 * - 所有上报都走 Server Action（`actions/access-records.ts`），客户端不直接 fetch 写接口；
 * - 停留时长只在路由切换时补报上一条（页面卸载时不上报，换取零客户端写请求）；
 * - 中文名称由前端算（`locateMenu` 是菜单唯一真源），后端只存快照。
 */

/**
 * 页面访问上报成功事件（window 自定义事件）。
 * 「访问记录」页监听它，在上报落库后立即补拉一次，避免「刚进入本页的记录要手动刷新才出现」。
 */
export const ACCESS_PAGE_VIEW_EVENT = 'access:page-view-recorded'

/** 请求体直接取 OpenAPI 生成类型，避免与后端契约漂移 */
type TrackBody = components['schemas']['AccessEventCreate']

function buildBody(eventType: TrackBody['event_type'], route: string): TrackBody {
  const location = locateMenu(route)
  const body: TrackBody = { event_type: eventType, client_route: route }
  if (location) {
    body.page_label = location.pageLabel
    body.module_path = location.modulePath
  }
  return body
}

function submit(body: TrackBody): void {
  void reportAccessEvent(body)
    .then((recorded) => {
      if (!recorded) return
      // 只在「进入页面」写入成功后通知，停留时长补报不触发（避免多余拉取）
      if (body.event_type !== 'page_view' || body.duration_ms != null) return
      if (typeof window === 'undefined') return
      window.dispatchEvent(new Event(ACCESS_PAGE_VIEW_EVENT))
    })
    .catch(() => undefined)
}

/**
 * 上报一次页面访问。
 * - 不传 `durationMs`：进入页面（服务端 2 秒内同路由去重）；
 * - 传 `durationMs`：路由切换时补报上一条的停留时长，服务端回填原记录。
 */
export function reportPageView(route: string, referrer: string | null, durationMs?: number): void {
  if (!route) return
  const body = buildBody('page_view', route)
  if (referrer && referrer !== route) body.referrer_route = referrer
  if (durationMs !== undefined) body.duration_ms = Math.max(0, Math.round(durationMs))
  submit(body)
}

/** 上报一次「跳转到外部系统」。调用方随后立即 `window.open`，不等待上报结果。 */
export function reportExternalLink(target: string): void {
  if (!target) return
  if (typeof window === 'undefined') return
  const body = buildBody('external_link', window.location.pathname || '/')
  body.target = target
  submit(body)
}
