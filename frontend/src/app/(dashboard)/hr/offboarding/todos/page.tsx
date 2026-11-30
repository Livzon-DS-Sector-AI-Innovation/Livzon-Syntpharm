import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingTodosApi } from '@/lib/api/server/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingTabs, OffboardingTodoList } from '@/components/hr'
import { isOffboardingMockEnabled, mockTodos } from '@/lib/hr/offboardingMock'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingTodosPage() {
  if (!(await hasPermission(PERM.offboardingRead))) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="查看离职待办需要「离职流程查看」权限，请联系人事管理员分配。" />
      </div>
    )
  }

  const initialGroups = isOffboardingMockEnabled() ? mockTodos() : unwrapResponse(await fetchOffboardingTodosApi())

  return (
    <div className="space-y-4">
      <OffboardingTabs />
      <OffboardingTodoList initialGroups={initialGroups} />
    </div>
  )
}