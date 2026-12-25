'use client'

import type { ReactNode } from 'react'
import {
  CheckCircleFilled,
  ClockCircleFilled,
  CloseCircleFilled,
  MinusCircleOutlined,
} from '@ant-design/icons'

import { UserLabel } from '@/components/common/UserAvatar'
import { StatusBadge } from '@/components/ui'
import { getStatusMeta, OFFBOARDING_NODE_STATUS } from '@/lib/hr/offboarding-status'
import type { OffboardingFlowNode } from '@/types/hr'

type StepState = 'finish' | 'process' | 'error' | 'wait'

// 图标颜色用内联 style：@ant-design/icons 自带 `.anticon { color: inherit }`（未分层），
// 会盖掉 Tailwind 的 text-* 工具类
const STEP_ICON: Record<StepState, ReactNode> = {
  finish: <CheckCircleFilled style={{ color: 'var(--sem-success)' }} />,
  process: <ClockCircleFilled style={{ color: 'var(--brand-primary)' }} />,
  error: <CloseCircleFilled style={{ color: 'var(--sem-error)' }} />,
  wait: <MinusCircleOutlined style={{ color: 'var(--text-quaternary)' }} />,
}

/** 环节卡片配色：进行中高亮（brand）、驳回告警（error）、已完成浅底、未到达留白 */
const STEP_BOX: Record<StepState, string> = {
  finish: 'border-[var(--color-hairline)] bg-[var(--color-surface-soft)]',
  process: 'border-[var(--brand-primary)] bg-[var(--brand-tint)]',
  error: 'border-[var(--sem-error)] bg-[var(--sem-error-bg)]',
  wait: 'border-[var(--color-hairline)] bg-[var(--color-canvas)]',
}

const STEP_TITLE: Record<StepState, string> = {
  finish: 'text-[var(--color-ink)]',
  process: 'font-semibold text-[var(--brand-active)]',
  error: 'font-semibold text-[var(--sem-error)]',
  wait: 'text-[var(--color-slate)]',
}

function toStepState(status: string): StepState {
  if (status === 'approved') return 'finish'
  if (status === 'active') return 'process'
  if (status === 'rejected') return 'error'
  return 'wait'
}

function fmtTime(val: string | null | undefined): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

interface OffboardingFlowTimelineProps {
  nodes: OffboardingFlowNode[]
}

/**
 * 离职审批节点：参照质量偏差详情 FlowPanel 的纵向串联样式，
 * 图标 + 连接线 + 环节卡片（节点名/状态/责任人/起止时间）。
 */
export default function OffboardingFlowTimeline({ nodes }: OffboardingFlowTimelineProps) {
  if (nodes.length === 0) {
    return (
      <p className="text-[length:var(--fs-body)] text-[var(--color-stone)]">暂无飞书审批节点记录。</p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col">
        {nodes.map((node, index) => {
          const state = toStepState(node.status)
          const nMeta = getStatusMeta(OFFBOARDING_NODE_STATUS, node.status)
          const isLast = index === nodes.length - 1

          return (
            <li key={node.id} className="flex gap-2">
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
                    R{node.round}-{node.seq} {node.node_name}
                  </span>
                  <StatusBadge tone={nMeta.tone} className="mr-0 px-1 text-[length:var(--fs-caption)] leading-4">
                    {nMeta.label}
                  </StatusBadge>
                  {node.is_overdue && (
                    <StatusBadge tone="error" className="mr-0 px-1 text-[length:var(--fs-caption)] leading-4">
                      超时
                    </StatusBadge>
                  )}
                </div>

                <div className="mt-1 flex flex-col gap-1 text-[length:var(--fs-caption)] leading-4 text-[var(--color-slate)]">
                  <span>
                    {node.owner_name ? (
                      <UserLabel name={node.owner_name} avatarSize={18} />
                    ) : (
                      '责任人待定'
                    )}
                  </span>
                  <span>
                    {fmtTime(node.entered_at)} → {fmtTime(node.finished_at)}
                  </span>
                  {node.comment && <span>审批意见：{node.comment}</span>}
                </div>
              </div>
            </li>
          )
        })}
      </ol>

      <p className="text-[length:var(--fs-caption)] leading-4 text-[var(--color-stone)]">
        共 {nodes.length} 个节点，按审批顺序线性展示。
      </p>
    </div>
  )
}
