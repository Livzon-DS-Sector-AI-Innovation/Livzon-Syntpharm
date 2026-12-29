'use client'

import { useState } from 'react'
import { Button, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import {
  createQcReminderRecipientAction,
  deleteQcReminderRecipientAction,
  updateQcReminderRecipientAction,
} from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import DepartmentTreeSelect, { type PickedDepartment } from '@/components/common/DepartmentTreeSelect'
import PersonSelect, { type PickedPerson } from '@/components/common/PersonSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useListRefresh } from '@/hooks/useListRefresh'
import { fetchQcEquipmentRecipientsClient } from '@/lib/api/client/qc-equipment'
import { queryKeys } from '@/lib/query/keys'
import type { QcReminderRecipientItem } from '@/types/qc-equipment'

interface ReminderRecipientsPanelProps {
  canManage: boolean
}

export function ReminderRecipientsPanel({ canManage }: ReminderRecipientsPanelProps) {
  const { message } = useAppError()
  const [modalOpen, setModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<unknown>(null)
  const [form] = Form.useForm()
  const refresh = useListRefresh()

  const scopeType = Form.useWatch('scope_type', form) as 'team' | 'global_engineering' | undefined
  const teamName = Form.useWatch('team_name', form) as string | undefined
  const userName = Form.useWatch('user_name', form) as string | undefined

  const query = useQuery({
    queryKey: queryKeys.qcEquipmentRecipients(),
    queryFn: () => fetchQcEquipmentRecipientsClient(),
  })

  const handleCreate = async (values: {
    scope_type: 'team' | 'global_engineering'
    team_dept_id?: string | null
    team_name?: string | null
    cal_type: 'all' | 'external' | 'internal'
    role_tag: 'qc_owner' | 'engineering_calibrator'
    user_id: string
    user_name: string
  }) => {
    setSubmitting(true)
    setSubmitError(null)
    try {
      await createQcReminderRecipientAction({
        scope_type: values.scope_type,
        team_dept_id: values.scope_type === 'team' ? (values.team_dept_id ?? null) : null,
        team_name: values.scope_type === 'team' ? (values.team_name ?? null) : null,
        cal_type: values.cal_type,
        role_tag: values.role_tag,
        user_id: values.user_id,
        user_name: values.user_name,
        is_active: true,
      })
      message.success('提醒接收人已添加')
      form.resetFields()
      setModalOpen(false)
      await refresh([queryKeys.qcEquipmentRecipients()])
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
      await refresh([queryKeys.qcEquipmentRecipients()])
    } catch {
      message.error('更新失败')
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteQcReminderRecipientAction(id)
      message.success('已删除接收人配置')
      await refresh([queryKeys.qcEquipmentRecipients()])
    } catch {
      message.error('删除失败')
    }
  }

  if (query.isError) {
    return <DataUnavailable error={query.error} onRetry={() => void query.refetch()} />
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm text-[var(--ant-color-text-secondary)]">
          推送时自动合并「设备自身 QC 负责人 + 所属班组配置人 + 全局设备工程部校准人」（自动去重）。提醒天数与定时时间请在「质量管理 → 模块配置」维护。
        </span>
        {canManage ? (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.setFieldsValue({ scope_type: 'team', cal_type: 'all', role_tag: 'qc_owner' })
              setSubmitError(null)
              setModalOpen(true)
            }}
          >
            新增接收人规则
          </Button>
        ) : null}
      </div>

      <Table<QcReminderRecipientItem>
        rowKey="id"
        size="small"
        loading={query.isLoading}
        dataSource={query.data ?? []}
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
                  width: 90,
                  render: (_: unknown, record: QcReminderRecipientItem) => (
                    <Popconfirm title="确认删除此接收人规则？" onConfirm={() => void handleDelete(record.id)}>
                      <Button type="link" danger size="small">
                        删除
                      </Button>
                    </Popconfirm>
                  ),
                },
              ]
            : []),
        ]}
      />

      <Modal
        open={modalOpen}
        title="新增校准提醒接收人规则"
        onCancel={() => setModalOpen(false)}
        footer={null}
        destroyOnHidden
      >
        {submitError ? <ErrorAlert error={submitError} className="mb-3" /> : null}
        <Form form={form} layout="vertical" onFinish={handleCreate}>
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
          <Form.Item
            name="user_id"
            label="飞书接收人"
            rules={[{ required: true, message: '请选择已绑定飞书的接收人' }]}
            getValueFromEvent={(p: PickedPerson | null) => p?.id ?? null}
          >
            <PersonSelect
              feishuBoundOnly
              label={userName}
              placeholder="搜索选择接收人"
              onSelect={(person) => {
                form.setFieldValue('user_name', person?.name ?? '')
              }}
            />
          </Form.Item>
          <Form.Item name="user_name" hidden>
            <Input />
          </Form.Item>
          <div className="flex justify-end">
            <Space>
              <Button onClick={() => setModalOpen(false)}>取消</Button>
              <Button type="primary" htmlType="submit" loading={submitting}>
                确认添加
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>
    </div>
  )
}
