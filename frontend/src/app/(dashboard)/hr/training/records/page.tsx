export const dynamic = 'force-dynamic'

import { unwrapPaginated } from '@/lib/api/server/base'
import { fetchTrainingSessionsAction } from '@/actions/hr'
import { TrainingSessionListClient } from '@/components/hr'
import { PageHeader } from '@/components/ui'
import type { TrainingSession } from '@/types/hr'

export default async function TrainingRecordsPage() {
  const res = await fetchTrainingSessionsAction({ page: 1, page_size: 20 })
  const { items, page, page_size, total } = unwrapPaginated<TrainingSession>(res)

  return (
    <div className="space-y-6">
      <PageHeader title="培训列表" subtitle="记录和管理历次培训活动" />

      <TrainingSessionListClient
        initialData={items}
        initialMeta={{ page, page_size, total }}
      />
    </div>
  )
}
