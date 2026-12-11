'use client'

import { useMemo } from 'react'
import { Col, Row } from 'antd'
import {
  FileTextOutlined,
  ClockCircleOutlined,
  ToolOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  StopOutlined,
} from '@ant-design/icons'
import { StatCard } from '@/components/ui'
import { WorkOrderStatistics, WorkOrderStatus } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'

const statusCardConfig: {
  key: string
  title: string
  icon: React.ReactNode
  color: string
  bgColor: string
  statusFilter: WorkOrderStatus | ''
}[] = [
  {
    key: 'total',
    title: '全部工单',
    icon: <FileTextOutlined />,
    color: 'var(--ant-color-primary)',
    bgColor: 'var(--ant-color-primary-bg)',
    statusFilter: '',
  },
  {
    key: 'pending',
    title: '待处理',
    icon: <ExclamationCircleOutlined />,
    color: 'var(--ant-color-error)',
    bgColor: 'var(--ant-color-error-bg)',
    statusFilter: '待处理',
  },
  {
    key: 'executing',
    title: '执行中',
    icon: <ToolOutlined />,
    color: 'var(--ant-color-warning)',
    bgColor: 'var(--ant-color-warning-bg)',
    statusFilter: '执行中',
  },
  {
    key: 'pending_verify',
    title: '待验收',
    icon: <ClockCircleOutlined />,
    color: 'var(--ant-color-info)',
    bgColor: 'var(--ant-color-info-bg)',
    statusFilter: '待验收',
  },
  {
    key: 'completed',
    title: '已完成',
    icon: <CheckCircleOutlined />,
    color: 'var(--ant-color-success)',
    bgColor: 'var(--ant-color-success-bg)',
    statusFilter: '已完成',
  },
  {
    key: 'closed',
    title: '已关闭',
    icon: <StopOutlined />,
    color: 'var(--ant-color-text-tertiary)',
    bgColor: 'var(--ant-color-fill-quaternary)',
    statusFilter: '已关闭',
  },
]

interface WorkOrderStatsCardsProps {
  statistics: WorkOrderStatistics | null
}

/** 设备域的状态识别图标块；卡片本体统一走 `components/ui/StatCard`。 */
function StatusIcon({ color, bgColor, children }: { color: string; bgColor: string; children: React.ReactNode }) {
  return (
    <span
      style={{
        width: 44,
        height: 44,
        borderRadius: 10,
        background: bgColor,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 20,
        color,
      }}
    >
      {children}
    </span>
  )
}

export function WorkOrderStatsCards({ statistics }: WorkOrderStatsCardsProps) {
  const { workOrderStatusFilter, setWorkOrderStatusFilter } = useEquipmentStore()

  const statusCounts = useMemo(() => {
    if (!statistics) return {} as Record<string, number>
    return { total: statistics.total, ...statistics.by_status }
  }, [statistics])

  return (
    <Row gutter={[12, 12]}>
      {statusCardConfig.map((config) => (
        <Col key={config.key} flex="1 0 150px">
          <StatCard
            label={config.title}
            value={statusCounts[config.key === 'total' ? 'total' : config.statusFilter] || 0}
            icon={
              <StatusIcon color={config.color} bgColor={config.bgColor}>
                {config.icon}
              </StatusIcon>
            }
            active={workOrderStatusFilter === config.statusFilter}
            onClick={() =>
              setWorkOrderStatusFilter(
                workOrderStatusFilter === config.statusFilter ? '' : config.statusFilter,
              )
            }
          />
        </Col>
      ))}
    </Row>
  )
}
