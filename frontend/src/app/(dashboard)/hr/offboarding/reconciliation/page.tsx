import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingReconciliationApi } from '@/lib/api/server/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingReconciliation, OffboardingTabs } from '@/components/hr'
import { isOffboardingMockEnabled, mockReconciliationItems } from '@/lib/hr/offboardingMock'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingReconciliationPage() {
  if (!(await hasPermission(PERM.offboardingRead))) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="查看待核对清单需要「离职流程查看」权限，请联系人事管理员分配。" />
      </div>
    )
  }

  const initialItems = isOffboardingMockEnabled()
    ? mockReconciliationItems()
    : unwrapResponse(await fetchOffboardingReconciliationApi())

  return (
    <div className="space-y-4">
      <OffboardingTabs />
      <OffboardingReconciliation initialItems={initialItems} />
    </div>
  )
}