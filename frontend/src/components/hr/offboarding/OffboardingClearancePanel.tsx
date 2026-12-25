'use client'

import type { ReactNode } from 'react'
import { CheckCircleFilled, ClockCircleFilled, MinusCircleOutlined } from '@ant-design/icons'

import { UserLabel } from '@/components/common/UserAvatar'
import { SectionCard, StatusBadge } from '@/components/ui'
import { getStatusMeta, OFFBOARDING_CLEARANCE_STATUS } from '@/lib/hr/offboarding-status'
import type { OffboardingClearanceItem } from '@/types/hr'

type StepState = 'finish' | 'process' | 'wait'

// 图标颜色用内联 style：@ant-design/icons 自带 `.anticon { color: inherit }`（未分层），
// 会盖掉 Tailwind 的 text-* 工具类
const STEP_ICON: Record<StepState, ReactNode> = {
  finish: <CheckCircleFilled style={{ color: 'var(--sem-success)' }} />,
  process: <ClockCircleFilled style={{ color: 'var(--brand-primary)' }} />,
  wait: <MinusCircleOutlined style={{ color: 'var(--text-quaternary)' }} />,
}

const STEP_BOX: Record<StepState, string> = {
  finish: 'border-[var(--color-hairline)] bg-[var(--color-surface-soft)]',
  process: 'border-[var(--brand-primary)] bg-[var(--brand-tint)]',
  wait: 'border-[var(--color-hairline)] bg-[var(--color-canvas)]',
}

const STEP_TITLE: Record<StepState, string> = {
  finish: 'text-[var(--color-ink)]',
  process: 'font-semibold text-[var(--brand-active)]',
  wait: 'text-[var(--color-slate)]',
}

function toStepState(status: string): StepState {
  if (status === 'signed') return 'finish'
  if (status === 'active') return 'process'
  return 'wait'
}

function formatTime(val: string | null | undefined): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

interface OffboardingClearancePanelProps {
  items: OffboardingClearanceItem[]
}

/**
 * 物资清退 10 节点：只读线性串联展示（与审批节点同一套串联样式），
 * 当前阶段不再提供平台内签字/改责任人/停用账号等编辑操作。
 */
export default function OffboardingClearancePanel({ items }: OffboardingClearancePanelProps) {
  if (items.length === 0) {
    return (
      <SectionCard title="物资清退 10 节点（串行签字）">
        <p className="text-[length:var(--fs-body)] text-[var(--color-stone)]">
          审批通过进入待交接后自动生成 10 项清退节点。
        </p>
      </SectionCard>
    )
  }

  return (
    <SectionCard title="物资清退 10 节点（串行签字）">
      <div className="flex flex-col gap-3">
        <ol className="flex flex-col">
          {items.map((item, idx) => {
            const state = toStepState(item.status)
            const meta = getStatusMeta(OFFBOARDING_CLEARANCE_STATUS, item.status)
            const prevSigned = idx === 0 ? true : Boolean(items[idx - 1]?.signed)
            const isLast = idx === items.length - 1

            return (
              <li key={item.id} className="flex gap-2">
                <div className="relative flex w-4 shrink-0 flex-col items-center">
                  <span className="z-10 flex h-4 w-4 items-center justify-center bg-[var(--color-canvas)] text-[length:var(--fs-body)] leading-none">
                    {STEP_ICON[state]}
                  </span>
                  {!isLast && (
                    <span className="absolute bottom-0 top-4 w-px bg-[var(--color-hairline-strong)]" />
                  )}
                </div>

                <div
                  className={`mb-2 min-w-0 flex-1 rounded-lg border px-2.5 py-2 ${STEP_BOX[state]} ${
                    isLast ? 'mb-0' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <span className={`text-[length:var(--fs-body)] leading-4 ${STEP_TITLE[state]}`}>
                      {item.seq}. {item.node_name}
                    </span>
                    <StatusBadge tone={meta.tone} className="mr-0 px-1 text-[length:var(--fs-caption)] leading-4">
                      {meta.label}
                    </StatusBadge>
                    {item.assignee_name ? (
                      <UserLabel name={item.assignee_name} avatarSize={18} />
                    ) : (
                      <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">待指定责任人</span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[length:var(--fs-caption)] leading-4 text-[var(--color-slate)]">
                    <span>进入：{formatTime(item.entered_at)}</span>
                    <span>期限：{formatTime(item.deadline_at)}</span>
                    {item.signed && (
                      <span>
                        签字：{item.signer_name || '—'}（{formatTime(item.signed_at)}）
                      </span>
                    )}
                    {!prevSigned && !item.signed && (
                      <span className="text-[var(--sem-warning)]">
                        需等待第 {item.seq - 1} 节点完成签字
                      </span>
                    )}
                    {item.remark && <span>备注：{item.remark}</span>}
                  </div>

                  {item.supports_account_disable && (item.account_disable_records ?? []).length > 0 && (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {(item.account_disable_records ?? []).map((rec) => (
                        <div key={rec.system} className="flex items-center justify-between gap-2">
                          <span className="text-[var(--text-primary)]">{rec.system}</span>
                          <StatusBadge tone={rec.disabled ? 'success' : 'warning'}>
                            {rec.disabled ? '已停用' : '待停用'}
                          </StatusBadge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ol>

        <p className="text-[length:var(--fs-caption)] leading-4 text-[var(--color-stone)]">
          共 {items.length} 个清退节点，按顺序串行签字。
        </p>
      </div>
    </SectionCard>
  )
}
