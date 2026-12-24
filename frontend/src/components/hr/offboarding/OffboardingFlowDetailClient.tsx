'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Alert, Button, Checkbox, DatePicker, Descriptions, Form, Input, InputNumber, Modal, Select, Space, Typography } from 'antd'
import {
  BellOutlined,
  CheckCircleOutlined,
  DownloadOutlined,
  FileAddOutlined,
  InboxOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import dayjs from 'dayjs'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { UserLabel } from '@/components/common/UserAvatar'
import {
  PageContainer,
  PageHeader,
  SectionCard,
  StatusBadge,
} from '@/components/ui'
import {
  archiveOffboardingFlowAction,
  closeOffboardingFlowAction,
  generateOffboardingCertificateAction,
  sendOffboardingRemindAction,
  syncSingleOffboardingFlowAction,
  updateOffboardingAfterAction,
  updateOffboardingPersonInfoAction,
  voidOffboardingCertificateAction,
} from '@/actions/hr'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import { downloadOffboardingCertificate, fetchOffboardingFlowDetail } from '@/lib/api/client/hr'
import {
  getStatusMeta,
  OFFBOARDING_AFTER_ACTION_STATUS,
  OFFBOARDING_ALERT_TYPE,
  OFFBOARDING_FLOW_STATUS,
  OFFBOARDING_NODE_STATUS,
} from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingFlowDetail } from '@/types/hr'
import OffboardingClearancePanel from './OffboardingClearancePanel'

interface OffboardingFlowDetailClientProps {
  initialFlow: OffboardingFlowDetail
}

function fmtTime(val: string | null | undefined): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

