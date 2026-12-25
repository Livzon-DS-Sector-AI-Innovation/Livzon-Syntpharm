import { redirect } from 'next/navigation'

import { unwrapResponse } from '@/lib/api/server/base'
import { fetchDepartureRecords } from '@/actions/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { DepartureClient } from '@/components/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasAnyPermission, hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingPage() {
  const canReadLedger = await hasAnyPermission([PERM.departureRecordsRead, PERM.offboardingRead])
  if (!canReadLedger) {
    if (await hasPermission(PERM.offboardingSelf)) {
      redirect('/hr/offboarding/my')
    }
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult
          kind="forbidden"
          subTitle="访问离职管理需要「离职记录 - 查看」或「离职流程 - 查看」权限，请联系管理员分配。"
        />
      </div>
    )
  }

  const res = await fetchDepartureRecords({ page: 1, page_size: 20 })
  return <DepartureClient initialRecords={unwrapResponse(res)} initialTotal={Number(res.meta?.total ?? 0)} />
}
