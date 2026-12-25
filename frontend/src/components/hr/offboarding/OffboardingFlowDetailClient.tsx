'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Alert, Button, Descriptions, Space, Typography } from 'antd'
import { ArrowLeftOutlined, DownloadOutlined, SyncOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { UserLabel } from '@/components/common/UserAvatar'
import {
  PageContainer,
  PageHeader,
  SectionCard,
  StatusBadge,
} from '@/components/ui'
import { syncSingleOffboardingFlowAction } from '@/actions/hr'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import { downloadOffboardingCertificate, fetchOffboardingFlowDetail } from '@/lib/api/client/hr'
import {
  getStatusMeta,
  OFFBOARDING_AFTER_ACTION_STATUS,
  OFFBOARDING_ALERT_TYPE,
  OFFBOARDING_FLOW_STATUS,
} from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingFlowDetail } from '@/types/hr'
import OffboardingClearancePanel from './OffboardingClearancePanel'
import OffboardingFlowTimeline from './OffboardingFlowTimeline'

interface OffboardingFlowDetailClientProps {
  initialFlow: OffboardingFlowDetail
}

function fmtTime(val: string | null | undefined): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

/**
 * 离职流程详情：当前阶段为只读查看。
 * 平台内不提供编辑（人员补录、清退签字、办结/归档、离职证明生成/作废、催办）入口，
 * 仅保留「同步飞书」拉最新进度与离职证明下载。
 */
export default function OffboardingFlowDetailClient({ initialFlow }: OffboardingFlowDetailClientProps) {
  const access = useOffboardingAccess()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const query = useQuery({
    queryKey: queryKeys.hrOffboardingFlowDetail(initialFlow.id),
    queryFn: () => fetchOffboardingFlowDetail(initialFlow.id),
    initialData: initialFlow,
    staleTime: 0,
  })

  const flow = query.data ?? initialFlow
  const statusMeta = getStatusMeta(OFFBOARDING_FLOW_STATUS, flow.status)
  const missingList = flow.missing_fields ?? []

  const runAction = async (fn: () => Promise<void>) => {
    setError(null)
    setBusy(true)
    try {
      await fn()
      await query.refetch()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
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
          actions={
            <Link href="/hr/offboarding/flows">
              <Button icon={<ArrowLeftOutlined />}>返回列表</Button>
            </Link>
          }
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
            <Link href="/hr/offboarding/flows">
              <Button icon={<ArrowLeftOutlined />}>返回列表</Button>
            </Link>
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
          <Descriptions.Item label="创建时间">{fmtTime(flow.created_at)}</Descriptions.Item>
          <Descriptions.Item label="更新时间">{fmtTime(flow.updated_at)}</Descriptions.Item>
        </Descriptions>
      </SectionCard>

      {/* 主区 2/3 + 侧栏 1/3 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* 审批节点线性串联（只读） */}
          <SectionCard
            title="审批进度"
            subtitle={
              flow.department_changed_since_submit
                ? '审批链取自提交时组织关系（员工提交后发生部门调动）'
                : '审批链取自提交时组织关系'
            }
          >
            <OffboardingFlowTimeline nodes={flow.nodes ?? []} />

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

          {/* 物资清退 10 节点（只读串联） */}
          <OffboardingClearancePanel items={flow.clearance_items ?? []} />

          {/* 离职后 4 项待办（只读） */}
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
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>

          {/* 离职证明版本（只读，可下载） */}
          <SectionCard title="离职证明版本">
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
                      </Space>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        {/* 右侧 1/3：人员信息（只读） + 催办记录（只读） */}
        <div className="space-y-4">
          <SectionCard title="人员信息" subtitle={flow.has_id_card ? `身份证：${flow.id_card_masked}` : '身份证号待补录'}>
            <Descriptions size="small" column={1}>
              <Descriptions.Item label="性别">{flow.gender || '—'}</Descriptions.Item>
              <Descriptions.Item label="岗位">{flow.position || '—'}</Descriptions.Item>
              <Descriptions.Item label="岗位层级">{flow.position_level || '—'}</Descriptions.Item>
              <Descriptions.Item label="人员身份">{flow.personnel_identity || '—'}</Descriptions.Item>
              <Descriptions.Item label="集团月报表分类">{flow.group_classification || '—'}</Descriptions.Item>
              <Descriptions.Item label="学历">{flow.education || '—'}</Descriptions.Item>
              <Descriptions.Item label="年龄">{flow.age ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="入职日期">{flow.hire_date || '—'}</Descriptions.Item>
              <Descriptions.Item label="最后工作日">{flow.leave_date || flow.expect_leave_date || '—'}</Descriptions.Item>
              <Descriptions.Item label="SLA 暂停原因">{flow.sla_paused_reason || '—'}</Descriptions.Item>
            </Descriptions>
          </SectionCard>

          <SectionCard title="催办记录">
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
    </PageContainer>
  )
}
