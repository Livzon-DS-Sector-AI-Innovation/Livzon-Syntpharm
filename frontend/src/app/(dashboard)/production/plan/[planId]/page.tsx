import { BoundaryResult } from '@/components/common/BoundaryResult'
import { PlanMatrixClient } from '@/components/production/plan/PlanMatrixClient'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function ProductionPlanMatrixPage({ params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params

  if (!(await hasPermission(PERM.plansRead))) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="访问生产计划需要「生产计划 - 查看」权限，请联系管理员分配。" />
      </div>
    )
  }

  return <PlanMatrixClient planId={planId} />
}
