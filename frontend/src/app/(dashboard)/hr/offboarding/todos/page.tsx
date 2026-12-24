import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingTodosAction } from '@/actions/hr'
import { OffboardingTodosClient } from '@/components/hr'

export const dynamic = 'force-dynamic'

export default async function OffboardingTodosPage() {
  const res = await fetchOffboardingTodosAction()
  return <OffboardingTodosClient initialTodos={unwrapResponse(res)} />
}
