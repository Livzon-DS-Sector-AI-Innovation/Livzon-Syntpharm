'use client'

import { useState } from 'react'
import { Button, DatePicker, Form, Input, InputNumber, Modal, Select, Space, Table, Tabs } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { DownloadOutlined, PlusOutlined, SyncOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import dayjs, { type Dayjs } from 'dayjs'
import {
  confirmWasteRecordAction,
  createWasteRecordAction,
  triggerWasteSyncAction,
  updateWasteRecordAction,
  voidWasteRecordAction,
} from '@/actions/environment'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import DepartmentTreeSelect, { type PickedDepartment } from '@/components/common/DepartmentTreeSelect'
import { PageContainer, PageHeader, StatusBadge } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import { fetchWasteRecords, getWasteExportUrl } from '@/lib/api/client/environment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { EnvHazardousWasteItem } from '@/types/environment'
import { WASTE_STATUS_META, WASTE_SYNC_META } from './constants'
import DictionaryAndSyncPanel from './DictionaryAndSyncPanel'
import VoidRecordModal from './VoidRecordModal'

const { RangePicker } = DatePicker

interface WasteFormValues {
  inbound_date: Dayjs
  workshop_code?: string
  workshop_name?: string
  standard_waste_name: string
  weight_kg: number
  unit: string
  remark?: string
}

export default function HazardousWasteClient() {
  const { message } = useAppError()
  const { can } = usePermission()
  const refresh = useListRefresh()
  const [form] = Form.useForm<WasteFormValues>()

  const canWrite = can(PERM.envWasteWrite)
  const canVoid = can(PERM.envWasteVoid)
  const canExport = can(PERM.envWasteExport)
  const canSync = can(PERM.envWasteSync)
  const canReadDict = can(PERM.envDictRead)

  const [activeTab, setActiveTab] = useState<'ledger' | 'pending' | 'aliases'>('ledger')
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [dupOnly, setDupOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<EnvHazardousWasteItem | null>(null)
  const [voidTarget, setVoidTarget] = useState<EnvHazardousWasteItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [deptId, setDeptId] = useState<string | null>(null)
  const [deptLabel, setDeptLabel] = useState<string | null>(null)

  const queryParams = {
    status: activeTab === 'pending' ? 'pending' : statusFilter,
    start_date: dateRange?.[0]?.format('YYYY-MM-DD'),
    end_date: dateRange?.[1]?.format('YYYY-MM-DD'),
    keyword: keyword.trim() || undefined,
    possible_duplicate_only: dupOnly || undefined,
    page,
    page_size: pageSize,
  }

  const listQuery = useQuery({
    queryKey: queryKeys.envWasteRecords(activeTab, queryParams),
    queryFn: () => fetchWasteRecords(queryParams),
    enabled: activeTab !== 'aliases',
  })

  const invalidate = async () => {
    await refresh([queryKeys.envWasteRecords(), queryKeys.envWasteSyncStatus, queryKeys.envOverview])
  }

  const openCreate = () => {
    setEditing(null)
    setDeptId(null)
    setDeptLabel(null)
    form.setFieldsValue({
      inbound_date: dayjs(),
      workshop_code: '',
      workshop_name: '',
      standard_waste_name: '',
      weight_kg: undefined,
      unit: 'kg',
      remark: '',
    })
    setModalOpen(true)
  }

  const openEdit = (row: EnvHazardousWasteItem) => {
    setEditing(row)
    setDeptId(null)
    setDeptLabel(row.workshop_name ?? null)
    form.setFieldsValue({
      inbound_date: dayjs(row.inbound_date),
      workshop_code: row.workshop_code ?? '',
      workshop_name: row.workshop_name ?? '',
      standard_waste_name: row.standard_waste_name ?? row.raw_waste_name ?? '',
      weight_kg: row.weight_kg !== null && row.weight_kg !== undefined ? Number(row.weight_kg) : undefined,
      unit: row.unit || 'kg',
      remark: row.remark ?? '',
    })
    setModalOpen(true)
  }

  const handleSave = async (andConfirm: boolean) => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      if (editing) {
        await updateWasteRecordAction(editing.id, {
          inbound_date: values.inbound_date.format('YYYY-MM-DD'),
          workshop_code: values.workshop_code?.trim() || null,
          workshop_name: values.workshop_name?.trim() || null,
          standard_waste_name: values.standard_waste_name.trim(),
          weight_kg: values.weight_kg,
          unit: values.unit || 'kg',
          remark: values.remark?.trim() || null,
        })
        if (andConfirm) {
          await confirmWasteRecordAction(editing.id)
          message.success('已补全并确认入表')
        } else {
          message.success('已保存并同步多维表格')
        }
      } else {
        await createWasteRecordAction({
          inbound_date: values.inbound_date.format('YYYY-MM-DD'),
          workshop_code: values.workshop_code?.trim() || null,
          workshop_name: values.workshop_name?.trim() || null,
          standard_waste_name: values.standard_waste_name.trim(),
          weight_kg: values.weight_kg,
          unit: values.unit || 'kg',
          remark: values.remark?.trim() || null,
        })
        message.success('已新增危废入库记录')
      }
      setModalOpen(false)
      await invalidate()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败')
    } finally {
      setSaving(false)
    }
  }

  const handleVoid = async (reason: string) => {
    if (!voidTarget) return
    await voidWasteRecordAction(voidTarget.id, reason)
    message.success('记录已作废')
    setVoidTarget(null)
    await invalidate()
  }

  const handleSync = async () => {
    setSyncing(true)
    try {
      await triggerWasteSyncAction()
      message.success('已执行群消息与多维表格对账')
      await invalidate()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '对账同步失败')
    } finally {
      setSyncing(false)
    }
  }

  const renderTable = (isPendingTab: boolean) => {
    if (listQuery.isError) {
      return <DataUnavailable error={listQuery.error} onRetry={() => listQuery.refetch()} />
    }
    return (
      <div className="space-y-3">
        <Space wrap>
          <Input.Search
            allowClear
            className="w-56"
            placeholder="搜索车间/危废名称/群消息原文"
            onSearch={(v) => {
              setKeyword(v)
              setPage(1)
            }}
          />
          {!isPendingTab && (
            <Select
              allowClear
              className="w-28"
              placeholder="状态"
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v)
                setPage(1)
              }}
              options={[
                { label: '已确认', value: 'confirmed' },
                { label: '待确认', value: 'pending' },
                { label: '已作废', value: 'voided' },
              ]}
            />
          )}
          <RangePicker
            value={dateRange}
            onChange={(val) => {
              setDateRange(val as [Dayjs | null, Dayjs | null] | null)
              setPage(1)
            }}
          />
          <Button
            type={dupOnly ? 'primary' : 'default'}
            onClick={() => {
              setDupOnly((v) => !v)
              setPage(1)
            }}
          >
            仅看疑似重复
          </Button>
        </Space>

        <Table<EnvHazardousWasteItem>
          rowKey="id"
          loading={listQuery.isLoading}
          dataSource={listQuery.data?.items ?? []}
          scroll={{ x: 1200 }}
          pagination={{
            current: page,
            pageSize,
            total: listQuery.data?.total ?? 0,
            showSizeChanger: true,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => {
              setPage(p)
              setPageSize(ps)
            },
          }}
          columns={[
            { title: '入库日期', dataIndex: 'inbound_date', width: 110 },
            { title: '车间', dataIndex: 'workshop_name', width: 130, render: (v) => v || '待补充' },
            {
              title: '危废名称',
              dataIndex: 'standard_waste_name',
              width: 170,
              render: (_v, r) => (
                <Space size={4} wrap>
                  <span>{r.standard_waste_name || r.raw_waste_name || '待补充'}</span>
                  {r.is_possible_duplicate && <StatusBadge tone="warning">疑似重复</StatusBadge>}
                </Space>
              ),
            },
            {
              title: '入库重量',
              dataIndex: 'weight_kg',
              width: 110,
              render: (_v, r) =>
                r.weight_kg !== null && r.weight_kg !== undefined ? `${Number(r.weight_kg)} ${r.unit}` : '待补充',
            },
            {
              title: '来源',
              dataIndex: 'source',
              width: 90,
              render: (v) => (v === 'auto' ? '自动识别' : '人工补录'),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 95,
              render: (v) => {
                const m = WASTE_STATUS_META[String(v)] ?? { label: String(v), tone: 'neutral' as const }
                return <StatusBadge tone={m.tone}>{m.label}</StatusBadge>
              },
            },
            {
              title: '多维表同步',
              dataIndex: 'sync_status',
              width: 140,
              render: (v) => {
                const m = WASTE_SYNC_META[String(v)] ?? { label: String(v), tone: 'neutral' as const }
                return <StatusBadge tone={m.tone}>{m.label}</StatusBadge>
              },
            },
            { title: '群消息原文', dataIndex: 'raw_message', width: 220, ellipsis: true, render: (v) => v || '-' },
            {
              title: '操作',
              fixed: 'right',
              width: 150,
              render: (_v, r) => (
                <Space size={4}>
                  {canWrite && r.status !== 'voided' && (
                    <Button type="link" size="small" onClick={() => openEdit(r)}>
                      {r.status === 'pending' ? '补全确认' : '编辑'}
                    </Button>
                  )}
                  {canVoid && r.status !== 'voided' && (
                    <Button type="link" size="small" danger onClick={() => setVoidTarget(r)}>
                      作废
                    </Button>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </div>
    )
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="危废入库台账"
        subtitle="自动采集「合成危废管理群」入库消息并按名称对照表归一，与飞书多维表格双向同步；按车间隔离可见范围。"
        actions={
          <Space>
            {canSync && (
              <Button icon={<SyncOutlined />} loading={syncing} onClick={handleSync}>
                同步对账
              </Button>
            )}
            {canExport && (
              <Button icon={<DownloadOutlined />} href={getWasteExportUrl(queryParams)}>
                导出 Excel
              </Button>
            )}
            {canWrite && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                手工补录
              </Button>
            )}
          </Space>
        }
      />

      <Tabs
        activeKey={activeTab}
        onChange={(k) => {
          setActiveTab(k as 'ledger' | 'pending' | 'aliases')
          setPage(1)
        }}
        items={[
          { key: 'ledger', label: '入库台账', children: renderTable(false) },
          { key: 'pending', label: '待确认清单', children: renderTable(true) },
          ...(canReadDict
            ? [
                {
                  key: 'aliases',
                  label: '名称与车间对照表',
                  children: <DictionaryAndSyncPanel defaultDictType="waste_name" />,
                },
              ]
            : []),
        ]}
      />

      <Modal
        open={modalOpen}
        title={editing ? (editing.status === 'pending' ? '补全并确认危废入库' : '编辑危废入库记录') : '手工补录危废入库'}
        onCancel={() => setModalOpen(false)}
        footer={
          <Space>
            <Button onClick={() => setModalOpen(false)}>取消</Button>
            <Button loading={saving} onClick={() => handleSave(false)}>
              {editing ? '保存修改' : '确认录入'}
            </Button>
            {editing?.status === 'pending' && (
              <Button type="primary" loading={saving} onClick={() => handleSave(true)}>
                保存并确认入表
              </Button>
            )}
          </Space>
        }
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item name="inbound_date" label="入库日期" rules={[{ required: true, message: '请选择入库日期' }]}>
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item label="选择车间（同步回填编码用于车间权限隔离）">
            <DepartmentTreeSelect
              value={deptId}
              label={deptLabel}
              placeholder="选择所属车间"
              onChange={setDeptId}
              onSelect={(picked: PickedDepartment | null) => {
                if (picked) {
                  setDeptLabel(picked.name)
                  form.setFieldsValue({
                    workshop_code: picked.code,
                    workshop_name: picked.name,
                  })
                }
              }}
            />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="workshop_name" label="车间名称" rules={[{ required: true, message: '请填写车间名称' }]}>
              <Input />
            </Form.Item>
            <Form.Item name="workshop_code" label="车间编码">
              <Input placeholder="hr.departments.code" />
            </Form.Item>
          </div>
          <Form.Item
            name="standard_waste_name"
            label="危废标准名称"
            rules={[{ required: true, message: '请填写危废名称' }]}
          >
            <Input placeholder="例如：废活性炭（支持简称自动转换）" />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="weight_kg" label="入库重量" rules={[{ required: true, message: '请填写重量' }]}>
              <InputNumber className="w-full" min={0.001} step={1} />
            </Form.Item>
            <Form.Item name="unit" label="单位">
              <Input />
            </Form.Item>
          </div>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <VoidRecordModal
        open={Boolean(voidTarget)}
        title="作废危废入库记录"
        onCancel={() => setVoidTarget(null)}
        onConfirm={handleVoid}
      />
    </PageContainer>
  )
}
