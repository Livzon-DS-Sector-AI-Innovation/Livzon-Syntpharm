import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingFlowsAction } from '@/actions/hr'
import { OffboardingFlowListClient } from '@/components/hr'

export const dynamic = 'force-dynamic'

export default async function OffboardingFlowsPage() {
  const res = await fetchOffboardingFlowsAction({ page: 1, page_size: 20 })
  return (
    <OffboardingFlowListClient
      initialItems={unwrapResponse(res)}
      initialTotal={Number(res.meta?.total ?? 0)}
    />
  )
}
