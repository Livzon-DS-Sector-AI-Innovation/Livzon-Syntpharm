import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingFlowsApi } from '@/lib/api/server/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingFlowList, OffboardingTabs } from '@/components/hr'
import { isOffboardingMockEnabled } from '@/lib/hr/offboardingMock'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingInProgressPage() {
  if (!(await hasPermission(PERM.offboardingRead))) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="查看在办离职流程需要「离职流程查看」权限，请联系人事管理员分配。" />
      </div>
    )
  }

  const mockEnabled = isOffboardingMockEnabled()
  const res = mockEnabled ? null : await fetchOffboardingFlowsApi({ page: 1, page_size: 20 })

  return (
    <div className="space-y-4">
      <OffboardingTabs />
      <OffboardingFlowList
        initialItems={res ? unwrapResponse(res) : []}
        initialTotal={res ? Number(res.meta?.total ?? 0) : 0}
      />
    </div>
  )
}