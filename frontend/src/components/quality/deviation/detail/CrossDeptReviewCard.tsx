'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { UserLabel } from '@/components/common/UserAvatar'
import { PeopleNamesInline } from '../PersonInline'
import { formatError } from '@/lib/errors'
import { useCallback,
  useState } from 'react'
import {
  Button,
  Input,
  Modal,
  Space,
  Typography,
} from 'antd'
import { CheckCircleOutlined, ClockCircleOutlined, FileTextOutlined, RollbackOutlined } from '@ant-design/icons'
import { FieldHint, OverrideReasonField, StatusBadge } from '@/components/ui'
import { approveDeviationCrossDeptRow, rejectDeviationCrossDeptRow } from '@/actions/quality'
import type { DeviationAttachment, DeviationCrossDeptReviewer, DeviationLedgerDetail } from '@/types/quality'
import { AttachmentPreviewDrawer } from './AttachmentPreviewDrawer'
import { CountersignControls } from './CountersignControls'
import { InvestigationRecordForm } from './InvestigationRecordForm'
import { SectionCard } from './SectionCard'
import { isSectionVisible } from './detailSections'

const { Text } = Typography

interface CrossDeptReviewCardProps {
  ledger: DeviationLedgerDetail
  onUpdated: (ledger: DeviationLedgerDetail) => void
}

function formatTime(value?: string | null): string {
  if (!value) return ''
  return value.replace('T', ' ').slice(0, 16)
}

/**
 * 跨部门会签卡：每行两个节点——① 部门调查（行内调查人提交调查记录）→ ② 部门负责人审核。
 * 配置了调查人的行必须先提交调查才可出现审核操作；未配置调查人的行由负责人直接审核。
 * 全部行通过后流程才流转到所属QA审核；整环节退回上一节点时所有行重置为待审核。
 */
