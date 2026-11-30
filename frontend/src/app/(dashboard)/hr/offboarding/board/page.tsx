import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingBoardApi } from '@/lib/api/server/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingBoard, OffboardingTabs } from '@/components/hr'
import { isOffboardingMockEnabled, mockBoard } from '@/lib/hr/offboardingMock'
import type { OffboardingBoard as OffboardingBoardData } from '@/types/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingBoardPage() {
  if (!(await hasPermission(PERM.offboardingRead))) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="查看卡点看板需要「离职流程查看」权限，请联系人事管理员分配。" />
      </div>
    )
  }

  const initialBoard: OffboardingBoardData = isOffboardingMockEnabled()
    ? mockBoard()
    : unwrapResponse(await fetchOffboardingBoardApi())

  return (
    <div className="space-y-4">
      <OffboardingTabs />
      <OffboardingBoard initialBoard={initialBoard} />
    </div>
  )
}