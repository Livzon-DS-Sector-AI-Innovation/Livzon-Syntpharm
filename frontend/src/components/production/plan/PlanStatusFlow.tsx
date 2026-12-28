'use client'

/**
 * 计划流程节点条：草稿 → 已提交 → 已审核 → 已批准。
 *
 * - 当前节点高亮、已过节点完成态；已批准之后（执行中/已完成）按已批准为完成节点。
 * - 已取消 / 已替代为专态，不点亮任何节点。
 * - 右侧展示编制、审核、批准人与时间；锁定后附带锁定说明。
 */

import { CheckOutlined } from '@ant-design/icons'
import { UserLabel } from '@/components/common/UserAvatar'
import { FieldHint } from '@/components/ui'
import {
  APPROVED_FAMILY_STATUSES,
  PLAN_FLOW_STEPS,
} from '@/lib/production/plan-matrix'
import { formatDateTime } from '@/lib/production/plan-format'

export interface PlanStatusFlowProps {
  status: string
  preparedByName?: string | null
  preparedAt?: string | null
  reviewedByName?: string | null
  reviewedAt?: string | null
  approvedByName?: string | null
  approvedAt?: string | null
  locked?: boolean
}

const SPECIAL_STATUS_LABELS: Record<string, string> = {
  cancelled: '已取消',
  superseded: '已替代',
}

function currentStepIndex(status: string): number {
  if (APPROVED_FAMILY_STATUSES.has(status)) return 3
  const index = PLAN_FLOW_STEPS.findIndex((step) => step.status === status)
  return index
}

export function PlanStatusFlow({
  status,
  preparedByName,
  preparedAt,
  reviewedByName,
  reviewedAt,
  approvedByName,
  approvedAt,
  locked,
}: PlanStatusFlowProps) {
  const activeIndex = currentStepIndex(status)
  const specialLabel = SPECIAL_STATUS_LABELS[status]

  const people: { label: string; name?: string | null; at?: string | null }[] = [
    { label: '编制', name: preparedByName, at: preparedAt },
    { label: '审核', name: reviewedByName, at: reviewedAt },
    { label: '批准', name: approvedByName, at: approvedAt },
  ].filter((item) => item.name)

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] px-4 py-2">
      {specialLabel ? (
        <FieldHint>{specialLabel}：计划流程已终止</FieldHint>
      ) : (
        <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
          {PLAN_FLOW_STEPS.map((step, index) => {
            const done = activeIndex > index
            const current = activeIndex === index
            return (
              <li key={step.status} className="flex items-center gap-2">
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border text-[length:var(--fs-caption)] ${
                    done
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-header-tint)] text-[var(--brand-primary)]'
                      : current
                        ? 'border-[var(--brand-primary)] bg-[var(--bg-surface)] font-semibold text-[var(--brand-primary)]'
                        : 'border-[var(--color-hairline)] text-[var(--text-tertiary)]'
                  }`}
                  aria-hidden
                >
                  {done ? <CheckOutlined /> : index + 1}
                </span>
                <span
                  className={
                    current
                      ? 'font-semibold text-[var(--brand-primary)]'
                      : done
                        ? 'text-[var(--text-secondary)]'
                        : 'text-[var(--text-tertiary)]'
                  }
                >
                  {step.label}
                </span>
                {index < PLAN_FLOW_STEPS.length - 1 && (
                  <span className="mx-1 h-px w-6 bg-[var(--color-hairline-strong)]" aria-hidden />
                )}
              </li>
            )
          })}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {people.map((item) => (
          <span key={item.label} className="flex items-center gap-1.5">
            <span className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">{item.label}</span>
            <UserLabel name={item.name} secondary={formatDateTime(item.at)} avatarSize={20} />
          </span>
        ))}
        {locked && <FieldHint>已锁定，改动需走变更单</FieldHint>}
      </div>
    </div>
  )
}