export function CrossDeptReviewCard({ ledger, onUpdated }: CrossDeptReviewCardProps) {
  const { message } = useAppError()
  const rows = (ledger.cross_dept_reviewers ?? []) as DeviationCrossDeptReviewer[]
  const [opinions, setOpinions] = useState<Record<string, string>>({})
  const [overrideReason, setOverrideReason] = useState('')
  const [approving, setApproving] = useState<string | null>(null)
  const [rejectingDept, setRejectingDept] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  //: 已通过的行没有意见输入框，退回时需在弹窗补填理由
  const rejectNeedsReason = rows.some((row) => row.department === rejectingDept && row.review_state === 'approved')
  const [investigatingDept, setInvestigatingDept] = useState<string | null>(null)
  // 附件预览抽屉：与调查记录卡片共用同一个抽屉组件（左文档 + 右批注）
  const [previewAttachment, setPreviewAttachment] = useState<DeviationAttachment | null>(null)
  const closePreview = useCallback(() => setPreviewAttachment(null), [])

  const isCrossStep = ledger.current_step === 'cross_dept_head_review'
  // 可见性判断与分区导航共用同一份规则（detailSections.isSectionVisible）
  if (!isSectionVisible('cross-dept-review', ledger)) {
    return null
  }
  const approvedCount = rows.filter((row) => row.review_state === 'approved').length

  const handleApprove = async (department: string) => {
    setApproving(department)
    const result = await approveDeviationCrossDeptRow(ledger.id, {
      department,
      opinion: opinions[department]?.trim() ?? '',
      override_reason: overrideReason.trim() || undefined,
    })
    setApproving(null)
    if (result.code === 200 && result.data) {
      message.success(`「${department}」行已通过`)
      onUpdated(result.data)
    } else {
      message.error(formatError(result))
    }
  }

  const handleReject = async () => {
    if (!rejectingDept) return
    // 退回意见优先取行内已填写的审核意见；已通过的行没有输入框，才在弹窗里补填
    const opinion = rejectNeedsReason ? rejectReason.trim() : (opinions[rejectingDept] ?? '').trim()
    if (!opinion) {
      message.warning('退回时必须填写退回意见')
      return
    }
    const result = await rejectDeviationCrossDeptRow(ledger.id, {
      department: rejectingDept,
      opinion,
      override_reason: overrideReason.trim() || undefined,
    })
    if (result.code === 200 && result.data) {
      message.success(`「${rejectingDept}」已退回，等待该部门重新调查与审核`)
      setRejectingDept(null)
      setRejectReason('')
      setOpinions((prev) => ({ ...prev, [rejectingDept]: '' }))
      onUpdated(result.data)
    } else {
      message.error(formatError(result))
    }
  }

  return (
    <SectionCard
      section="cross-dept-review"
      ledger={ledger}
      badge={
        <StatusBadge tone={approvedCount === rows.length ? 'success' : 'info'}>
          {approvedCount}/{rows.length} 行已通过
        </StatusBadge>
      }
    >
      <div className="flex flex-col gap-3">
        {isCrossStep && ledger.viewer_is_superuser && (
          <OverrideReasonField value={overrideReason} onChange={setOverrideReason} roleLabel="该行审核人" />
        )}
        {rows.map((row) => {
          const approved = row.review_state === 'approved'
          const investigated = row.investigate_state === 'submitted'
          const needsInvestigation = (row.investigator_ids ?? []).length > 0
          const investigating = investigatingDept === row.department
          // 本行本人草稿（department 精确匹配）：用于按钮文案与草稿提示
          const rowDraft =
            (ledger.investigation_drafts ?? []).find((draft) => (draft.department ?? null) === row.department) ??
            null
          return (
            <div
              key={row.department}
              className="flex flex-col gap-2 rounded-lg bg-[var(--color-surface-soft)] p-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <Space size={6} wrap>
                    <Text strong className="text-[length:var(--fs-body)]">
                      {row.department}
                    </Text>
                    <StatusBadge tone="info">跨部门</StatusBadge>
                    <StatusBadge
                      tone={!needsInvestigation ? 'neutral' : investigated ? 'success' : 'warning'}
                    >
                      {needsInvestigation
                        ? investigated
                          ? `调查已提交${row.investigate_submitted_name ? ` · ${row.investigate_submitted_name}` : ''}`
                          : '待调查'
                        : '无调查人（负责人直接审核）'}
                    </StatusBadge>
                    {approved ? (
                      <StatusBadge tone="success">
                        <CheckCircleOutlined /> 已通过
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="warning">
                        <ClockCircleOutlined /> 待审核
                      </StatusBadge>
                    )}
                  </Space>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1 text-[length:var(--fs-body)] text-[var(--color-slate)]">
                    调查人：<PeopleNamesInline names={row.investigator_names} emptyText="未指定" /> · 审核人：
                    <PeopleNamesInline names={row.reviewer_names} emptyText="部门负责人" />
                    {approved && (
                      <>
                        {' · '}
                        <UserLabel name={row.approved_name} avatarSize={18} fallback="已确认" />
                        {formatTime(row.approved_at) && `（${formatTime(row.approved_at)}）`}
                      </>
                    )}
                  </div>
                  {approved && row.opinion && (
                    <div className="mt-1 text-[length:var(--fs-body)] text-[var(--color-ink)]">审核意见：{row.opinion}</div>
                  )}
                  {!approved && row.opinion && (
                    <div className="mt-1 text-[length:var(--fs-body)] text-[var(--sem-error)]">退回理由：{row.opinion}</div>
                  )}
                  {!approved && rowDraft && !investigating && (
                    <div className="mt-1 text-[length:var(--fs-body)] text-[var(--sem-info)]">
                      有未提交的草稿 · 暂存于 {formatTime(rowDraft.updated_at)}
                    </div>
                  )}
                </div>
                <Space size={6} wrap className="shrink-0">
                  {!approved && needsInvestigation && row.can_investigate && (
                    <Button
                      size="small"
                      icon={<FileTextOutlined />}
                      type={investigated ? 'default' : 'primary'}
                      onClick={() => setInvestigatingDept(investigating ? null : row.department)}
                    >
                      {investigated ? '补充调查记录' : rowDraft ? '继续填写草稿' : '提交本部门调查'}
                    </Button>
                  )}
                  {!approved && row.can_approve && (
                    <Space.Compact className="w-full sm:w-[320px]">
                      <Input
                        placeholder="审核意见"
                        value={opinions[row.department] ?? ''}
                        onChange={(e) => setOpinions((prev) => ({ ...prev, [row.department]: e.target.value }))}
                        maxLength={500}
                      />
                      <Button
                        type="primary"
                        loading={approving === row.department}
                        onClick={() => handleApprove(row.department)}
                      >
                        通过
                      </Button>
                    </Space.Compact>
                  )}
                  {row.can_reject && (
                    <Button
                      size="small"
                      danger
                      icon={<RollbackOutlined />}
                      onClick={() => {
                        if (!approved && !(opinions[row.department] ?? '').trim()) {
                          message.warning('请先在该行填写退回意见')
                          return
                        }
                        setRejectingDept(row.department)
                        setRejectReason('')
                      }}
                    >
                      退回
                    </Button>
                  )}
                  {!approved && needsInvestigation && !investigated && !row.can_investigate && !row.can_approve && (
                    <span className="text-[length:var(--fs-body)] text-[var(--color-stone)]">等待该部门调查人提交调查</span>
                  )}
                </Space>
              </div>
              <CountersignControls
                ledger={ledger}
                onUpdated={onUpdated}
                step="cross_dept_head_review"
                department={row.department}
                canAddSign={row.can_add_sign === true}
              />
              {investigating && !approved && (
                <InvestigationRecordForm
                  key={`${row.department}-${rowDraft?.updated_at ?? 'new'}`}
                  ledger={ledger}
                  mode="cross-dept"
                  department={row.department}
                  initialDraft={rowDraft}
                  onPreviewAttachment={setPreviewAttachment}
                  onCancel={() => setInvestigatingDept(null)}
                  onSubmitted={(next) => {
                    setInvestigatingDept(null)
                    onUpdated(next)
                  }}
                  onLedgerChange={onUpdated}
                />
              )}
            </div>
          )
        })}
      </div>
      {/* 原来此处有 3 行流程说明，已并入板块副标题「每行：部门调查 → 负责人审核」（DESIGN.md §5.4.5 第 3 条） */}
      <Modal
        open={rejectingDept !== null}
        title={`退回「${rejectingDept ?? ''}」`}
        okText="确认退回"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        onOk={handleReject}
        onCancel={() => {
          setRejectingDept(null)
          setRejectReason('')
        }}
        destroyOnHidden
      >
        <div className="flex flex-col gap-2">
          <FieldHint>退回后该部门的调查与审核需重做，其他部门已通过的结果保留。</FieldHint>
          {rejectNeedsReason ? (
            <Input.TextArea
              rows={3}
              value={rejectReason}
              maxLength={2000}
              showCount
              placeholder="退回理由（必填）"
              onChange={(event) => setRejectReason(event.target.value)}
            />
          ) : (
            <div className="max-h-[140px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface-soft)] px-3 py-2 text-[length:var(--fs-body)] text-[var(--color-ink)]">
              {opinions[rejectingDept ?? ''] ?? ''}
            </div>
          )}
        </div>
      </Modal>
      <AttachmentPreviewDrawer
        open={previewAttachment !== null}
        ledgerId={ledger.id}
        attachment={previewAttachment}
        frozen={ledger.status === 'closed' || ledger.status === 'cancelled'}
        onClose={closePreview}
        onCommentCountChange={() => undefined}
      />
    </SectionCard>
  )
}
