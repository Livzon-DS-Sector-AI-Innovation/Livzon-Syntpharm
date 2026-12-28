'use client'

import { useState } from 'react'
import { Button, DatePicker, Drawer, Form, Input, InputNumber, Modal, Select, Space, Table, Timeline } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { BellOutlined, DownloadOutlined, HistoryOutlined, PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import dayjs, { type Dayjs } from 'dayjs'
import {
  createCarbonRecordAction,
  replaceCarbonRecordAction,
  runCarbonRemindersAction,
  updateCarbonRecordAction,
  voidCarbonRecordAction,
} from '@/actions/environment'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import DepartmentTreeSelect, { type PickedDepartment } from '@/components/common/DepartmentTreeSelect'
import { PersonSelect } from '@/components/common/PersonSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import { PageContainer, PageHeader, StatusBadge } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import { fetchCarbonHistories, fetchCarbonRecords, getCarbonExportUrl } from '@/lib/api/client/environment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { EnvActivatedCarbonItem, EnvCarbonReminderRunData } from '@/types/environment'
import { CARBON_STATUS_META } from './constants'
import VoidRecordModal from './VoidRecordModal'

interface CarbonFormValues {
  workshop_code: string
  workshop_name: string
  facility_name: string
  last_replaced_date: Dayjs
  cycle_days: number
  next_due_date?: Dayjs | null
  owner_user_id?: string | null
  owner_name?: string | null
  remark?: string
}

interface ReplaceFormValues {
  replaced_date: Dayjs
  cycle_days?: number
  next_due_date?: Dayjs | null
  remark?: string
}

export default function ActivatedCarbonClient() {
  const { message } = useAppError()
  const { can } = usePermission()
  const refresh = useListRefresh()
  const [form] = Form.useForm<CarbonFormValues>()
  const [replaceForm] = Form.useForm<ReplaceFormValues>()

  const canWrite = can(PERM.envCarbonWrite)
  const canVoid = can(PERM.envCarbonVoid)
  const canExport = can(PERM.envCarbonExport)

  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<EnvActivatedCarbonItem | null>(null)
  const [replaceTarget, setReplaceTarget] = useState<EnvActivatedCarbonItem | null>(null)
  const [historyTarget, setHistoryTarget] = useState<EnvActivatedCarbonItem | null>(null)
  const [voidTarget, setVoidTarget] = useState<EnvActivatedCarbonItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [runningReminder, setRunningReminder] = useState(false)

  const [deptId, setDeptId] = useState<string | null>(null)
  const [deptLabel, setDeptLabel] = useState<string | null>(null)
  const [ownerLabel, setOwnerLabel] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: queryKeys.envCarbonRecords({ status: statusFilter, keyword, page, pageSize }),
    queryFn: () =>
      fetchCarbonRecords({
        status: statusFilter,
        keyword: keyword.trim() || undefined,
        page,
        page_size: pageSize,
      }),
  })

  const historyQuery = useQuery({
    queryKey: queryKeys.envCarbonHistories(historyTarget?.id ?? null),
    queryFn: () => fetchCarbonHistories(historyTarget!.id),
    enabled: Boolean(historyTarget),
  })

  const invalidate = async () => {
    await refresh([queryKeys.envCarbonRecords(), queryKeys.envOverview])
  }

  const openCreate = () => {
    setEditing(null)
    setDeptId(null)
    setDeptLabel(null)
    setOwnerLabel(null)
    form.setFieldsValue({
      workshop_code: '',
      workshop_name: '',
      facility_name: '',
      last_replaced_date: dayjs(),
      cycle_days: 90,
      next_due_date: null,
      owner_user_id: null,
      owner_name: null,
      remark: '',
    })
    setModalOpen(true)
  }

  const openEdit = (row: EnvActivatedCarbonItem) => {
    setEditing(row)
    setDeptId(null)
    setDeptLabel(row.workshop_name)
    setOwnerLabel(row.owner_name ?? null)
    form.setFieldsValue({
      workshop_code: row.workshop_code,
      workshop_name: row.workshop_name,
      facility_name: row.facility_name,
      last_replaced_date: dayjs(row.last_replaced_date),
      cycle_days: row.cycle_days,
      next_due_date: dayjs(row.next_due_date),
      owner_user_id: row.owner_user_id ?? null,
      owner_name: row.owner_name ?? null,
      remark: row.remark ?? '',
    })
    setModalOpen(true)
  }

  const openReplace = (row: EnvActivatedCarbonItem) => {
    setReplaceTarget(row)
    replaceForm.setFieldsValue({
      replaced_date: dayjs(),
      cycle_days: row.cycle_days,
      next_due_date: null,
      remark: '',
    })
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      if (editing) {
        await updateCarbonRecordAction(editing.id, {
          workshop_code: values.workshop_code.trim(),
          workshop_name: values.workshop_name.trim(),
          facility_name: values.facility_name.trim(),
          last_replaced_date: values.last_replaced_date.format('YYYY-MM-DD'),
          cycle_days: values.cycle_days,
          next_due_date: values.next_due_date ? values.next_due_date.format('YYYY-MM-DD') : null,
          owner_user_id: values.owner_user_id ?? null,
          owner_name: values.owner_name ?? ownerLabel ?? null,
          remark: values.remark?.trim() || null,
        })
        message.success('已保存修改')
      } else {
        await createCarbonRecordAction({
          workshop_code: values.workshop_code.trim(),
          workshop_name: values.workshop_name.trim(),
          facility_name: values.facility_name.trim(),
          last_replaced_date: values.last_replaced_date.format('YYYY-MM-DD'),
          cycle_days: values.cycle_days,
          next_due_date: values.next_due_date ? values.next_due_date.format('YYYY-MM-DD') : null,
          owner_user_id: values.owner_user_id ?? null,
          owner_name: values.owner_name ?? ownerLabel ?? null,
          remark: values.remark?.trim() || null,
        })
        message.success('已新增活性炭换炭记录')
      }
      setModalOpen(false)
      await invalidate()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleReplace = async () => {
    if (!replaceTarget) return
    const values = await replaceForm.validateFields()
    setSaving(true)
    try {
      await replaceCarbonRecordAction(replaceTarget.id, {
        replaced_date: values.replaced_date.format('YYYY-MM-DD'),
        cycle_days: values.cycle_days,
        next_due_date: values.next_due_date ? values.next_due_date.format('YYYY-MM-DD') : null,
        remark: values.remark?.trim() || null,
      })
      message.success('已登记换炭并重新倒计时')
      setReplaceTarget(null)
      await invalidate()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '登记失败')
    } finally {
      setSaving(false)
    }
  }

  const handleVoid = async (reason: string) => {
    if (!voidTarget) return
    await voidCarbonRecordAction(voidTarget.id, reason)
    message.success('记录已作废')
    setVoidTarget(null)
    await invalidate()
  }

  const handleRunReminders = async () => {
    setRunningReminder(true)
    try {
      const res = (await runCarbonRemindersAction()) as { data?: EnvCarbonReminderRunData }
      const d = res?.data
      message.success(
        `扫描完成：共 ${d?.scanned ?? 0} 条，发出 30天提醒 ${d?.reminded_30d ?? 0} 条、15天提醒 ${d?.reminded_15d ?? 0} 条，标记逾期 ${d?.marked_overdue ?? 0} 条`,
      )
      await invalidate()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '执行提醒扫描失败')
    } finally {
      setRunningReminder(false)
    }
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="活性炭换炭管理"
        subtitle="登记各车间吸附设施换炭日期与周期，到期前 30 天与 15 天自动飞书提醒负责人（同期限不重复打扰），逾期持续标示。"
        actions={
          <Space>
            {canWrite && (
              <Button icon={<BellOutlined />} loading={runningReminder} onClick={handleRunReminders}>
                立即扫描提醒
              </Button>
            )}
            {canExport && (
              <Button icon={<DownloadOutlined />} href={getCarbonExportUrl({ status: statusFilter, keyword })}>
                导出 Excel
              </Button>
            )}
            {canWrite && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                新增设施
              </Button>
            )}
          </Space>
        }
      />

      <div className="space-y-3">
        <Space wrap>
          <Input.Search
            allowClear
            className="w-56"
            placeholder="搜索车间/吸附设施/负责人"
            onSearch={(v) => {
              setKeyword(v)
              setPage(1)
            }}
          />
          <Select
            allowClear
            className="w-36"
            placeholder="状态"
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v)
              setPage(1)
            }}
            options={[
              { label: '未到期', value: 'not_due' },
              { label: '已提醒(30天)', value: 'reminded_30d' },
              { label: '已提醒(15天)', value: 'reminded_15d' },
              { label: '已逾期', value: 'overdue' },
              { label: '已作废', value: 'voided' },
            ]}
          />
        </Space>

        {listQuery.isError ? (
          <DataUnavailable error={listQuery.error} onRetry={() => listQuery.refetch()} />
        ) : (
          <Table<EnvActivatedCarbonItem>
            rowKey="id"
            loading={listQuery.isLoading}
            dataSource={listQuery.data?.items ?? []}
            scroll={{ x: 1120 }}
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
              { title: '车间', dataIndex: 'workshop_name', width: 140 },
              { title: '吸附设施 / 点位', dataIndex: 'facility_name', width: 200 },
              { title: '本次换炭日期', dataIndex: 'last_replaced_date', width: 120 },
              { title: '换炭周期', dataIndex: 'cycle_days', width: 95, render: (v) => `${v} 天` },
              { title: '下次换炭期限', dataIndex: 'next_due_date', width: 120 },
              {
                title: '剩余天数',
                dataIndex: 'days_remaining',
                width: 110,
                render: (v: number | null | undefined, r) => {
                  if (r.status === 'voided' || v === null || v === undefined) return '-'
                  if (v < 0) return <StatusBadge tone="error">逾期 {Math.abs(v)} 天</StatusBadge>
                  if (v <= 15) return <StatusBadge tone="warning">剩余 {v} 天</StatusBadge>
                  if (v <= 30) return <StatusBadge tone="info">剩余 {v} 天</StatusBadge>
                  return <span>{v} 天</span>
                },
              },
              {
                title: '负责人',
                dataIndex: 'owner_name',
                width: 140,
                render: (_v, r) =>
                  r.owner_name ? (
                    <UserLabel name={r.owner_name} src={r.owner_avatar_thumb || r.owner_avatar_url || undefined} />
                  ) : (
                    '-'
                  ),
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 120,
                render: (v) => {
                  const m = CARBON_STATUS_META[String(v)] ?? { label: String(v), tone: 'neutral' as const }
                  return <StatusBadge tone={m.tone}>{m.label}</StatusBadge>
                },
              },
              {
                title: '操作',
                fixed: 'right',
                width: 210,
                render: (_v, r) => (
                  <Space size={4}>
                    {canWrite && r.status !== 'voided' && (
                      <Button type="link" size="small" onClick={() => openReplace(r)}>
                        登记换炭
                      </Button>
                    )}
                    <Button
                      type="link"
                      size="small"
                      icon={<HistoryOutlined />}
                      onClick={() => setHistoryTarget(r)}
                    >
                      历史
                    </Button>
                    {canWrite && r.status !== 'voided' && (
                      <Button type="link" size="small" onClick={() => openEdit(r)}>
                        编辑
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
        )}
      </div>

      <Modal
        open={modalOpen}
        title={editing ? '编辑活性炭设施' : '新增活性炭换炭设施'}
        confirmLoading={saving}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item label="选择车间（自动带出部门编码）">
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
            <Form.Item name="workshop_name" label="车间名称" rules={[{ required: true, message: '必填' }]}>
              <Input />
            </Form.Item>
            <Form.Item name="workshop_code" label="车间编码" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="hr.departments.code" />
            </Form.Item>
          </div>
          <Form.Item name="facility_name" label="吸附设施 / 点位" rules={[{ required: true, message: '必填' }]}>
            <Input placeholder="例如：合成一车间 RTO 前置活性炭箱 #1" />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="last_replaced_date" label="本次换炭日期" rules={[{ required: true }]}>
              <DatePicker className="w-full" />
            </Form.Item>
            <Form.Item name="cycle_days" label="换炭周期（天）" rules={[{ required: true }]}>
              <InputNumber className="w-full" min={1} max={3650} />
            </Form.Item>
          </div>
          <Form.Item name="next_due_date" label="下次换炭期限（留空按周期自动计算）">
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="owner_user_id" label="车间负责人（用于飞书到期提醒）">
            <PersonSelect
              label={ownerLabel}
              placeholder="搜索并选择负责人"
              onSelect={(p) => {
                setOwnerLabel(p?.name ?? null)
                form.setFieldValue('owner_name', p?.name ?? null)
              }}
            />
          </Form.Item>
          <Form.Item name="owner_name" hidden>
            <Input />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={Boolean(replaceTarget)}
        title={`登记换炭 · ${replaceTarget?.facility_name ?? ''}`}
        confirmLoading={saving}
        onOk={handleReplace}
        onCancel={() => setReplaceTarget(null)}
        destroyOnHidden
      >
        <Form form={replaceForm} layout="vertical">
          <Form.Item name="replaced_date" label="本次实际换炭日期" rules={[{ required: true }]}>
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="cycle_days" label="下轮换炭周期（天）">
            <InputNumber className="w-full" min={1} max={3650} />
          </Form.Item>
          <Form.Item name="next_due_date" label="指定下次期限（留空自动按新周期重算）">
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="remark" label="换炭说明">
            <Input.TextArea rows={2} placeholder="如更换批次、装填量等" />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`换炭历史记录 · ${historyTarget?.facility_name ?? ''}`}
        destroyOnHidden
      >
        {historyQuery.isError ? (
          <DataUnavailable error={historyQuery.error} onRetry={() => historyQuery.refetch()} />
        ) : (
          <Timeline
            items={(historyQuery.data ?? []).map((h) => ({
              key: h.id,
              children: (
                <div className="space-y-1">
                  <div className="text-sm font-medium">
                    换炭日期：{h.replaced_date} → 下次期限：{h.new_due_date}（周期 {h.cycle_days} 天）
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    登记人：{h.operator_name ?? '-'} {h.remark ? `· ${h.remark}` : ''}
                  </div>
                </div>
              ),
            }))}
          />
        )}
      </Drawer>

      <VoidRecordModal
        open={Boolean(voidTarget)}
        title="作废活性炭换炭记录"
        onCancel={() => setVoidTarget(null)}
        onConfirm={handleVoid}
      />
    </PageContainer>
  )
}
