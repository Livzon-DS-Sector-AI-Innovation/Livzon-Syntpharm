import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingReconciliationAction } from '@/actions/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingReconciliationClient } from '@/components/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingReconciliationPage() {
  if (!(await hasPermission(PERM.offboardingRead))) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="访问离职漏单核对需要「离职流程 - 查看」权限，请联系管理员分配。" />
      </div>
    )
  }
  const res = await fetchOffboardingReconciliationAction({ page: 1, page_size: 20 })
  return (
    <OffboardingReconciliationClient
      initialItems={unwrapResponse(res)}
      initialTotal={Number(res.meta?.total ?? 0)}
    />
  )
}
