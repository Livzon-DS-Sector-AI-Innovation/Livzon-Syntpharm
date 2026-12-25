import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingTodosAction } from '@/actions/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingTodosClient } from '@/components/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingTodosPage() {
  if (!(await hasPermission(PERM.offboardingSelf))) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="访问我的离职待办需要「离职流程 - 员工自助」权限，请联系管理员分配。" />
      </div>
    )
  }
  const res = await fetchOffboardingTodosAction()
  return <OffboardingTodosClient initialTodos={unwrapResponse(res)} />
}
