'use client'

import { Button } from 'antd'
import { ReloadOutlined, EyeOutlined } from '@ant-design/icons'
import {
  DataTable,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'
import { CollectLog, CollectStatus } from '@/types/energy'
import { useEnergyStore } from '@/stores/energy'

const STATUS_META: Record<CollectStatus, { label: string; tone: StatusTone }> = {
  success: { label: '成功', tone: 'success' },
  partial: { label: '部分成功', tone: 'warning' },
  failed: { label: '失败', tone: 'error' },
}

interface CollectLogTableProps {
  data: CollectLog[]
  loading?: boolean
  total?: number
  onRefresh: () => void
  onRetry?: (platformCode: string) => void
}

export function CollectLogTable({
  data,
  loading = false,
  total = 0,
  onRefresh,
  onRetry,
}: CollectLogTableProps) {
  const { logFilters, setLogFilters, resetLogFilters, openCollectLogDrawer } = useEnergyStore()

  const columns: DataTableColumn<CollectLog>[] = [
    {
      title: '平台编码',
      dataIndex: 'platform_code',
      key: 'platform_code',
      width: 140,
      mono: true,
      filterable: true,
    },
    {
      title: '采集时间',
      dataIndex: 'collect_time',
      key: 'collect_time',
      width: 180,
      mono: true,
      render: (text: string) => new Date(text).toLocaleString('zh-CN'),
    },
    {
      title: '采集状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (s: CollectStatus) => {
        const meta = STATUS_META[s] || { label: s, tone: 'neutral' as StatusTone }
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '成功 / 应采',
      dataIndex: 'success_count',
      key: 'count',
      width: 120,
      align: 'right',
      mono: true,
      render: (_: unknown, record: CollectLog) => (
        <span>
          <span
            style={{
              color:
                record.success_count === record.device_count
                  ? 'var(--sem-success)'
                  : record.success_count === 0
                    ? 'var(--sem-error)'
                    : 'var(--sem-warning)',
              fontWeight: 600,
            }}
          >
            {record.success_count}
          </span>
          {' / '}
          {record.device_count}
        </span>
      ),
    },
    {
      title: '错误信息',
      dataIndex: 'error_message',
      key: 'error_message',
      width: 240,
      ellipsis: true,
      render: (text: string | null) =>
        text ? (
          <span className="text-[13px] text-[var(--sem-error)]">{text}</span>
        ) : (
          <span className="text-[var(--text-tertiary)]">—</span>
        ),
    },
    {
      title: '操作',
      key: 'action',
      width: 110,
      fixed: 'right',
      render: (_: unknown, record: CollectLog) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => openCollectLogDrawer(record.id)}
          >
            详情
          </Button>
          {record.status === 'failed' && onRetry && (
            <Button
              type="link"
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => onRetry(record.platform_code)}
              aria-label="重试"
            />
          )}
        </div>
      ),
    },
  ]

  return (
    <DataTable<CollectLog>
      tableId="energy-collect-logs"
      rowKey="id"
      columns={columns}
      dataSource={data}
      loading={loading}
      columnFilterMode="manual"
      onRefresh={onRefresh}
      filters={[
        {
          key: 'status',
          label: '状态',
          type: 'select',
          placeholder: '采集状态',
          width: 130,
          options: [
            { label: '成功', value: 'success' },
            { label: '失败', value: 'failed' },
            { label: '部分成功', value: 'partial' },
          ],
        },
      ]}
      filterValues={{ status: logFilters.status }}
      onFilterChange={(key, value) => {
        if (key === 'status') {
          setLogFilters({ status: (value as CollectStatus) || undefined, page: 1 })
        }
      }}
      onResetFilters={resetLogFilters}
      pagination={{
        current: logFilters.page || 1,
        pageSize: logFilters.page_size || 10,
        total,
        onChange: (page, page_size) => setLogFilters({ page, page_size }),
      }}
    />
  )
}
