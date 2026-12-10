'use client'

import { usePathname, useRouter } from 'next/navigation'
import { Tabs } from 'antd'

/**
 * 入库管理子页签：路由型 Tabs，切换即跳转到对应子路由。
 * 「槽车物料规则」入口已移除（后端规则与 /warehouse/inbound/tanker-rules 路由保留）；
 * 「新增物料」功能未开放，页签置灰占位。
 */
const ITEMS = [
  { href: '/warehouse/inbound/raw-materials', label: '物料入库台账', disabled: false },
  { href: '/warehouse/inbound/tankers', label: '槽车溶剂', disabled: false },
  { href: '/warehouse/inbound/materials', label: '新增物料（待开发）', disabled: true },
]

export function InboundNav() {
  const pathname = usePathname()
  const router = useRouter()

  const activeKey =
    ITEMS.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.href ?? ITEMS[0].href

  return (
    <Tabs
      activeKey={activeKey}
      items={ITEMS.map((item) => ({
        key: item.href,
        label: item.label,
        disabled: item.disabled,
      }))}
      onChange={(key) => router.push(key)}
    />
  )
}