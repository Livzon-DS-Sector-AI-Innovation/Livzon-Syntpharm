import { redirect } from 'next/navigation'

import { unwrapResponse } from '@/lib/api/server/base'
import { fetchDepartureRecords } from '@/actions/hr'
import { DepartureClient, OffboardingTabs } from '@/components/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingPage() {
  // 离职台账面向人事管理员；普通员工直接落到「我的离职」，避免看到 403
  if (!(await hasPermission(PERM.departureRecordsRead))) {
    redirect('/hr/offboarding/my')
  }

  const res = await fetchDepartureRecords({ page: 1, page_size: 20 })

  return (
    <div className="space-y-2">
      <OffboardingTabs />
      <DepartureClient initialRecords={unwrapResponse(res)} initialTotal={Number(res.meta?.total ?? 0)} />
    </div>
  )
}