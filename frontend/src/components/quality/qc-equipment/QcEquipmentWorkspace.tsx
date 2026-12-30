'use client'

import { useRef } from 'react'
import { Button, Space, Tabs } from 'antd'
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { useIsFetching } from '@tanstack/react-query'
import { PageHeader } from '@/components/ui'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { usePermission } from '@/hooks/usePermission'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import { AuditAndPushLogsTab } from './AuditAndPushLogsTab'
import { CalibrationDashboardTab } from './CalibrationDashboardTab'
import { EquipmentLedgerTab, type EquipmentLedgerTabHandle } from './EquipmentLedgerTab'

const DEFAULT_TAB_STATE = {
  tab: 'ledger',
}

export function QcEquipmentWorkspace() {
  const { can, loading: permLoading } = usePermission()
  const isMobile = useIsMobile()
  const ledgerRef = useRef<EquipmentLedgerTabHandle>(null)
  const isFetchingLedger = useIsFetching({ queryKey: queryKeys.qcEquipmentList() }) > 0

  const [tabState, setTabState] = useUrlFilterState({
    defaults: DEFAULT_TAB_STATE,
  })

  const activeTab =
    tabState.tab === 'dashboard' || tabState.tab === 'logs' ? tabState.tab : 'ledger'
  const canCreate = !permLoading && can(PERM.qcEquipmentCreate)

  return (
    <div className="flex min-w-0 flex-col gap-3 md:gap-5">
      <PageHeader
        title="QC设备台账"
        subtitle="QC 分析设备全生命周期台账管理 · 外部/内部双轨校准到期预警 · 飞书卡片交互闭环 · ALCOA+ 永久审计追溯"
        breadcrumbs={[{ label: '质量管理', href: '/quality' }, { label: 'QC设备台账' }]}
        actions={
          activeTab === 'ledger' ? (
            <Space wrap size={8}>
              <Button
                icon={<ReloadOutlined />}
                onClick={() => ledgerRef.current?.refresh()}
                loading={isFetchingLedger}
                size={isMobile ? 'small' : 'middle'}
              >
                刷新
              </Button>
              {canCreate ? (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => ledgerRef.current?.openCreate()}
                  size={isMobile ? 'small' : 'middle'}
                >
                  新增设备
                </Button>
              ) : null}
            </Space>
          ) : undefined
        }
      />

      <Tabs
        activeKey={activeTab}
        onChange={(key) => setTabState({ tab: key })}
        items={[
          {
            key: 'ledger',
            label: '设备台账',
            children: <EquipmentLedgerTab ref={ledgerRef} />,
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
