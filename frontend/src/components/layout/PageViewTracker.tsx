'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { reportPageView } from '@/lib/access-track'

/** 同一路由在该窗口内重复进入只上报一次（菜单误点、快速来回切换） */
const DEDUP_MS = 1500

/**
 * 页面访问埋点（挂在 AppShell，渲染为 null）。
 *
 * - 路由变化时上报一条 `page_view`，并补报上一条的停留时长；
 * - 切到后台 / 关闭标签页（`visibilitychange=hidden`）时补报当前页停留时长；
 * - 只认 `pathname`：同一页面的 `?tab=` 变化不算新访问；
 * - Next 预取不会触发路由变化，因此天然不产生噪音。
 */
export function PageViewTracker() {
  const pathname = usePathname()
  const currentRouteRef = useRef<string | null>(null)
  const enteredAtRef = useRef<number>(Date.now())
  const referrerRef = useRef<string | null>(null)
  const lastSentRef = useRef<{ route: string; at: number } | null>(null)
  const completedRef = useRef(false)

  useEffect(() => {
    if (!pathname) return

    const previousRoute = currentRouteRef.current
    if (previousRoute && previousRoute !== pathname) {
      const duration = Date.now() - enteredAtRef.current
      if (!completedRef.current && duration > 0) {
        reportPageView(previousRoute, null, duration)
      }
      referrerRef.current = previousRoute
      completedRef.current = false
    }

    currentRouteRef.current = pathname
    enteredAtRef.current = Date.now()

    const last = lastSentRef.current
    const duplicated = last !== null && last.route === pathname && Date.now() - last.at < DEDUP_MS
    if (!duplicated) {
      reportPageView(pathname, referrerRef.current)
      lastSentRef.current = { route: pathname, at: Date.now() }
    }
  }, [pathname])

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return
      const route = currentRouteRef.current
      if (!route || completedRef.current) return
      const duration = Date.now() - enteredAtRef.current
      completedRef.current = true
      if (duration > 0) reportPageView(route, null, duration)
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])

  return null
}