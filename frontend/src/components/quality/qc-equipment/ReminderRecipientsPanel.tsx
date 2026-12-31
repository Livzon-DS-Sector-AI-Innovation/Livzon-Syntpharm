'use client'

import { useState } from 'react'
import { Button, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import {
  batchCreateQcReminderRecipientsAction,
  deleteQcReminderRecipientAction,
  updateQcReminderRecipientAction,
} from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import DepartmentTreeSelect, { type PickedDepartment } from '@/components/common/DepartmentTreeSelect'
import PersonSelect, { PersonMultiSelect, type PickedPerson } from '@/components/common/PersonSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useListRefresh } from '@/hooks/useListRefresh'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { fetchQcEquipmentRecipientsClient } from '@/lib/api/client/qc-equipment'
import { queryKeys } from '@/lib/query/keys'
import type { QcReminderRecipientItem } from '@/types/qc-equipment'

interface ReminderRecipientsPanelProps {
  canManage: boolean
}

export function ReminderRecipientsPanel({ canManage }: ReminderRecipientsPanelProps) {
  const { message, showError } = useAppError()
  const isMobile = useIsMobile()
  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<QcReminderRecipientItem | null>(null)
  const [selectedPersons, setSelectedPersons] = useState<PickedPerson[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<unknown>(null)
  const [form] = Form.useForm()
  const refresh = useListRefresh()

  const scopeType = Form.useWatch('scope_type', form) as 'team' | 'global_engineering' | undefined
  const teamName = Form.useWatch('team_name', form) as string | undefined
  const editUserName = Form.useWatch('user_name', form) as string | undefined

  const query = useQuery({
    queryKey: queryKeys.qcEquipmentRecipients(),
    queryFn: () => fetchQcEquipmentRecipientsClient(),
  })

  const refreshAll = async () => {
    await refresh([queryKeys.qcEquipmentRecipients(), queryKeys.qcEquipmentAuditLogs()])
  }

  const openCreateModal = () => {
    setEditingItem(null)
    setSelectedPersons([])
    setSubmitError(null)
    form.resetFields()
    form.setFieldsValue({ scope_type: 'team', cal_type: 'all', role_tag: 'qc_owner' })
    setModalOpen(true)
  }

  const openEditModal = (record: QcReminderRecipientItem) => {
    setEditingItem(record)
    setSelectedPersons([])
    setSubmitError(null)
    form.setFieldsValue({
      scope_type: record.scope_type,
      team_dept_id: record.team_dept_id ?? undefined,
      team_name: record.team_name ?? undefined,
      cal_type: record.cal_type,
      role_tag: record.role_tag,
      user_id: record.user_id,
      user_name: record.user_name,
    })
    setModalOpen(true)
  }

  const handleSubmit = async (values: {
    scope_type: 'team' | 'global_engineering'
    team_dept_id?: string | null
    team_name?: string | null
    cal_type: 'all' | 'external' | 'internal'
    role_tag: 'qc_owner' | 'engineering_calibrator'
    user_id?: string
    user_name?: string
  }) => {
    setSubmitting(true)
    setSubmitError(null)
    try {
      if (editingItem) {
        await updateQcReminderRecipientAction(editingItem.id, {
          scope_type: values.scope_type,
          team_dept_id: values.scope_type === 'team' ? (values.team_dept_id ?? null) : null,
          team_name: values.scope_type === 'team' ? (values.team_name ?? null) : null,
          cal_type: values.cal_type,
          role_tag: values.role_tag,
          user_id: values.user_id,
          user_name: values.user_name,
        })
        message.success('提醒接收人规则已更新')
      } else {
        if (selectedPersons.length === 0) {
          message.warning('请至少选择一名已绑定飞书的接收人')
          setSubmitting(false)
          return
        }
        const created = await batchCreateQcReminderRecipientsAction({
          scope_type: values.scope_type,
          team_dept_id: values.scope_type === 'team' ? (values.team_dept_id ?? null) : null,
          team_name: values.scope_type === 'team' ? (values.team_name ?? null) : null,
          cal_type: values.cal_type,
          role_tag: values.role_tag,
          users: selectedPersons.map((p) => ({ user_id: p.id, user_name: p.name })),
          is_active: true,
        })
        if (created.length === 0) {
          message.info('所选人员规则均已存在，未重复添加')
        } else {
          message.success(`已添加 ${created.length} 条提醒接收人规则`)
        }
      }
      form.resetFields()
      setSelectedPersons([])
      setEditingItem(null)
      setModalOpen(false)
      await refreshAll()
    } catch (err) {
      setSubmitError(err)
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleActive = async (item: QcReminderRecipientItem, active: boolean) => {
    try {
      await updateQcReminderRecipientAction(item.id, { is_active: active })
      message.success(active ? '已启用' : '已停用')
      await refreshAll()
    } catch (err) {
      showError(err)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteQcReminderRecipientAction(id)
      message.success('已删除接收人配置')
      await refreshAll()
    } catch (err) {
      showError(err)
    }
  }

  if (query.isError) {
    return <DataUnavailable error={query.error} onRetry={() => void query.refetch()} />
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-[var(--ant-color-text-secondary)]">
          推送时自动合并「设备自身 QC 负责人 + 所属班组配置人 + 全局设备工程部校准人」（自动去重）。提前提醒天数与复催频次可在「校准到期看板 → 配置提醒规则」维护。
        </span>
        {canManage ? (
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal}>
            新增接收人规则（支持多选）
          </Button>
        ) : null}
      </div>

      <Table<QcReminderRecipientItem>
        rowKey="id"
        size="small"
        loading={query.isLoading}
        dataSource={query.data ?? []}
        scroll={isMobile ? { x: 'max-content' } : undefined}
        pagination={false}
        columns={[
          {
            title: '规则范围',
            dataIndex: 'scope_type',
            width: 140,
            render: (v: string) =>
              v === 'global_engineering' ? <Tag color="processing">全局设备工程部</Tag> : <Tag>按班组匹配</Tag>,
          },
          {
            title: '归属班组',
            dataIndex: 'team_name',
            width: 160,
            render: (v: string | null) => v || '全班组适用',
          },
          {
            title: '校准类型',
            dataIndex: 'cal_type',
            width: 110,
            render: (v: string) => (v === 'external' ? '仅外部校准' : v === 'internal' ? '仅内部校准' : '外校+内校'),
          },
          {
            title: '岗位角色',
            dataIndex: 'role_tag',
            width: 140,
            render: (v: string) => (v === 'engineering_calibrator' ? '设备工程部校准人' : 'QC设备负责人'),
          },
          {
            title: '接收人',
            dataIndex: 'user_name',
            width: 160,
            render: (v: string) => <UserLabel name={v} avatarSize={22} />,
          },
          {
            title: '状态',
            dataIndex: 'is_active',
            width: 90,
            render: (v: boolean, record) =>
              canManage ? (
                <Switch size="small" checked={v} onChange={(checked) => void handleToggleActive(record, checked)} />
              ) : (
                <Tag color={v ? 'success' : 'default'}>{v ? '启用' : '停用'}</Tag>
              ),
          },
          ...(canManage
            ? [
                {
                  title: '操作',
                  key: 'actions',
                  width: 130,
                  render: (_: unknown, record: QcReminderRecipientItem) => (
                    <Space size={4}>
                      <Button type="link" size="small" onClick={() => openEditModal(record)}>
                        编辑
                      </Button>
                      <Popconfirm title="确认删除此接收人规则？" onConfirm={() => void handleDelete(record.id)}>
                        <Button type="link" danger size="small">
                          删除
                        </Button>
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]
            : []),
        ]}
      />

      <Modal
        open={modalOpen}
        title={editingItem ? '编辑校准提醒接收人规则' : '新增校准提醒接收人规则（支持多选）'}
        width={isMobile ? 'calc(100vw - 32px)' : undefined}
        onCancel={() => setModalOpen(false)}
        footer={null}
        destroyOnHidden
      >
        {submitError ? <ErrorAlert error={submitError} className="mb-3" /> : null}
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item name="scope_type" label="规则范围" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'team', label: '按班组匹配（通知对应班组设备）' },
                { value: 'global_engineering', label: '全局设备工程部（通知全部班组对应校准类型）' },
              ]}
            />
          </Form.Item>
          {scopeType !== 'global_engineering' ? (
            <>
              <Form.Item
                name="team_dept_id"
                label="归属班组"
                rules={[{ required: true, message: '请选择归属班组' }]}
              >
                <DepartmentTreeSelect
                  label={teamName}
                  placeholder="从飞书组织树选择班组"
                  onSelect={(dept: PickedDepartment | null) => {
                    form.setFieldValue('team_name', dept?.name ?? null)
                  }}
                />
              </Form.Item>
              <Form.Item name="team_name" hidden>
                <Input />
              </Form.Item>
            </>
          ) : null}
          <Form.Item name="cal_type" label="适用校准类型" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'all', label: '外部校准 + 内部校准' },
                { value: 'external', label: '仅外部校准' },
                { value: 'internal', label: '仅内部校准' },
              ]}
            />
          </Form.Item>
          <Form.Item name="role_tag" label="岗位标识" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'qc_owner', label: 'QC 设备负责人' },
                { value: 'engineering_calibrator', label: '设备工程部校准人员' },
              ]}
            />
          </Form.Item>

          {editingItem ? (
            <>
              <Form.Item
                name="user_id"
                label="飞书接收人"
                rules={[{ required: true, message: '请选择已绑定飞书的接收人' }]}
                getValueFromEvent={(p: PickedPerson | null) => p?.id ?? null}
              >
                <PersonSelect
                  feishuBoundOnly
                  label={editUserName}
                  placeholder="搜索选择接收人"
                  onSelect={(person) => {
                    form.setFieldValue('user_name', person?.name ?? '')
                  }}
                />
              </Form.Item>
              <Form.Item name="user_name" hidden>
                <Input />
              </Form.Item>
            </>
          ) : (
            <Form.Item label="飞书接收人（可多选）" required>
              <PersonMultiSelect
                feishuBoundOnly
                value={selectedPersons.map((p) => p.id)}
                labels={selectedPersons.map((p) => p.name)}
                placeholder="搜索姓名，可一次多选批量添加"
                onChange={(persons) => setSelectedPersons(persons)}
              />
            </Form.Item>
          )}

          <div className="flex justify-end">
            <Space>
              <Button onClick={() => setModalOpen(false)}>取消</Button>
              <Button type="primary" htmlType="submit" loading={submitting}>
                {editingItem ? '保存修改' : '确认批量添加'}
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>
    </div>
  )
}
