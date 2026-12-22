'use client'

import { useState } from 'react'
import { Alert, Button, DatePicker, Form, Input, Modal, Space } from 'antd'
import dayjs from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import { UserLabel } from '@/components/common/UserAvatar'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import { fetchSalesDeliveryChanges } from '@/lib/api/client/production'
import { formatDateTime } from '@/lib/production/plan-format'
import { SALES_DELIVERY_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import { cancelSalesDelivery, changeSalesDelivery, firstScheduleSalesDelivery } from '@/actions/production'

type SalesSchemas = components['schemas']
type SalesLine = SalesSchemas['SalesLineResponse']

export interface SalesDeliveryPanelProps {
  lines: SalesLine[]
  loading?: boolean
  canEdit: boolean
  onChanged: () => void
  onError: (message: string) => void
}

export function SalesDeliveryPanel({
  lines,
  loading,
  canEdit,
  onChanged,
  onError,
}: SalesDeliveryPanelProps) {
  const [form] = Form.useForm()
  const { can } = usePermission()
  const [modal, setModal] = useState<{
    open: boolean
    mode: 'first' | 'change' | 'cancel'
    line: SalesLine | null
  }>({
    open: false,
    mode: 'first',
    line: null,
  })
  const [saving, setSaving] = useState(false)
  const [changesLine, setChangesLine] = useState<SalesLine | null>(null)

  const { data: changes = [], isLoading: changesLoading } = useQuery({
    queryKey: queryKeys.salesDeliveryChanges(changesLine?.id ?? ''),
    queryFn: () => fetchSalesDeliveryChanges(changesLine!.id),
    enabled: !!changesLine,
  })

  const openModal = (mode: 'first' | 'change' | 'cancel', line: SalesLine) => {
    form.resetFields()
    form.setFieldsValue({
      delivery_date: line.delivery_date ? dayjs(line.delivery_date) : null,
      batch_ref: line.batch_ref ?? '',
      reason: '',
    })
    setModal({ open: true, mode, line })
  }

  const handleOk = async () => {
    if (!modal.line) return
    const values = await form.validateFields()
    setSaving(true)
    try {
      const response =
        modal.mode === 'cancel'
          ? await cancelSalesDelivery(modal.line.id, {
              reason: values.reason,
              batch_ref: values.batch_ref || null,
            })
          : modal.mode === 'first'
            ? await firstScheduleSalesDelivery(modal.line.id, {
                delivery_date: values.delivery_date.format('YYYY-MM-DD'),
                reason: values.reason || null,
                batch_ref: values.batch_ref || null,
              })
            : await changeSalesDelivery(modal.line.id, {
                delivery_date: values.delivery_date.format('YYYY-MM-DD'),
                reason: values.reason,
                batch_ref: values.batch_ref || null,
              })
      if (response.code === 200) {
        setModal({ open: false, mode: 'first', line: null })
        onChanged()
      } else {
        onError(response.message || '保存失败')
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const columns: DataTableColumn<SalesLine>[] = [
    { title: '品名', dataIndex: 'product_name', width: 140, fixed: 'left' },
    { title: '客户', dataIndex: 'customer_name', width: 160 },
    {
      title: '计划数量(KG)',
      dataIndex: 'planned_qty_kg',
      width: 130,
      render: (_, record) => Number(record.planned_qty_kg).toLocaleString('zh-CN', { minimumFractionDigits: 2 }),
    },
    {
      title: '交期',
      dataIndex: 'delivery_date',
      width: 120,
      render: (_, record) => record.delivery_date || '待排产',
    },
    {
      title: '交期状态',
      dataIndex: 'delivery_status',
      width: 110,
      render: (_, record) => {
        const meta = productionStatusMeta(SALES_DELIVERY_STATUS, record.delivery_status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '业务员',
      dataIndex: 'salesperson_name',
      width: 130,
      render: (_, record) => <UserLabel name={record.salesperson_name} />,
    },
    {
      title: '操作',
      key: 'action',
      width: 200,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          {canEdit && record.delivery_date === null && (
            <Button type="link" size="small" onClick={() => openModal('first', record)}>
              首排
            </Button>
          )}
          {canEdit && record.delivery_date !== null && (
            <>
              <Button type="link" size="small" onClick={() => openModal('change', record)}>
                变更
              </Button>
              <Button type="link" size="small" danger onClick={() => openModal('cancel', record)}>
                取消排期
              </Button>
            </>
          )}
          {can(PERM.salesDeliveriesRead) && (
            <Button type="link" size="small" onClick={() => setChangesLine(record)}>
              留痕
            </Button>
          )}
        </Space>
      ),
    },
  ]

  const changeColumns: DataTableColumn<SalesSchemas['SalesDeliveryChangeResponse']>[] = [
    {
      title: '时间',
      dataIndex: 'changed_at',
      width: 180,
      render: (_, record) => formatDateTime(record.changed_at),
    },
    { title: '原交期', dataIndex: 'old_date', width: 120, render: (_, record) => record.old_date || '—（首排）' },
    {
      title: '新交期',
      dataIndex: 'new_date',
      width: 120,
      render: (_, record) => record.new_date || '—（已取消）',
    },
    { title: '原因', dataIndex: 'reason', width: 200, render: (_, record) => record.reason || '—' },
    { title: '批次号', dataIndex: 'batch_ref', width: 140, render: (_, record) => record.batch_ref || '—' },
    {
      title: '变更人',
      dataIndex: 'changed_by_name',
      width: 140,
      render: (_, record) => <UserLabel name={record.changed_by_name} />,
    },
  ]

  return (
    <>
      <DataTable<SalesLine>
        tableId="production-sales-delivery"
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={lines}
        pagination={false}
        showTools={false}
        sortMode="server"
        columnFilterMode="manual"
        scroll={{ x: 1000 }}
      />

      <Modal
        title={modal.mode === 'first' ? '首排交期' : modal.mode === 'change' ? '变更交期' : '取消排期'}
        open={modal.open}
        onOk={handleOk}
        onCancel={() => setModal({ open: false, mode: 'first', line: null })}
        confirmLoading={saving}
        okText="确认"
        cancelText="取消"
        destroyOnHidden
        forceRender
      >
        <Alert
          type="info"
          showIcon
          className="mb-3"
          message={
            modal.mode === 'first'
              ? '首排写入会留痕（原交期为空）；交期为空表示待排产，不判逾期。'
              : modal.mode === 'change'
                ? '变更保留原交期并留痕，必须填写变更原因。'
                : '取消排期后交期置回「待排产」并留痕，必须填写取消原因。'
          }
        />
        <Form form={form} layout="vertical">
          {modal.mode !== 'cancel' && (
            <Form.Item name="delivery_date" label="交期" rules={[{ required: true, message: '请选择交期' }]}>
              <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" />
            </Form.Item>
          )}
          <Form.Item
            name="reason"
            label={modal.mode === 'cancel' ? '取消原因' : '变更原因'}
            extra={modal.mode !== 'first' ? '必须填写原因' : undefined}
            rules={modal.mode !== 'first' ? [{ required: true, message: '请填写原因' }] : []}
          >
            <Input.TextArea rows={2} placeholder="填写原因" />
          </Form.Item>
          <Form.Item name="batch_ref" label="批次号">
            <Input maxLength={64} placeholder="例：B20261201" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`交期留痕${changesLine ? ` · ${changesLine.product_name} / ${changesLine.customer_name}` : ''}`}
        open={!!changesLine}
        footer={null}
        onCancel={() => setChangesLine(null)}
        width={900}
        destroyOnHidden
      >
        <DataTable<SalesSchemas['SalesDeliveryChangeResponse']>
          tableId="production-sales-delivery-changes"
          rowKey="id"
          loading={changesLoading}
          columns={changeColumns}
          dataSource={changes}
          pagination={false}
          showTools={false}
          sortMode="server"
          columnFilterMode="manual"
        />
      </Modal>
    </>
  )
}
