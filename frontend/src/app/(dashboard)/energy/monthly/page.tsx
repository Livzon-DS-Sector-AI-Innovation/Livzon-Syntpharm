'use client'

import { MonthlyRecordTable } from '@/components/energy'
import { PageContainer, PageHeader, SectionCard } from '@/components/ui'

export default function MonthlyPage() {
  return (
    <PageContainer variant="list">
      <PageHeader title="月度记录" />
      <SectionCard>
        <MonthlyRecordTable />
      </SectionCard>
    </PageContainer>
  )
}
