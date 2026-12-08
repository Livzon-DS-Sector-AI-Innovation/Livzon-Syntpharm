'use client'

import { useMemo } from 'react'
import {
  FileTextOutlined,
  ClockCircleOutlined,
  ToolOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  StopOutlined,
} from '@ant-design/icons'
import { WorkOrderStatistics, WorkOrderStatus } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import { StatCard, type StatTone } from '@/components/ui'

const statusCardConfig: Array<{
  key: string
  title: string
  icon: React.ReactNode
  tone: StatTone
  statusFilter: WorkOrderStatus | ''
}> = [
  { key: 'total', title: '全部工单', icon: <FileTextOutlined />, tone: 'brand', statusFilter: '' },
  { key: 'pending', title: '待处理', icon: <ExclamationCircleOutlined />, tone: 'error', statusFilter: '待处理' },
  { key: 'executing', title: '执行中', icon: <ToolOutlined />, tone: 'warning', statusFilter: '执行中' },
  { key: 'pending_verify', title: '待验收', icon: <ClockCircleOutlined />, tone: 'warning', statusFilter: '待验收' },
  { key: 'completed', title: '已完成', icon: <CheckCircleOutlined />, tone: 'success', statusFilter: '已完成' },
  { key: 'closed', title: '已关闭', icon: <StopOutlined />, tone: 'default', statusFilter: '已关闭' },
]

interface WorkOrderStatsCardsProps {
  statistics: WorkOrderStatistics | null
}

export function WorkOrderStatsCards({ statistics }: WorkOrderStatsCardsProps) {
  const { workOrderStatusFilter, setWorkOrderStatusFilter } = useEquipmentStore()

  const statusCounts = useMemo(() => {
    if (!statistics) return {} as Record<string, number>
    return { total: statistics.total, ...statistics.by_status }
  }, [statistics])

  return (
    <div className="pharma-stagger-grid grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {statusCardConfig.map((config) => (
        <StatCard
          key={config.key}
          label={config.title}
          value={statusCounts[config.key === 'total' ? 'total' : config.statusFilter] || 0}
          icon={config.icon}
          tone={config.tone}
          active={workOrderStatusFilter === config.statusFilter}
          onClick={() =>
            setWorkOrderStatusFilter(
              workOrderStatusFilter === config.statusFilter ? '' : config.statusFilter,
            )
          }
        />
      ))}
    </div>
  )
}
