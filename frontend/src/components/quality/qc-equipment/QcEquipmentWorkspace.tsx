'use client'

import { Tabs } from 'antd'
import { PageHeader } from '@/components/ui'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { AuditAndPushLogsTab } from './AuditAndPushLogsTab'
import { CalibrationDashboardTab } from './CalibrationDashboardTab'
import { EquipmentLedgerTab } from './EquipmentLedgerTab'

const DEFAULT_TAB_STATE = {
  tab: 'ledger',
}

export function QcEquipmentWorkspace() {
  const [tabState, setTabState] = useUrlFilterState({
    defaults: DEFAULT_TAB_STATE,
  })

  const activeTab =
    tabState.tab === 'dashboard' || tabState.tab === 'logs' ? tabState.tab : 'ledger'

  return (
    <div className="flex min-w-0 flex-col gap-3 md:gap-5">
      <PageHeader
        title="QC设备台账"
        subtitle="QC 分析设备全生命周期台账管理 · 外部/内部双轨校准到期预警 · 飞书卡片交互闭环 · ALCOA+ 永久审计追溯"
        breadcrumbs={[{ label: '质量管理', href: '/quality' }, { label: 'QC设备台账' }]}
      />

      <Tabs
        activeKey={activeTab}
        onChange={(key) => setTabState({ tab: key })}
        items={[
          {
            key: 'ledger',
            label: '设备台账',
            children: <EquipmentLedgerTab />,
          },
          {
            key: 'dashboard',
            label: '校准到期看板',
            children: <CalibrationDashboardTab />,
          },
          {
            key: 'logs',
            label: '推送与审计',
            children: <AuditAndPushLogsTab />,
          },
        ]}
      />
    </div>
  )
}