export default function OffboardingFlowDetailClient({ initialFlow }: OffboardingFlowDetailClientProps) {
  const access = useOffboardingAccess()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [certModalOpen, setCertModalOpen] = useState(false)
  const [voidCertId, setVoidCertId] = useState<string | null>(null)
  const [remindOpen, setRemindOpen] = useState(false)
  const [missingList, setMissingList] = useState<string[]>(initialFlow.missing_fields ?? [])

  const [personForm] = Form.useForm<{
    gender?: string
    position?: string
    position_level?: string
    personnel_identity?: string
    group_classification?: string
    education?: string
    age?: number
    hire_date?: dayjs.Dayjs
    leave_date?: dayjs.Dayjs
    id_card_no?: string
    sync_to_onboarding?: boolean
    sla_paused_reason?: string
  }>()
  const [certForm] = Form.useForm<{ reason?: string }>()
  const [voidForm] = Form.useForm<{ reason: string }>()
  const [remindForm] = Form.useForm<{ message?: string; include_leader?: boolean }>()

  const query = useQuery({
    queryKey: queryKeys.hrOffboardingFlowDetail(initialFlow.id),
    queryFn: () => fetchOffboardingFlowDetail(initialFlow.id),
    initialData: initialFlow,
    staleTime: 0,
  })

  const flow = query.data ?? initialFlow
  const statusMeta = getStatusMeta(OFFBOARDING_FLOW_STATUS, flow.status)
  const hasCurrentCert = (flow.certificates ?? []).some((c) => c.is_current)

  const refresh = async () => {
    const res = await query.refetch()
    if (res.data) {
      setMissingList(res.data.missing_fields ?? [])
    }
  }

  const runAction = async (fn: () => Promise<void>) => {
    setError(null)
    setBusy(true)
    try {
      await fn()
      await refresh()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const handleSavePersonInfo = async (values: {
    gender?: string
    position?: string
    position_level?: string
    personnel_identity?: string
    group_classification?: string
    education?: string
    age?: number
    hire_date?: dayjs.Dayjs
    leave_date?: dayjs.Dayjs
    id_card_no?: string
    sync_to_onboarding?: boolean
    sla_paused_reason?: string
  }) => {
    await runAction(async () => {
      await updateOffboardingPersonInfoAction(flow.id, {
        gender: values.gender,
        position: values.position,
        position_level: values.position_level,
        personnel_identity: values.personnel_identity,
        group_classification: values.group_classification,
        education: values.education,
        age: values.age,
        hire_date: values.hire_date ? values.hire_date.format('YYYY-MM-DD') : undefined,
        leave_date: values.leave_date ? values.leave_date.format('YYYY-MM-DD') : undefined,
        id_card_no: values.id_card_no || undefined,
        sync_to_onboarding: Boolean(values.sync_to_onboarding),
        sla_paused_reason: values.sla_paused_reason ?? undefined,
      })
      personForm.setFieldValue('id_card_no', undefined)
    })
  }

  const handleGenerateCert = async (values: { reason?: string }) => {
    await runAction(async () => {
      await generateOffboardingCertificateAction(flow.id, { reason: values.reason })
      setCertModalOpen(false)
      certForm.resetFields()
    })
  }

  const handleVoidCert = async (values: { reason: string }) => {
    if (!voidCertId) return
    await runAction(async () => {
      await voidOffboardingCertificateAction(voidCertId, { reason: values.reason })
      setVoidCertId(null)
      voidForm.resetFields()
    })
  }

  const handleRemind = async (values: { message?: string; include_leader?: boolean }) => {
    await runAction(async () => {
      await sendOffboardingRemindAction({
        flow_id: flow.id,
        message: values.message,
        include_leader: Boolean(values.include_leader),
      })
      setRemindOpen(false)
      remindForm.resetFields()
    })
  }

  if (query.isError && !query.data) {
    return (
      <PageContainer variant="detail">
        <PageHeader
          title="离职流程详情"
          breadcrumbs={[
            { label: '人事管理', href: '/hr' },
            { label: '离职管理', href: '/hr/offboarding' },
            { label: '离职流程', href: '/hr/offboarding/flows' },
            { label: '详情' },
          ]}
        />
        <DataUnavailable title="流程详情加载失败" onRetry={() => void query.refetch()} />
      </PageContainer>
    )
  }

  return (
    <PageContainer variant="detail">
      <PageHeader
        title={`${flow.name || '离职流程'}（${flow.flow_no}）`}
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '离职流程', href: '/hr/offboarding/flows' },
          { label: flow.flow_no },
        ]}
        actions={
          <Space size="small" wrap>
            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
            {flow.is_stuck && <StatusBadge tone="error">卡点 {flow.stuck_workdays} 工作日</StatusBadge>}
            {access.canManage && flow.feishu_instance_code && (
              <Button
                icon={<SyncOutlined />}
                loading={busy}
                onClick={() => void runAction(() => syncSingleOffboardingFlowAction(flow.id).then(() => undefined))}
              >
                同步飞书
              </Button>
            )}
            {access.canManage && (flow.status === 'closing' || flow.status === 'clearance_in_progress') && (
              <Button
                type="primary"
                icon={<CheckCircleOutlined />}
                loading={busy}
                onClick={() => void runAction(() => closeOffboardingFlowAction(flow.id, {}).then(() => undefined))}
              >
                确认办结
              </Button>
            )}
            {access.canManage && flow.status === 'closed' && (
              <Button
                icon={<InboxOutlined />}
                loading={busy}
                onClick={() => void runAction(() => archiveOffboardingFlowAction(flow.id).then(() => undefined))}
              >
                归档
              </Button>
            )}
          </Space>
        }
      />

      {Boolean(error) && <ErrorAlert error={error} />}

      {missingList.length > 0 && flow.status !== 'closed' && flow.status !== 'archived' && (
        <Alert
          type="warning"
          showIcon
          title={`办结前需补录以下信息：${missingList.join('、')}`}
        />
      )}

      {/* 摘要条 */}
      <SectionCard title="流程摘要">
        <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }}>
          <Descriptions.Item label="员工">
            <UserLabel name={flow.name || '—'} avatarSize="small" />
          </Descriptions.Item>
          <Descriptions.Item label="离职类别">{flow.leave_category || '—'}</Descriptions.Item>
          <Descriptions.Item label="提交时部门（冻结）">
            <span>
              {[flow.org_snapshot?.department_level1 || flow.department_level1, flow.org_snapshot?.department_level2 || flow.department_level2]
                .filter(Boolean)
                .join(' / ') || '—'}
            </span>
          </Descriptions.Item>
          <Descriptions.Item label="最后工作日">{flow.leave_date || flow.expect_leave_date || '—'}</Descriptions.Item>
          <Descriptions.Item label="当前节点">{flow.current_node_name || '—'}</Descriptions.Item>
          <Descriptions.Item label="当前责任人">
            {(flow.next_owner_names ?? []).length > 0 ? (flow.next_owner_names ?? []).join('、') : '—'}
          </Descriptions.Item>
          <Descriptions.Item label="当前轮次">第 {flow.current_round} 轮</Descriptions.Item>
          <Descriptions.Item label="离职台账">
            {flow.departure_record_id ? (
              <Link href="/hr/offboarding" className="text-[var(--brand-primary)]">
                已回流台账
              </Link>
            ) : (
              '未生成'
            )}
          </Descriptions.Item>
        </Descriptions>
      </SectionCard>

      {/* 主区 2/3 + 侧栏 1/3 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* 审批节点时间线（TC-01 / TC-08 / TC-11） */}
          <SectionCard
            title="审批进度"
            subtitle={
              flow.department_changed_since_submit
                ? '审批链取自提交时组织关系（员工提交后发生部门调动）'
                : '审批链取自提交时组织关系'
            }
          >
            {(flow.nodes ?? []).length === 0 ? (
              <Typography.Text type="secondary">暂无飞书审批节点记录</Typography.Text>
            ) : (
              <div className="space-y-2">
                {(flow.nodes ?? []).map((node) => {
                  const nMeta = getStatusMeta(OFFBOARDING_NODE_STATUS, node.status)
                  return (
                    <div
                      key={node.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-soft)] px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-medium text-[var(--text-primary)]">
                          R{node.round}-{node.seq} {node.node_name}
                        </span>
                        <StatusBadge tone={nMeta.tone}>{nMeta.label}</StatusBadge>
                        {node.owner_name && <UserLabel name={node.owner_name} avatarSize="small" />}
                        {node.is_overdue && <StatusBadge tone="error">超时</StatusBadge>}
                      </div>
                      <div className="text-[var(--text-tertiary)]">
                        {fmtTime(node.entered_at)} → {fmtTime(node.finished_at)}
                        {node.comment ? ` · ${node.comment}` : ''}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {(flow.previous_rejected_rounds ?? []).length > 0 && (
              <div className="mt-4 space-y-2">
                <Typography.Text strong>历史被驳回审批单</Typography.Text>
                {(flow.previous_rejected_rounds ?? []).map((prev) => (
                  <div key={prev.flow_id} className="rounded-lg bg-[var(--color-surface-soft)] px-4 py-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{prev.flow_no}</span>
                      <StatusBadge tone="error">历史驳回</StatusBadge>
                      <span className="text-[var(--text-tertiary)]">{fmtTime(prev.submitted_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {/* 物资清退 10 节点（TC-03 / TC-12） */}
          <OffboardingClearancePanel
            flowStatus={flow.status}
            items={flow.clearance_items ?? []}
            canClearance={access.canClearance}
            canManage={access.canManage}
            onChanged={refresh}
          />

          {/* 离职后 4 项待办（TC-05） */}
          <SectionCard title="离职后待办（4 项）">
            {(flow.after_actions ?? []).length === 0 ? (
              <Typography.Text type="secondary">办结后自动生成社保减员、公积金封存、档案转递、离职证明归档。</Typography.Text>
            ) : (
              <div className="space-y-2">
                {(flow.after_actions ?? []).map((act) => {
                  const aMeta = getStatusMeta(OFFBOARDING_AFTER_ACTION_STATUS, act.status)
                  return (
                    <div
                      key={act.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-soft)] px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-medium">{act.action_label || act.action_type}</span>
                        <StatusBadge tone={aMeta.tone}>{aMeta.label}</StatusBadge>
                        {act.owner_name && <UserLabel name={act.owner_name} avatarSize="small" />}
                        <span className="text-[var(--text-tertiary)]">截止：{act.due_date || '—'}</span>
                      </div>
                      {access.canAction && act.status !== 'done' && (
                        <Button
                          size="small"
                          type="link"
                          loading={busy}
                          onClick={() =>
                            void runAction(() =>
                              updateOffboardingAfterAction(act.id, { status: 'done' }).then(() => undefined),
                            )
                          }
                        >
                          标记完成
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>

          {/* 离职证明版本（TC-06） */}
          <SectionCard
            title="离职证明版本"
            extra={
              access.canCertificate && (flow.status === 'closed' || flow.status === 'archived') ? (
                <Button
                  type="primary"
                  size="small"
                  icon={<FileAddOutlined />}
                  onClick={() => {
                    certForm.resetFields()
                    setCertModalOpen(true)
                  }}
                >
                  {hasCurrentCert ? '重开新版本' : '生成离职证明'}
                </Button>
              ) : undefined
            }
          >
            {(flow.certificates ?? []).length === 0 ? (
              <Typography.Text type="secondary">尚未生成离职证明。</Typography.Text>
            ) : (
              <div className="space-y-2">
                {(flow.certificates ?? []).map((cert) => (
                  <div
                    key={cert.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-soft)] px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-medium">
                        V{cert.version} · {cert.certificate_no}
                      </span>
                      <StatusBadge tone={cert.is_current ? 'success' : 'neutral'}>
                        {cert.is_current ? '当前有效' : '已作废'}
                      </StatusBadge>
                      {cert.void_reason && (
                        <span className="text-[var(--text-tertiary)]">作废原因：{cert.void_reason}</span>
                      )}
                    </div>
                    {access.canCertificate && (
                      <Space size="small">
                        <Button
                          size="small"
                          type="link"
                          icon={<DownloadOutlined />}
                          onClick={() => void downloadOffboardingCertificate(cert.id, cert.file_name)}
                        >
                          下载 Word
                        </Button>
                        {cert.is_current && (
                          <Button
                            size="small"
                            type="link"
                            danger
                            onClick={() => {
                              setVoidCertId(cert.id)
                              voidForm.resetFields()
                            }}
                          >
                            作废
                          </Button>
                        )}
                      </Space>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        {/* 右侧 1/3：信息补录 + 催办记录 */}
        <div className="space-y-4">
          <SectionCard title="人员信息补录（TC-10）" subtitle={flow.has_id_card ? `身份证：${flow.id_card_masked}` : '身份证号待补录'}>
            <Form
              form={personForm}
              layout="vertical"
              initialValues={{
                gender: flow.gender ?? undefined,
                position: flow.position ?? undefined,
                position_level: flow.position_level ?? undefined,
                personnel_identity: flow.personnel_identity ?? undefined,
                group_classification: flow.group_classification ?? undefined,
                education: flow.education ?? undefined,
                age: flow.age ?? undefined,
                hire_date: flow.hire_date ? dayjs(flow.hire_date) : undefined,
                leave_date: flow.leave_date ? dayjs(flow.leave_date) : undefined,
                sla_paused_reason: flow.sla_paused_reason ?? undefined,
                sync_to_onboarding: true,
              }}
              onFinish={handleSavePersonInfo}
            >
              <Form.Item name="id_card_no" label="身份证号（留空不改）">
                <Input placeholder="例：440402199501011234" />
              </Form.Item>
              <Form.Item name="sync_to_onboarding" valuePropName="checked">
                <Checkbox>同步回写入职台账</Checkbox>
              </Form.Item>
              <Form.Item name="gender" label="性别">
                <Select allowClear options={[{ label: '男', value: '男' }, { label: '女', value: '女' }]} />
              </Form.Item>
              <Form.Item name="position" label="岗位">
                <Input placeholder="例：工艺工程师" />
              </Form.Item>
              <Form.Item name="education" label="学历">
                <Select
                  allowClear
                  options={['博士', '硕士', '本科', '大专', '大专以下'].map((v) => ({ label: v, value: v }))}
                />
              </Form.Item>
              <Form.Item name="age" label="年龄">
                <InputNumber className="w-full" min={16} max={100} />
              </Form.Item>
              <Form.Item name="hire_date" label="入职日期">
                <DatePicker className="w-full" />
              </Form.Item>
              <Form.Item name="leave_date" label="最后工作日">
                <DatePicker className="w-full" />
              </Form.Item>
              <Form.Item name="sla_paused_reason" label="SLA 暂停原因（安环部体检）">
                <Input placeholder="例：职业健康体检排队中" />
              </Form.Item>
              {access.canManage && (
                <Button type="primary" htmlType="submit" loading={busy} block>
                  保存补录信息
                </Button>
              )}
            </Form>
          </SectionCard>

          <SectionCard
            title="催办记录"
            extra={
              access.canManage ? (
                <Button size="small" icon={<BellOutlined />} onClick={() => setRemindOpen(true)}>
                  手动催办
                </Button>
              ) : undefined
            }
          >
            {(flow.alerts ?? []).length === 0 ? (
              <Typography.Text type="secondary">暂无催办记录</Typography.Text>
            ) : (
              <div className="space-y-2">
                {(flow.alerts ?? []).map((a) => {
                  const tMeta = getStatusMeta(OFFBOARDING_ALERT_TYPE, a.alert_type)
                  return (
                    <div key={a.id} className="rounded-lg bg-[var(--color-surface-soft)] px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge tone={tMeta.tone}>{tMeta.label}</StatusBadge>
                        <StatusBadge tone={a.status === 'sent' ? 'success' : 'error'}>
                          {a.status === 'sent' ? '已发送' : '失败'}
                        </StatusBadge>
                      </div>
                      <div className="mt-1 text-[var(--text-tertiary)]">
                        接收人：{a.target_name || a.target_open_id} · {fmtTime(a.sent_at)}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      <Modal
        title={hasCurrentCert ? '重开离职证明（将作废当前版本）' : '生成离职证明'}
        open={certModalOpen}
        onCancel={() => setCertModalOpen(false)}
        onOk={() => certForm.submit()}
        confirmLoading={busy}
      >
        <Form form={certForm} layout="vertical" onFinish={handleGenerateCert}>
          <Form.Item
            name="reason"
            label="生成/重开原因"
            rules={hasCurrentCert ? [{ required: true, message: '重开必须填写原因' }] : undefined}
          >
            <Input.TextArea rows={3} placeholder="例：首次开具 / 信息修正重开" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="作废离职证明"
        open={Boolean(voidCertId)}
        onCancel={() => setVoidCertId(null)}
        onOk={() => voidForm.submit()}
        confirmLoading={busy}
      >
        <Form form={voidForm} layout="vertical" onFinish={handleVoidCert}>
          <Form.Item name="reason" label="作废原因" rules={[{ required: true, message: '请填写作废原因' }]}>
            <Input.TextArea rows={3} placeholder="例：内容勘误" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="手动催办"
        open={remindOpen}
        onCancel={() => setRemindOpen(false)}
        onOk={() => remindForm.submit()}
        confirmLoading={busy}
      >
        <Form form={remindForm} layout="vertical" onFinish={handleRemind}>
          <Form.Item name="include_leader" valuePropName="checked">
            <Checkbox>同时抄送部门上级</Checkbox>
          </Form.Item>
          <Form.Item name="message" label="催办内容">
            <Input.TextArea rows={3} placeholder="例：请尽快完成节点处理" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}
