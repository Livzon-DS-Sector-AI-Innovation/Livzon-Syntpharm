import { unwrapResponse } from '@/lib/api/server/base'
import { fetchOffboardingFlowDetailAction } from '@/actions/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingFlowDetailClient } from '@/components/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingFlowDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  if (!(await hasPermission(PERM.offboardingRead))) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="访问离职流程详情需要「离职流程 - 查看」权限，请联系管理员分配。" />
      </div>
    )
  }
  const { id } = await params
  const res = await fetchOffboardingFlowDetailAction(id)
  return <OffboardingFlowDetailClient initialFlow={unwrapResponse(res)} />
}
