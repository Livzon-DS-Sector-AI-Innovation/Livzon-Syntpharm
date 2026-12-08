import { getCurrentUser } from '@/actions/auth'
import { ReactionWorkspace } from '@/components/research'
import { NoAccessResult } from '@/components/settings'
import { fetchSaReactionDetail, fetchSaSdsList, fetchSaThermalGrading } from '@/lib/api/server/research/safety-assessment'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'
import type { SaGbtThermalResult, SaReactionDetail, SaSdsFile } from '@/types/research/safety-assessment'

export const dynamic = 'force-dynamic'

/**
 * 反应安全评估 · 反应工作台（8 个页签）。
 *
 * 对应原系统 `/reactions/:reactionId/*`。详情一次取全（基础字段 + 物料 + 放热记录），
 * 切页签不再发请求。
 */
export default async function SafetyAssessmentReactionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await getCurrentUser()

  if (!user) {
    return <NoAccessResult title="请先登录" subTitle="登录后即可查看反应安全评估。" />
  }

  const [canRead, canCreate, canUpdate, canDelete] = await Promise.all([
    hasPermission(PERM.researchSafetyAssessmentRead),
    hasPermission(PERM.researchSafetyAssessmentCreate),
    hasPermission(PERM.researchSafetyAssessmentUpdate),
    hasPermission(PERM.researchSafetyAssessmentDelete),
  ])

  if (!canRead) {
    return (
      <NoAccessResult subTitle="查看反应安全评估需要「反应安全评估查看」权限，请联系管理员为你的账号分配。" />
    )
  }

  let reaction: SaReactionDetail | null = null
  try {
    reaction = await fetchSaReactionDetail(id)
  } catch (error) {
    console.warn('反应详情加载失败:', error)
  }

  if (!reaction) {
    return <NoAccessResult title="反应不存在" subTitle="该反应可能已被删除，或你的账号没有查看权限。" />
  }

  // 评级是派生展示：算不出来不影响进入工作台
  let thermalGrading: SaGbtThermalResult | null = null
  try {
    thermalGrading = await fetchSaThermalGrading(id)
  } catch (error) {
    console.warn('热释放评级计算失败:', error)
  }

  // SDS 列表也首屏取，避免打开「文件」页签时先闪一下空态
  let sdsFiles: SaSdsFile[] = []
  try {
    sdsFiles = await fetchSaSdsList(id)
  } catch (error) {
    console.warn('SDS 列表加载失败:', error)
  }

  return (
    <ReactionWorkspace
      reaction={reaction}
      thermalGrading={thermalGrading}
      sdsFiles={sdsFiles}
      canCreate={canCreate}
      canUpdate={canUpdate}
      canDelete={canDelete}
    />
  )
}