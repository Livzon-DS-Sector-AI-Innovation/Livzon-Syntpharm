import { BoundaryResult } from '@/components/common/BoundaryResult'
import { SalesPlanListClient } from '@/components/production/sales-plan/SalesPlanListClient'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function ProductionSalesPlanPage() {
  if (!(await hasPermission(PERM.salesPlansRead))) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="访问销售计划需要「销售计划 - 查看」权限，请联系管理员分配。" />
      </div>
    )
  }

  return <SalesPlanListClient />
}
