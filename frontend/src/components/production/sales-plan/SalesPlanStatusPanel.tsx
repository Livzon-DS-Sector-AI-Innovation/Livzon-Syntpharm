'use client'

import { Steps } from 'antd'
import { FieldHint, SectionCard } from '@/components/ui'
import type { components } from '@/types/generated/schema'

type SalesHead = components['schemas']['SalesPlanHeadResponse']

const FLOW_STEPS = [
  { status: 'draft', title: '草稿' },
  { status: 'submitted', title: '已提交' },
  { status: 'approved', title: '已批准' },
]

/** 草稿 0 → 已提交 1 → 已批准 2；已替代为终态，不点亮流程。 */
function stepIndex(status: string): number {
  const index = FLOW_STEPS.findIndex((step) => step.status === status)
  return index < 0 ? 0 : index
}

/** 详情页侧栏：计划流程状态（人员与时间见摘要条，此处不重复）。 */
export function SalesPlanStatusPanel({ plan }: { plan: SalesHead | undefined }) {
  const status = plan?.status ?? 'draft'

  return (
    <SectionCard title="流程状态">
      {status === 'superseded' ? (
        <FieldHint>计划已被新版本替代，流程已终止，仅可查看。</FieldHint>
      ) : (
        <Steps
          direction="vertical"
          size="small"
          current={stepIndex(status)}
          status={status === 'approved' ? 'finish' : undefined}
          items={FLOW_STEPS.map((step) => ({ title: step.title }))}
        />
      )}
    </SectionCard>
  )
}
