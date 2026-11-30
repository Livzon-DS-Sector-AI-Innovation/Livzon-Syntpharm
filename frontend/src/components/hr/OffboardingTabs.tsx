'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Skeleton, Tabs } from 'antd'

import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'

const MY_TAB = { key: '/hr/offboarding/my', label: '我的离职' }
const LEDGER_TAB = { key: '/hr/offboarding', label: '离职台账' }
const MANAGEMENT_TABS = [
  { key: '/hr/offboarding/in-progress', label: '在办与历史' },
  { key: '/hr/offboarding/board', label: '卡点看板' },
  { key: '/hr/offboarding/reconciliation', label: '待核对' },
  { key: '/hr/offboarding/todos', label: '我的待办' },
]

export default function OffboardingTabs() {
  const pathname = usePathname()
  const access = useOffboardingAccess()

  // 权限未就绪时不渲染页签：否则会先出现全部页签、再一个个消失
  if (access.loading) {
    return <Skeleton.Input active size="small" style={{ width: 420, height: 40 }} />
  }

  const tabs = [
    MY_TAB,
    ...(access.canViewLedger ? [LEDGER_TAB] : []),
    ...(access.canReadFlows ? MANAGEMENT_TABS : []),
  ]

  const active = tabs.find((tab) =>
    tab.key === '/hr/offboarding' ? pathname === tab.key : pathname.startsWith(tab.key),
  )

  return (
    <Tabs
      activeKey={active?.key ?? MY_TAB.key}
      items={tabs.map((tab) => ({
        key: tab.key,
        label: <Link href={tab.key}>{tab.label}</Link>,
      }))}
    />
  )
}