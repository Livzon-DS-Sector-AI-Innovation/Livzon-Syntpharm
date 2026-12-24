import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingBoardAction } from '@/actions/hr'
import { OffboardingBoardClient } from '@/components/hr'

export const dynamic = 'force-dynamic'

export default async function OffboardingBoardPage() {
  const res = await fetchOffboardingBoardAction()
  return <OffboardingBoardClient initialBoard={unwrapResponse(res)} />
}
