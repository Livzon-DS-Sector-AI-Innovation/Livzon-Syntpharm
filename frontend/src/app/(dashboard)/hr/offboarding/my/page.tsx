import { unwrapResponse } from '@/lib/api/server/base'
import { fetchMyOffboardingFlowsAction, fetchOffboardingApplyLinkAction } from '@/actions/hr'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { MyOffboardingClient } from '@/components/hr'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'

export const dynamic = 'force-dynamic'

export default async function MyOffboardingPage() {
  if (!(await hasPermission(PERM.offboardingSelf))) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <BoundaryResult kind="forbidden" subTitle="访问我的离职需要「离职流程 - 员工自助」权限，请联系管理员分配。" />
      </div>
    )
  }
  const [res, linkRes] = await Promise.all([
    fetchMyOffboardingFlowsAction({ page: 1, page_size: 20 }),
    fetchOffboardingApplyLinkAction(),
  ])
  return (
    <MyOffboardingClient
      initialItems={unwrapResponse(res)}
      initialTotal={Number(res.meta?.total ?? 0)}
      applyUrl={unwrapResponse(linkRes).feishu_apply_url ?? ''}
    />
  )
}
