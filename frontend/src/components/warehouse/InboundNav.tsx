'use client'

import { usePathname, useRouter } from 'next/navigation'
import { Tabs } from 'antd'

const ITEMS = [
  { href: '/warehouse/inbound/raw-materials', label: '物料入库台账' },
  { href: '/warehouse/inbound/tankers', label: '槽车溶剂' },
  { href: '/warehouse/inbound/reports', label: '报告单识别' },
  { href: '/warehouse/inbound/tanker-rules', label: '槽车物料规则' },
  { href: '/warehouse/inbound/materials', label: '新增物料' },
]

/** 入库管理的五个子页签：路由型 Tabs，切换即跳转到对应子路由 */
export function InboundNav() {
  const pathname = usePathname()
  const router = useRouter()

  const activeKey =
    ITEMS.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.href ?? ITEMS[0].href

  return (
    <Tabs
      activeKey={activeKey}
      items={ITEMS.map((item) => ({ key: item.href, label: item.label }))}
      onChange={(key) => router.push(key)}
    />
  )
}