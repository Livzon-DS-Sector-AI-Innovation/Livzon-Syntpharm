'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Alert,
  App,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useQuery } from '@tanstack/react-query'
import dayjs from 'dayjs'

import { fetchOffboardingFlowDetail } from '@/lib/api/client/hr'
import {
  archiveOffboardingFlow,
  closeOffboardingFlow,
  createOffboardingCertificate,
  remindOffboarding,
  syncOffboardingFlow,
  updateOffboardingAfterAction,
  updateOffboardingClearance,
  updateOffboardingPersonInfo,
  voidOffboardingCertificate,
} from '@/actions/hr'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import {
  isOffboardingMockEnabled,
  mockCloseFlow,
  mockCreateCertificate,
  mockFlowDetail,
  mockSetAccountDisabled,
  mockSignClearance,
  mockVoidCertificate,
} from '@/lib/hr/offboardingMock'
import { PERM } from '@/lib/permissions/codes'
import type {
  OffboardingAfterAction,
  OffboardingClearanceItem,
  OffboardingFlowDetail,
  OffboardingNode,
} from '@/types/hr'
import {
  EDUCATION_OPTIONS,
  GROUP_CLASSIFICATION_OPTIONS,
  PERSONNEL_IDENTITY_OPTIONS,
  POSITION_LEVEL_OPTIONS,
  toOptions,
} from './onboardingOptions'
import OffboardingAuditRecords from './OffboardingAuditRecords'
import OffboardingNodeTimeline, {
  NODE_STATUS_LABEL,
  formatHours,
  formatNodeTime as formatTime,
} from './OffboardingNodeTimeline'
import OffboardingStatusChain from './OffboardingStatusChain'

interface Props {
  initialDetail: OffboardingFlowDetail
}

const NODE_TYPE_LABEL: Record<string, string> = {
  apply: '发起',
  approval: '审批',
  confirm: '确认',
}

const AFTER_STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  processing: '处理中',
  done: '已完成',
  cancelled: '已取消',
}

const AFTER_STATUS_COLOR: Record<string, string> = {
  pending: 'default',
  processing: 'blue',
  done: 'green',
  cancelled: 'default',
}

