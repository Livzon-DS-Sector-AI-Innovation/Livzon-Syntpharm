export const dynamic = 'force-dynamic'

import { unwrapPaginated } from '@/lib/api/server/base'
import { fetchTrainingSessionsAction } from '@/actions/hr'
import TrainingSessionListClient from '@/components/hr/TrainingSessionListClient'
import type { TrainingSession } from '@/types/hr'

export default async function TrainingRecordsPage() {
  const res = await fetchTrainingSessionsAction({ page: 1, page_size: 20 })
  const { items, page, page_size, total } = unwrapPaginated<TrainingSession>(res)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold text-[var(--color-charcoal)] mb-2">
          培训列表
        </h1>
        <p className="text-[14px] text-[var(--color-steel)]">
          记录和管理历次培训活动
        </p>
      </div>

      <TrainingSessionListClient
        initialData={items}
        initialMeta={{ page, page_size, total }}
      />
    </div>
  )
}
