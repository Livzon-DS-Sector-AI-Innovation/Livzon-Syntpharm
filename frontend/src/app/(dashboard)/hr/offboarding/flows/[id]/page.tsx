import { notFound } from 'next/navigation'

import { fetchOffboardingFlowApi } from '@/lib/api/server/hr'
import { isPermissionDeniedError } from '@/lib/api/errors'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { OffboardingFlowDetail, OffboardingTabs } from '@/components/hr'
import { isOffboardingMockEnabled, mockFlowDetail } from '@/lib/hr/offboardingMock'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function OffboardingFlowDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  if (!(await hasPermission(PERM.offboardingRead))) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="查看离职流程详情需要「离职流程查看」权限，请联系人事管理员分配。" />
      </div>
    )
  }

  // 演示数据：id 以 flow- 开头的是内置 Mock 流程
  if (isOffboardingMockEnabled() && id.startsWith('flow-')) {
    const mockDetail = mockFlowDetail(id)
    if (!mockDetail) notFound()
    return (
      <div className="space-y-4">
        <OffboardingTabs />
        <OffboardingFlowDetail initialDetail={mockDetail} />
      </div>
    )
  }

  let detail
  try {
    const res = await fetchOffboardingFlowApi(id)
    detail = res.data
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      return (
        <div className="flex min-h-[60vh] items-center justify-center">
          <BoundaryResult kind="forbidden" subTitle="当前账号没有查看该离职流程的权限。" />
        </div>
      )
    }
    notFound()
  }

  return (
    <div className="space-y-4">
      <OffboardingTabs />
      <OffboardingFlowDetail initialDetail={detail} />
    </div>
  )
}