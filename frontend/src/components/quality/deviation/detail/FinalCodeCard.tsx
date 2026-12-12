'use client'

import { Descriptions, Tag } from 'antd'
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
          <Tag color={ledger.status === 'closed' ? 'green' : 'default'}>{ledger.status_label}</Tag>
        </Descriptions.Item>
        <Descriptions.Item label="系统编号">
          <span className="whitespace-nowrap font-mono text-[length:var(--fs-body)]">{ledger.code}</span>
        </Descriptions.Item>
      </Descriptions>
      <p className="mt-2 text-[length:var(--fs-caption)] leading-4 text-[var(--color-stone)]">
        质量负责人审核通过后，系统自动采用系统编号作为最终编号并关闭偏差，流程终结；第 8 个环节仅作留痕展示。
      </p>
    </SectionCard>
  )
}