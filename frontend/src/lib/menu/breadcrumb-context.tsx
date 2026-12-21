'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import type { BreadcrumbTrailItem } from './breadcrumb'

/**
 * 全局面包屑覆写上下文。
 *
 * 放在 `lib/menu` 而不是 `components/layout`：`components/ui/PageHeader` 需要写入
 * 面包屑，而 UI 基础层不允许反向依赖页面布局层。上下文属于「菜单/面包屑数据」，
 * 由 layout（Provider）与 ui（写入方）共同依赖，依赖方向因此单向：layout → lib ← ui。
 */
interface BreadcrumbOverrideState {
  pathname: string
  /** 仅替换自动推导面包屑的最后一级文案（常用于详情页回填单号/名称） */
  currentLabel?: string
  /** 完全替换自动推导的面包屑（不含「首页」，组件会自动前置「首页」） */
  items?: BreadcrumbTrailItem[]
}

interface BreadcrumbContextValue {
  override: BreadcrumbOverrideState | null
  setOverride: (next: BreadcrumbOverrideState | null) => void
}

const BreadcrumbContext = createContext<BreadcrumbContextValue | null>(null)

export function BreadcrumbProvider({ children }: { children: ReactNode }) {
  const [override, setOverride] = useState<BreadcrumbOverrideState | null>(null)
  const value = useMemo(() => ({ override, setOverride }), [override])
  return <BreadcrumbContext.Provider value={value}>{children}</BreadcrumbContext.Provider>
}

export function useHasBreadcrumbProvider(): boolean {
  return useContext(BreadcrumbContext) !== null
}

export function useBreadcrumbOverrideState(): BreadcrumbOverrideState | null {
  const ctx = useContext(BreadcrumbContext)
  const pathname = usePathname()
  if (!ctx?.override || ctx.override.pathname !== pathname) {
    return null
  }
  return ctx.override
}

/**
 * 覆写当前页面的全局面包屑末级文案（如详情页回填偏差单号、产品名）。
 * 离开当前路由或组件卸载时自动还原，无需手动清理。
 */
export function useBreadcrumbLabel(label: string | null | undefined) {
  const ctx = useContext(BreadcrumbContext)
  const pathname = usePathname()
  const setOverride = ctx?.setOverride

  useEffect(() => {
    if (!setOverride) return
    const trimmed = label?.trim()
    if (!trimmed) {
      setOverride(null)
      return
    }
    setOverride({ pathname, currentLabel: trimmed })
    return () => setOverride(null)
  }, [setOverride, pathname, label])
}

/**
 * 覆写当前页面的全局面包屑完整链路（自动前置「首页」）。
 */
export function useBreadcrumbItems(items: BreadcrumbTrailItem[] | null | undefined) {
  const ctx = useContext(BreadcrumbContext)
  const pathname = usePathname()
  const setOverride = ctx?.setOverride
  // 以 JSON 指纹稳定引用：调用方常在渲染期新建数组，不能让 effect 每次都重跑
  const signature = items ? JSON.stringify(items) : ''
  const parsed = useMemo<BreadcrumbTrailItem[] | null>(() => {
    if (!signature) return null
    const value = JSON.parse(signature) as BreadcrumbTrailItem[]
    return value.length > 0 ? value : null
  }, [signature])

  useEffect(() => {
    if (!setOverride || !parsed) return
    setOverride({ pathname, items: parsed })
    return () => setOverride(null)
  }, [setOverride, pathname, parsed])
}