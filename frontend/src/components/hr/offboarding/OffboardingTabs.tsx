'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Skeleton, Tabs } from 'antd'

import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'

interface TabItem {
  key: string
  label: string
  href: string
  visible: boolean
}

export default function OffboardingTabs() {
  const pathname = usePathname()
  const access = useOffboardingAccess()

  if (access.loading) {
    return <Skeleton.Input active size="small" className="mb-3" />
  }

  const tabs: TabItem[] = [
    { key: 'ledger', label: '离职台账', href: '/hr/offboarding', visible: access.canReadDepartures || access.canRead },
    { key: 'flows', label: '离职流程', href: '/hr/offboarding/flows', visible: access.canRead },
    { key: 'board', label: '卡点看板', href: '/hr/offboarding/board', visible: access.canRead },
    { key: 'reconciliation', label: '漏单核对', href: '/hr/offboarding/reconciliation', visible: access.canRead },
    { key: 'todos', label: '我的待办', href: '/hr/offboarding/todos', visible: access.canSelf },
    { key: 'my', label: '我的离职', href: '/hr/offboarding/my', visible: access.canSelf },
  ].filter((t) => t.visible)

  if (tabs.length === 0) return null

  const activeKey =
    pathname.startsWith('/hr/offboarding/flows')
      ? 'flows'
      : pathname.startsWith('/hr/offboarding/board')
        ? 'board'
        : pathname.startsWith('/hr/offboarding/reconciliation')
          ? 'reconciliation'
          : pathname.startsWith('/hr/offboarding/todos')
            ? 'todos'
            : pathname.startsWith('/hr/offboarding/my')
              ? 'my'
              : 'ledger'

  return (
    <Tabs
      activeKey={activeKey}
      items={tabs.map((tab) => ({
        key: tab.key,
        label: <Link href={tab.href}>{tab.label}</Link>,
      }))}
    />
  )
}
