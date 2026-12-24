import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingReconciliationAction } from '@/actions/hr'
import { OffboardingReconciliationClient } from '@/components/hr'

export const dynamic = 'force-dynamic'

export default async function OffboardingReconciliationPage() {
  const res = await fetchOffboardingReconciliationAction({ page: 1, page_size: 20 })
  return (
    <OffboardingReconciliationClient
      initialItems={unwrapResponse(res)}
      initialTotal={Number(res.meta?.total ?? 0)}
    />
  )
}
