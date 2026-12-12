'use client'

import { Descriptions } from 'antd'
import { FieldHint, StatusBadge } from '@/components/ui'
import type { DeviationLedgerDetail } from '@/types/quality'
import { SectionCard } from './SectionCard'
import { isSectionVisible } from './detailSections'

interface FinalCodeCardProps {
  ledger: DeviationLedgerDetail
  onUpdated: (ledger: DeviationLedgerDetail) => void
}

/** 最终编号：质量负责人审核通过后由系统自动采用系统编号并关闭偏差，此处仅作留痕展示 */
export function FinalCodeCard({ ledger }: FinalCodeCardProps) {
  if (!isSectionVisible('final-code', ledger)) {
    return null
  }

  return (
    <SectionCard section="final-code" ledger={ledger}>
      <Descriptions size="small" column={{ xs: 1, sm: 2, md: 3 }} bordered>
        <Descriptions.Item label="最终编号">
          <span className="font-mono text-[length:var(--fs-body)] font-semibold">{ledger.final_code ?? '-'}</span>
        </Descriptions.Item>
        <Descriptions.Item label="当前状态">
          <StatusBadge tone={ledger.status === 'closed' ? 'success' : 'neutral'}>{ledger.status_label}</StatusBadge>
        </Descriptions.Item>
        <Descriptions.Item label="系统编号">
          <span className="whitespace-nowrap font-mono text-[length:var(--fs-body)]">{ledger.code}</span>
        </Descriptions.Item>
      </Descriptions>
      <FieldHint className="mt-2">审核通过后系统自动采用，本环节仅作留痕展示。</FieldHint>
    </SectionCard>
  )
}