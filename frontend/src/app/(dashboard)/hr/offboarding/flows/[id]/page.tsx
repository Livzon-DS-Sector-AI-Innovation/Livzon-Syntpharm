import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingFlowDetailAction } from '@/actions/hr'
import { OffboardingFlowDetailClient } from '@/components/hr'

export const dynamic = 'force-dynamic'

export default async function OffboardingFlowDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const res = await fetchOffboardingFlowDetailAction(id)
  return <OffboardingFlowDetailClient initialFlow={unwrapResponse(res)} />
}
