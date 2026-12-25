import { unwrapResponse } from '@/lib/api/server/base'
import { fetchMyOffboardingFlowDetailAction } from '@/actions/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { MyOffboardingFlowDetailClient } from '@/components/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function MyOffboardingFlowDetailPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await hasPermission(PERM.offboardingSelf))) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="查看本人离职流程需要「离职流程 - 员工自助」权限，请联系管理员分配。" />
      </div>
    )
  }
  const { id } = await params
  const res = await fetchMyOffboardingFlowDetailAction(id)
  return <MyOffboardingFlowDetailClient initialFlow={unwrapResponse(res)} />
}
