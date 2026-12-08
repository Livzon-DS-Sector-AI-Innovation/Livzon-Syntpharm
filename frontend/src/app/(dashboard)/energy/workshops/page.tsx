'use client'

import { WorkshopTable } from '@/components/energy'
import { PageContainer, PageHeader, SectionCard } from '@/components/ui'

export default function WorkshopsPage() {
  return (
    <PageContainer variant="list">
      <PageHeader title="车间管理" />
      <SectionCard>
        <WorkshopTable />
      </SectionCard>
    </PageContainer>
  )
}
