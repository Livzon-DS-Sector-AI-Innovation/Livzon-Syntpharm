'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Breadcrumb } from 'antd'
import { HomeOutlined } from '@ant-design/icons'
import type { ResolvedModule } from '@/lib/menu/resolve'
import { resolveBreadcrumbTrail, type BreadcrumbTrailItem } from '@/lib/menu/breadcrumb'
import { useBreadcrumbOverrideState } from '@/lib/menu/breadcrumb-context'

interface AppBreadcrumbProps {
  menus: ResolvedModule[]
}

/**
 * 全站统一自动面包屑导航条（Ant Design Breadcrumb 原生形态）。
 */
export function AppBreadcrumb({ menus }: AppBreadcrumbProps) {
  const pathname = usePathname()
  const override = useBreadcrumbOverrideState()

  const items = useMemo<BreadcrumbTrailItem[]>(() => {
    if (override?.items && override.items.length > 0) {
      const hasHome = override.items[0]?.label === '首页'
      const merged = hasHome
        ? override.items.map((item) => ({ ...item }))
        : [{ label: '首页', href: '/home' }, ...override.items.map((item) => ({ ...item }))]
      if (merged.length > 0) {
        merged[merged.length - 1] = { label: merged[merged.length - 1].label }
      }
      return merged
    }

    const base = resolveBreadcrumbTrail(pathname, menus)
    if (base.length === 0) return []

    if (override?.currentLabel) {
      const next = [...base]
      next[next.length - 1] = { label: override.currentLabel }
      return next
    }

    return base
  }, [pathname, menus, override])

  if (items.length === 0) {
    return null
  }

  return (
    <Breadcrumb
      aria-label="面包屑导航"
      style={{ marginBottom: 16 }}
      items={items.map((crumb, idx) => {
        const isLast = idx === items.length - 1
        return {
          title:
            crumb.href && !isLast ? (
              <Link href={crumb.href}>
                {idx === 0 && crumb.label === '首页' && <HomeOutlined />} {crumb.label}
              </Link>
            ) : (
              crumb.label
            ),
        }
      })}
    />
  )
}