export default function OffboardingFlowDetailClient({ initialDetail }: Props) {
  const router = useRouter()
  const { message } = App.useApp()
  const access = useOffboardingAccess()
  const mockEnabled = isOffboardingMockEnabled()
  const [certificateModalOpen, setCertificateModalOpen] = useState(false)
  const [voidModalOpen, setVoidModalOpen] = useState(false)
  const [activeCertificateId, setActiveCertificateId] = useState<string | null>(null)
  const [signTarget, setSignTarget] = useState<OffboardingClearanceItem | null>(null)
  const [remarkTarget, setRemarkTarget] = useState<OffboardingAfterAction | null>(null)
  const [loading, setLoading] = useState(false)
  const [nodeView, setNodeView] = useState<'table' | 'timeline'>('table')
  const [roundFilter, setRoundFilter] = useState<number | 'all'>('all')
  const [activeTab, setActiveTab] = useState('nodes')
  const [personForm] = Form.useForm()
  const [certificateForm] = Form.useForm()
  const [voidForm] = Form.useForm()
  const [signForm] = Form.useForm()
  const [remarkForm] = Form.useForm()

  const { data, refetch, isFetching } = useQuery({
    queryKey: ['hr-offboarding-flow', initialDetail.id, mockEnabled],
    queryFn: () =>
      mockEnabled ? Promise.resolve(mockFlowDetail(initialDetail.id)) : fetchOffboardingFlowDetail(initialDetail.id),
    initialData: initialDetail,
    staleTime: 0,
    refetchInterval: mockEnabled ? false : 60_000,
  })

  const detail = data ?? initialDetail

  const run = async (task: () => Promise<unknown>, success: string) => {
    if (mockEnabled) {
      message.info('演示数据：该操作不会写入，接入后端后即可生效。')
      return
    }
    setLoading(true)
    try {
      await task()
      message.success(success)
      await refetch()
    } catch (error) {
      message.error(error instanceof Error ? error.message : '操作失败')
    } finally {
      setLoading(false)
    }
  }

  const rounds = useMemo(
    () => Array.from(new Set(detail.nodes.map((node) => node.round))).sort((a, b) => a - b),
    [detail.nodes],
  )

  const filteredNodes = useMemo(
    () => (roundFilter === 'all' ? detail.nodes : detail.nodes.filter((node) => node.round === roundFilter)),
    [detail.nodes, roundFilter],
  )

  const clearance = useMemo(
    () => [...detail.clearance_items].sort((a, b) => a.seq - b.seq),
    [detail.clearance_items],
  )

  const previousUnsigned = (item: OffboardingClearanceItem) =>
    item.seq > 1 ? clearance.find((row) => row.seq === item.seq - 1 && !row.signed) : undefined

  const blocking = useMemo(() => {
    if (!clearance.length) return null
    const blocked = clearance.find((item) => {
      if (item.signed) return false
      const previous = clearance.find((row) => row.seq === item.seq - 1)
      return !!previous && !previous.signed
    })
    if (!blocked) return null
    return { blocked, previous: clearance.find((row) => row.seq === blocked.seq - 1) }
  }, [clearance])

  const missingFields = detail.missing_fields ?? []
  const clearanceIncomplete = clearance.some((item) => !item.signed)
  const canClose =
    ['closing', 'clearance_in_progress'].includes(detail.status) &&
    missingFields.length === 0 &&
    !clearanceIncomplete
  const ledgerWritten = ['closed', 'archived'].includes(detail.status) && !!detail.departure_record_id

  const handleClose = async () => {
    if (missingFields.length) {
      message.warning(`办结前需补齐：${missingFields.join('、')}`)
      setActiveTab('person')
      return
    }
    if (clearanceIncomplete) {
      message.warning(
        `清退未完成（${clearance.filter((item) => item.signed).length}/${clearance.length}），请全部签字后再办结`,
      )
      setActiveTab('clearance')
      return
    }
    if (mockEnabled) {
      const result = mockCloseFlow(detail.id)
      if (!result) {
        message.error('办结失败：请检查缺失字段或当前状态')
        return
      }
      message.success(`已办结并回写台账（${result.ledger_record_no}）`)
      await refetch()
      return
    }
    await run(() => closeOffboardingFlow(detail.id), '已办结并回写台账')
  }

  const handleSignSubmit = async (values: { signer_name: string; sign_method: string; remark?: string }) => {
    if (!signTarget) return
    if (mockEnabled) {
      const result = mockSignClearance(detail.id, signTarget.id)
      if (!result.ok) {
        message.warning(result.reason ?? '暂不可签字')
        return
      }
      message.success('已签字，流程进入下一节点')
      setSignTarget(null)
      await refetch()
      return
    }
    await run(
      () =>
        updateOffboardingClearance(signTarget.id, {
          action: 'sign',
          sign_method: values.sign_method,
          signer_name: values.signer_name,
          remark: values.remark || undefined,
        }),
      '已签字，流程进入下一节点',
    )
    setSignTarget(null)
  }

  const handleCertificateCreate = async (reason?: string) => {
    if (mockEnabled) {
      mockCreateCertificate(detail.id, reason)
      message.success('已生成新版本，旧版自动作废')
      setCertificateModalOpen(false)
      await refetch()
      return
    }
    await run(() => createOffboardingCertificate(detail.id, reason), '离职证明已生成')
    setCertificateModalOpen(false)
  }

  const handleCertificateVoid = async (reason: string) => {
    if (!activeCertificateId) return
    if (mockEnabled) {
      mockVoidCertificate(detail.id, activeCertificateId, reason)
      message.success('已作废')
      setVoidModalOpen(false)
      await refetch()
      return
    }
    await run(() => voidOffboardingCertificate(activeCertificateId, reason), '已作废')
    setVoidModalOpen(false)
  }

  const handleAccountToggle = async (row: OffboardingClearanceItem) => {
    const disabled = !row.account_disabled
    if (mockEnabled) {
      mockSetAccountDisabled(detail.id, row.id, disabled)
      message.success(disabled ? '已登记账号停用并回写停用时间' : '已撤销停用标记')
      await refetch()
      return
    }
    await run(
      () => updateOffboardingClearance(row.id, { action: disabled ? 'disable_account' : 'enable_account' }),
      disabled ? '已登记账号停用' : '已撤销停用标记',
    )
  }

  const nodeColumns: ColumnsType<OffboardingNode> = [
    { title: '序', dataIndex: 'seq', width: 50 },
    { title: '节点', dataIndex: 'node_name', width: 150 },
    {
      title: '类型',
      dataIndex: 'node_type',
      width: 80,
      render: (value: string) => NODE_TYPE_LABEL[value] ?? value,
    },
    { title: '处理人', dataIndex: 'owner_name', width: 110, render: (value?: string | null) => value ?? '—' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: string) => (
        <Tag color={value === 'rejected' ? 'red' : value === 'active' ? 'blue' : value === 'approved' ? 'green' : undefined}>
          {NODE_STATUS_LABEL[value] ?? value}
        </Tag>
      ),
    },
    {
      title: '进入时间',
      dataIndex: 'entered_at',
      width: 165,
      render: (value?: string | null) => formatTime(value),
    },
    {
      title: '完成时间',
      dataIndex: 'finished_at',
      width: 165,
      render: (value?: string | null) => formatTime(value),
    },
    {
      title: '停留',
      dataIndex: 'elapsed_hours',
      width: 100,
      render: (value?: number | null) => formatHours(value),
    },
    {
      title: '时限',
      dataIndex: 'deadline_at',
      width: 165,
      render: (value: string | null, row) => (
        <Space size={4}>
          <span>{formatTime(value)}</span>
          {row.is_overdue ? <Tag color="red">超时</Tag> : null}
        </Space>
      ),
    },
    { title: '意见', dataIndex: 'comment', render: (value?: string | null) => value || '—' },
  ]

  const clearanceColumns: ColumnsType<OffboardingClearanceItem> = [
    { title: '序', dataIndex: 'seq', width: 50 },
    { title: '节点', dataIndex: 'node_name', width: 150 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 120,
      render: (value: string, row) => {
        const previous = row.seq > 1 ? clearance.find((item) => item.seq === row.seq - 1 && !item.signed) : undefined
        return (
          <Space size={4} wrap>
            <Tag>{NODE_STATUS_LABEL[value] ?? value}</Tag>
            {previous && !row.signed ? <Tag color="orange">等待前序</Tag> : null}
          </Space>
        )
      },
    },
    {
      title: '签字',
      key: 'signed',
      width: 170,
      render: (_, row) =>
        row.signed ? (
          <span>
            {row.signer_name ?? '—'}
            <div className="text-xs text-gray-500">
              {formatTime(row.signed_at)}
              {row.sign_method === 'paper' ? ' · 纸质' : ' · 线上'}
            </div>
          </span>
        ) : (
          <span className="text-gray-400">未签字</span>
        ),
    },
    {
      title: '账号停用',
      key: 'account',
      width: 150,
      render: (_, row) =>
        row.account_disabled ? (
          <span>
            <Tag color="green">已停用</Tag>
            <div className="text-xs text-gray-500">{formatTime(row.account_disabled_at)}</div>
            {row.related_systems?.length ? (
              <div className="text-xs text-gray-500">{row.related_systems.join('、')}</div>
            ) : null}
          </span>
        ) : (
          <Tag>未停用</Tag>
        ),
    },
    { title: '备注', dataIndex: 'remark', width: 160, render: (value?: string | null) => value || '—' },
    {
      title: '操作',
      key: 'actions',
      width: 250,
      render: (_, row) => {
        const previous = previousUnsigned(row)
        const blocked = !!previous
        const signDisabled = !row.can_operate || row.signed || blocked
        return (
          <Space wrap size={4}>
            <Tooltip title={blocked ? `未签字不得进入下一节点，请等待「${previous?.node_name}」完成` : undefined}>
              <Button
                size="small"
                type="primary"
                disabled={signDisabled}
                onClick={() => {
                  setSignTarget(row)
                  signForm.setFieldsValue({
                    signer_name: row.signer_name ?? detail.name,
                    sign_method: 'online',
                    remark: row.remark ?? undefined,
                  })
                }}
              >
                签字
              </Button>
            </Tooltip>
            <Popconfirm
              title="确认退回该清退节点？"
              disabled={!row.can_operate || row.signed}
              onConfirm={() => run(() => updateOffboardingClearance(row.id, { action: 'return' }), '已退回')}
            >
              <Button size="small" danger disabled={!row.can_operate || row.signed}>
                退回
              </Button>
            </Popconfirm>
            <Button size="small" disabled={!row.can_operate} onClick={() => handleAccountToggle(row)}>
              {row.account_disabled ? '撤销停用' : '登记停用'}
            </Button>
          </Space>
        )
      },
    },
  ]

  const afterActionColumns: ColumnsType<OffboardingAfterAction> = [
    { title: '后续手续', dataIndex: 'action_label', width: 140 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: string) => (
        <Tag color={AFTER_STATUS_COLOR[value]}>{AFTER_STATUS_LABEL[value] ?? value}</Tag>
      ),
    },
    { title: '责任人', dataIndex: 'owner_name', width: 110, render: (value?: string | null) => value ?? '—' },
    { title: '要求完成', dataIndex: 'due_date', width: 120, render: (value?: string | null) => value ?? '—' },
    {
      title: '完成时间',
      dataIndex: 'completed_at',
      width: 165,
      render: (value?: string | null) => formatTime(value),
    },
    { title: '备注', dataIndex: 'remark', width: 180, render: (value?: string | null) => value || '—' },
    {
      title: '操作',
      key: 'actions',
      width: 230,
      render: (_, row) => (
        <Space wrap size={4}>
          <Button
            size="small"
            type="primary"
            disabled={row.status === 'done'}
            onClick={() => run(() => updateOffboardingAfterAction(row.id, { status: 'done' }), '待办已完成')}
          >
            标记完成
          </Button>
          <Button
            size="small"
            disabled={row.status === 'processing' || row.status === 'done'}
            onClick={() => run(() => updateOffboardingAfterAction(row.id, { status: 'processing' }), '已改为处理中')}
          >
            处理中
          </Button>
          <Button
            size="small"
            onClick={() => {
              setRemarkTarget(row)
              remarkForm.setFieldsValue({ remark: row.remark ?? undefined })
            }}
          >
            备注
          </Button>
          <Button
            size="small"
            danger
            disabled={row.status === 'cancelled' || row.status === 'done'}
            onClick={() => run(() => updateOffboardingAfterAction(row.id, { status: 'cancelled' }), '待办已取消')}
          >
            取消
          </Button>
        </Space>
      ),
    },
  ]

  const savePersonInfo = async () => {
    const values = await personForm.validateFields()
    const payload: Record<string, unknown> = {
      position_level: values.position_level || null,
      personnel_identity: values.personnel_identity || null,
      group_classification: values.group_classification || null,
      education: values.education || null,
      age: values.age ?? null,
      id_card_no: values.id_card_no || null,
      leave_date: values.leave_date ? values.leave_date.format('YYYY-MM-DD') : null,
      social_insurance_end_month: values.social_insurance_end_month || null,
      housing_fund_end_month: values.housing_fund_end_month || null,
    }
    Object.keys(payload).forEach((key) => {
      if (payload[key] === null) delete payload[key]
    })
    await run(() => updateOffboardingPersonInfo(detail.id, payload), '人员信息已保存')
  }

  const statusAllowsClose = ['closing', 'clearance_in_progress'].includes(detail.status)
  const signedCount = clearance.filter((item) => item.signed).length

  return (
    <div className="space-y-4">
      {mockEnabled ? (
        <Alert
          type="warning"
          showIcon
          message="当前为演示数据"
          description="该流程为内置演示流程，所有写操作只提示、不落库；设置 NEXT_PUBLIC_HR_OFFBOARDING_MOCK=0 可关闭。"
        />
      ) : null}

      <Card
        title={
          <Space wrap>
            <span>{detail.name}</span>
            <Tag color="blue">{detail.status_label}</Tag>
            <span className="text-sm text-gray-500">{detail.flow_no}</span>
            {detail.source === 'feishu_sync' ? <Tag>飞书同步</Tag> : null}
            {detail.source === 'manual_backfill' ? <Tag color="orange">人工补建</Tag> : null}
          </Space>
        }
        extra={
          <Space wrap>
            <Button onClick={() => router.push('/hr/offboarding/in-progress')}>返回列表</Button>
            <PermissionGate code={PERM.offboardingManage}>
              <Button
                loading={loading || isFetching}
                disabled={!detail.feishu_instance_code}
                onClick={() => run(() => syncOffboardingFlow(detail.id), '已从飞书刷新')}
              >
                刷新同步
              </Button>
            </PermissionGate>
            <PermissionGate code={PERM.offboardingManage}>
              <Button
                onClick={() =>
                  run(
                    () => remindOffboarding({ flow_id: detail.id, node_scope: 'approval', node_seq: 0 }),
                    '已发送催办',
                  )
                }
              >
                催办
              </Button>
            </PermissionGate>
            <PermissionGate code={PERM.offboardingManage}>
              <Tooltip
                title={
                  statusAllowsClose && !canClose
                    ? missingFields.length
                      ? `办结前需补齐：${missingFields.join('、')}，点击可去人员信息补齐`
                      : `清退未完成（${clearance.filter((item) => item.signed).length}/${clearance.length}），请全部签字后再办结`
                    : undefined
                }
              >
                <Popconfirm
                  title="办结后将自动写入离职台账并生成四项待办，确认办结？"
                  disabled={!statusAllowsClose}
                  onConfirm={handleClose}
                >
                  <Button type="primary" disabled={!statusAllowsClose} loading={loading}>
                    办结
                  </Button>
                </Popconfirm>
              </Tooltip>
            </PermissionGate>
            <PermissionGate code={PERM.offboardingManage}>
              <Popconfirm
                title="归档后不再随飞书同步，确认归档？"
                disabled={detail.status !== 'closed'}
                onConfirm={() => run(() => archiveOffboardingFlow(detail.id), '已归档')}
              >
                <Button disabled={detail.status !== 'closed'}>归档</Button>
              </Popconfirm>
            </PermissionGate>
          </Space>
        }
      >
        <div className="mb-4">
          <OffboardingStatusChain status={detail.status} statusLabel={detail.status_label} />
        </div>
        <Descriptions column={{ xs: 1, md: 3 }} size="small" bordered>
          <Descriptions.Item label="部门">
            {detail.department_level1}
            {detail.department_level2 ? ` / ${detail.department_level2}` : ''}
          </Descriptions.Item>
          <Descriptions.Item label="岗位">{detail.position}</Descriptions.Item>
          <Descriptions.Item label="离职类别">{detail.leave_category}</Descriptions.Item>
          <Descriptions.Item label="入职日期">{detail.hire_date}</Descriptions.Item>
          <Descriptions.Item label="最后工作日">{detail.leave_date ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="当前节点">{detail.current_node_name ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="进入时间">{formatTime(detail.current_node_entered_at)}</Descriptions.Item>
          <Descriptions.Item label="停留时长">{formatHours(detail.elapsed_hours)}</Descriptions.Item>
          <Descriptions.Item label="下一责任人">
            {detail.next_owner_names?.length ? detail.next_owner_names.join('、') : '—'}
          </Descriptions.Item>
          <Descriptions.Item label="飞书实例号" span={2}>
            {detail.feishu_instance_code ?? '—'}
          </Descriptions.Item>
          <Descriptions.Item label="最后同步">{formatTime(detail.last_synced_at)}</Descriptions.Item>
        </Descriptions>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
          <Tag color="blue">取自提交时组织关系</Tag>
          <span>
            快照时间：{detail.org_snapshot?.captured_at ? formatTime(detail.org_snapshot.captured_at) : '提交时'}
            ，后续组织调整不影响本流程的审批人与部门。
          </span>
        </div>
        {detail.missing_fields && detail.missing_fields.length > 0 ? (
          <Alert
            className="mt-3"
            type="warning"
            showIcon
            message={`办结前需补齐：${detail.missing_fields.join('、')}`}
            description="缺失字段会导致办结被阻断。请到「人员信息」页签补录后再次办结，流程不会丢失。"
            action={
              <Button size="small" onClick={() => setActiveTab('person')}>
                去补齐
              </Button>
            }
          />
        ) : null}
        {detail.sync_error ? <Alert className="mt-3" type="error" showIcon message={detail.sync_error} /> : null}
      </Card>

      {ledgerWritten ? (
        <Alert
          type="success"
          showIcon
          message="已回写离职台账"
          description={
            <span>
              台账记录号：<strong>{detail.departure_record_id}</strong> · 回写时间：{formatTime(detail.closed_at)}
              {mockEnabled ? '（演示数据，真实写入待后端）' : ''}
            </span>
          }
          action={
            <PermissionGate code={PERM.departureRecordsRead}>
              <Button size="small" onClick={() => router.push('/hr/offboarding')}>
                查看台账
              </Button>
            </PermissionGate>
          }
        />
      ) : null}

      {blocking ? (
        <Alert
          type="warning"
          showIcon
          message={`清退串行阻断：第 ${blocking.blocked.seq} 节点「${blocking.blocked.node_name}」暂不可提交`}
          description={`请等待第 ${blocking.previous?.seq} 节点「${blocking.previous?.node_name}」完成签字；未签字不能进入下一节点。`}
        />
      ) : null}

      <Card>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'nodes',
              label: `流程节点记录（${detail.nodes.length}）`,
              children: (
                <div className="space-y-3">
                  <Space wrap>
                    <Segmented
                      value={nodeView}
                      onChange={(value) => setNodeView(value as 'table' | 'timeline')}
                      options={[
                        { label: '表格', value: 'table' },
                        { label: '时间线', value: 'timeline' },
                      ]}
                    />
                    {rounds.length > 1 ? (
                      <Select
                        style={{ width: 140 }}
                        value={roundFilter}
                        onChange={(value) => setRoundFilter(value)}
                        options={[
                          { value: 'all', label: '全部轮次' },
                          ...rounds.map((round) => ({ value: round, label: `第 ${round} 轮` })),
                        ]}
                      />
                    ) : null}
                    <span className="text-xs text-gray-500">节点与审核意见来自飞书同步</span>
                  </Space>
                  {nodeView === 'table' ? (
                    <Table<OffboardingNode>
                      rowKey={(row) => `${row.round}-${row.seq}`}
                      size="small"
                      pagination={false}
                      scroll={{ x: 1200 }}
                      columns={nodeColumns}
                      dataSource={filteredNodes}
                    />
                  ) : (
                    <OffboardingNodeTimeline nodes={filteredNodes} />
                  )}
                </div>
              ),
            },
            {
              key: 'audit',
              label: '审核记录',
              children: <OffboardingAuditRecords nodes={detail.nodes} />,
            },
            {
              key: 'clearance',
              label: `物资清退（${signedCount}/${clearance.length}）`,
              children: clearance.length ? (
                <div className="space-y-3">
                  <Alert
                    type="info"
                    showIcon
                    message="清退按序串行：未签字不能进入下一节点"
                    description="部门负责人 → 部门考勤员 → 网络管理员 → 宿舍管理员 → 培训主管 → 财务 → 薪酬主管 → 招聘主管 → 员工或委托人 → 人事行政部。"
                  />
                  <Table<OffboardingClearanceItem>
                    rowKey="id"
                    size="small"
                    pagination={false}
                    scroll={{ x: 1200 }}
                    columns={clearanceColumns}
                    dataSource={clearance}
                  />
                </div>
              ) : (
                <Empty description="审批通过后自动生成 10 个清退节点" />
              ),
            },
            {
              key: 'person',
              label: '人员信息',
              children: (
                <Form
                  form={personForm}
                  layout="vertical"
                  className="max-w-4xl"
                  disabled={!access.canManage}
                  initialValues={{
                    position_level: detail.position_level ?? undefined,
                    personnel_identity: detail.personnel_identity ?? undefined,
                    group_classification: detail.group_classification ?? undefined,
                    education: detail.education ?? undefined,
                    age: detail.age ?? undefined,
                    leave_date: detail.leave_date ? dayjs(detail.leave_date) : undefined,
                    social_insurance_end_month: detail.social_insurance_end_month ?? undefined,
                    housing_fund_end_month: detail.housing_fund_end_month ?? undefined,
                  }}
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <Form.Item name="position_level" label="岗位层级">
                      <Select allowClear options={toOptions(POSITION_LEVEL_OPTIONS)} />
                    </Form.Item>
                    <Form.Item name="personnel_identity" label="人员身份">
                      <Select allowClear options={toOptions(PERSONNEL_IDENTITY_OPTIONS)} />
                    </Form.Item>
                    <Form.Item name="group_classification" label="集团月报表分类">
                      <Select allowClear options={toOptions(GROUP_CLASSIFICATION_OPTIONS)} />
                    </Form.Item>
                    <Form.Item name="education" label="学历">
                      <Select allowClear options={toOptions(EDUCATION_OPTIONS)} />
                    </Form.Item>
                    <Form.Item name="age" label="年龄">
                      <InputNumber min={16} max={100} style={{ width: '100%' }} />
                    </Form.Item>
                    <Form.Item
                      name="id_card_no"
                      label="身份证号"
                      tooltip={detail.id_card_no_masked ? `已存：${detail.id_card_no_masked}` : '加密存储，仅脱敏展示'}
                    >
                      <Input placeholder={detail.id_card_no_masked ?? '待补录'} maxLength={18} />
                    </Form.Item>
                    <Form.Item name="leave_date" label="最后工作日">
                      <DatePicker style={{ width: '100%' }} />
                    </Form.Item>
                    <Form.Item name="social_insurance_end_month" label="社保终止月份">
                      <Input placeholder="YYYY-MM" maxLength={7} />
                    </Form.Item>
                    <Form.Item name="housing_fund_end_month" label="公积金终止月份">
                      <Input placeholder="YYYY-MM" maxLength={7} />
                    </Form.Item>
                  </div>
                  <PermissionGate code={PERM.offboardingManage}>
                    <Button type="primary" loading={loading} onClick={savePersonInfo}>
                      保存人员信息
                    </Button>
                  </PermissionGate>
                </Form>
              ),
            },
            {
              key: 'certificate',
              label: '离职证明',
              children: (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-5">
                    <div>
                      <span className="text-gray-500">姓名：</span>
                      {detail.name}
                    </div>
                    <div>
                      <span className="text-gray-500">性别：</span>
                      {detail.gender}
                    </div>
                    <div>
                      <span className="text-gray-500">身份证号：</span>
                      {detail.id_card_no_masked ?? '—'}
                    </div>
                    <div>
                      <span className="text-gray-500">入职日期：</span>
                      {detail.hire_date}
                    </div>
                    <div>
                      <span className="text-gray-500">离职日期：</span>
                      {detail.leave_date ?? '—'}
                    </div>
                  </div>
                  <PermissionGate code={PERM.offboardingCertificate}>
                    <Button
                      type="primary"
                      disabled={!['closing', 'closed', 'archived'].includes(detail.status)}
                      onClick={() => {
                        certificateForm.resetFields()
                        setCertificateModalOpen(true)
                      }}
                    >
                      生成离职证明
                    </Button>
                  </PermissionGate>
                  <Table
                    rowKey="id"
                    size="small"
                    pagination={false}
                    dataSource={detail.certificates}
                    columns={[
                      { title: '版本', dataIndex: 'version', width: 70, render: (value: number) => `V${value}` },
                      {
                        title: '状态',
                        key: 'status',
                        width: 100,
                        render: (_, row) => (row.is_current ? <Tag color="green">当前</Tag> : <Tag>已作废</Tag>),
                      },
                      { title: '重开原因', dataIndex: 'reason', render: (value?: string | null) => value || '—' },
                      {
                        title: '作废时间',
                        dataIndex: 'voided_at',
                        width: 170,
                        render: (value?: string | null) => formatTime(value),
                      },
                      {
                        title: '作废原因',
                        dataIndex: 'void_reason',
                        render: (value?: string | null) => value || '—',
                      },
                      {
                        title: '生成时间',
                        dataIndex: 'generated_at',
                        width: 170,
                        render: (value: string | null) => formatTime(value),
                      },
                      {
                        title: '操作',
                        key: 'actions',
                        width: 200,
                        render: (_, row) => (
                          <PermissionGate code={PERM.offboardingCertificate}>
                            <Space>
                              {mockEnabled ? (
                                <a onClick={() => message.info('演示数据：下载接口接入后可用')}>下载</a>
                              ) : (
                                <a href={`/api/v1/hr/offboarding/certificates/${row.id}/download`}>下载</a>
                              )}
                              {row.is_current ? (
                                <Button
                                  size="small"
                                  danger
                                  onClick={() => {
                                    setActiveCertificateId(row.id)
                                    voidForm.resetFields()
                                    setVoidModalOpen(true)
                                  }}
                                >
                                  作废
                                </Button>
                              ) : null}
                            </Space>
                          </PermissionGate>
                        ),
                      },
                    ]}
                  />
                </div>
              ),
            },
            {
              key: 'after-actions',
              label: `离职后手续（${detail.after_actions.length}）`,
              children: detail.after_actions.length ? (
                <div className="space-y-3">
                  <Alert
                    type="info"
                    showIcon
                    message="办结后自动生成四项后续手续"
                    description="社保减员、公积金封存、档案转移、离职证明归档，由责任人跟进状态与回执。"
                  />
                  <Table<OffboardingAfterAction>
                    rowKey="id"
                    size="small"
                    pagination={false}
                    scroll={{ x: 1100 }}
                    columns={afterActionColumns}
                    dataSource={detail.after_actions}
                  />
                </div>
              ) : (
                <Empty description="办结后自动生成社保减员、公积金封存、档案转移、证明归档四项手续" />
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="清退签字"
        open={signTarget !== null}
        onCancel={() => setSignTarget(null)}
        onOk={async () => {
          const values = await signForm.validateFields()
          await handleSignSubmit(values)
        }}
        confirmLoading={loading}
      >
        <Form form={signForm} layout="vertical">
          <Form.Item label="节点">
            <Input value={signTarget?.node_name} disabled />
          </Form.Item>
          <Form.Item name="signer_name" label="签字人" rules={[{ required: true, message: '请填写签字人' }]}>
            <Input maxLength={64} />
          </Form.Item>
          <Form.Item name="sign_method" label="签字方式" rules={[{ required: true, message: '请选择签字方式' }]}>
            <Select
              options={[
                { value: 'online', label: '线上签字' },
                { value: 'paper', label: '纸质签字后补录' },
              ]}
            />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={3} maxLength={255} showCount />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="后续手续备注"
        open={remarkTarget !== null}
        onCancel={() => setRemarkTarget(null)}
        onOk={async () => {
          if (!remarkTarget) return
          const values = await remarkForm.validateFields()
          await run(
            () => updateOffboardingAfterAction(remarkTarget.id, { remark: values.remark }),
            '备注已保存',
          )
          if (!mockEnabled) setRemarkTarget(null)
        }}
        confirmLoading={loading}
      >
        <Form form={remarkForm} layout="vertical">
          <Form.Item label="手续">
            <Input value={remarkTarget?.action_label} disabled />
          </Form.Item>
          <Form.Item name="remark" label="备注" rules={[{ max: 255, message: '最多 255 个字符' }]}>
            <Input.TextArea rows={4} maxLength={255} showCount placeholder="如：已办理减员，回执见附件" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="生成离职证明"
        open={certificateModalOpen}
        onCancel={() => setCertificateModalOpen(false)}
        onOk={async () => {
          const values = await certificateForm.validateFields()
          await handleCertificateCreate(values.reason || undefined)
        }}
        confirmLoading={loading}
      >
        <Form form={certificateForm} layout="vertical">
          <Form.Item
            name="reason"
            label="重开原因"
            extra="首次生成可留空；已有证明时必填，旧版将自动作废"
            rules={
              detail.certificates.some((item) => item.is_current)
                ? [{ required: true, message: '已有离职证明，请填写重开原因' }]
                : []
            }
          >
            <Input placeholder="如：姓名录入有误，重新开具" maxLength={255} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="作废离职证明"
        open={voidModalOpen}
        onCancel={() => setVoidModalOpen(false)}
        onOk={async () => {
          const values = await voidForm.validateFields()
          await handleCertificateVoid(values.reason)
        }}
        confirmLoading={loading}
      >
        <Form form={voidForm} layout="vertical">
          <Form.Item name="reason" label="作废原因" rules={[{ required: true, message: '请填写作废原因' }]}>
            <Input maxLength={255} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}