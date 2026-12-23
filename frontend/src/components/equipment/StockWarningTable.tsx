'use client'

import { Alert, Table } from 'antd'
import { WarningOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import { StockWarning } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'

interface StockWarningTableProps {
  onRefresh?: () => void
}

export function StockWarningTable({ onRefresh: _onRefresh }: StockWarningTableProps) {
  const { stockWarnings, stockWarningsLoading } = useEquipmentStore()

  const columns: ColumnsType<StockWarning> = [
    {
      title: '编码', key: 'code', width: 120,
      render: (_: unknown, record: StockWarning) => record.spare_part.code,
    },
    {
      title: '名称', key: 'name', width: 150,
      render: (_: unknown, record: StockWarning) => record.spare_part.name,
    },
    {
      title: '当前库存', key: 'current_qty', width: 100, align: 'right',
      render: (_: unknown, record: StockWarning) => (
        <span style={{ color: '#e03131', fontWeight: 600 }}>{record.stock.current_qty}</span>
      ),
    },
    {
      title: '最低库存', key: 'safety_qty', width: 100, align: 'right',
      render: (_: unknown, record: StockWarning) => record.stock.safety_qty,
    },
    {
      title: '差额', key: 'difference', width: 100, align: 'right',
      render: (_: unknown, record: StockWarning) => {
        const diff = record.stock.current_qty - record.stock.safety_qty
        return <span style={{ color: '#e03131', fontWeight: 600 }}>{diff}</span>
      },
    },
  ]

  return (
    <div>
      {stockWarnings.length > 0 && (
        <Alert
          title={`${stockWarnings.length} 个备件库存低于最低库存，请及时补充`}
          type="warning"
          showIcon
          icon={<WarningOutlined />}
          style={{ marginBottom: 16 }}
        />
      )}
      <Table
        columns={columns} dataSource={stockWarnings} rowKey={(record) => record.spare_part.id} size="small" loading={stockWarningsLoading}
        scroll={{ x: 'max-content' }}
        pagination={false}
      />
    </div>
  )
}
