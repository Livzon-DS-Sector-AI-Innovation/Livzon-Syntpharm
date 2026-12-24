import { unwrapResponse } from '@/lib/api/server/base'
import { fetchMyOffboardingFlowsAction } from '@/actions/hr'
import { MyOffboardingClient } from '@/components/hr'

export const dynamic = 'force-dynamic'

export default async function MyOffboardingPage() {
  const res = await fetchMyOffboardingFlowsAction({ page: 1, page_size: 20 })
  return (
    <MyOffboardingClient
      initialItems={unwrapResponse(res)}
      initialTotal={Number(res.meta?.total ?? 0)}
    />
  )
}
