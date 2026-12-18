import { getCurrentUser } from '@/actions/auth'
import { ReactionWorkspace } from '@/components/research'
import { NoAccessResult } from '@/components/settings'
import { PermissionDeniedError } from '@/lib/api/errors'
import {
  fetchSaReactionDetail,
  fetchSaOverallRating,
  fetchSaReactionRegulatoryHits,
  fetchSaRegulatoryLists,
  fetchSaSdsList,
  fetchSaThermalGrading,
} from '@/lib/api/server/research/safety-assessment'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'
import type {
  SaGbtThermalResult,
  SaOverallRating,
  SaReactionDetail,
  SaRegulatoryHit,
  SaRegulatoryList,
  SaSdsFile,
} from '@/types/research/safety-assessment'

export const dynamic = 'force-dynamic'

/** 反应编号必须是 36 位 UUID（8-4-4-4-12） */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

  // 编号不是完整 UUID 时（手输/复制不全），后端只会回 422；
  // 先在这里挡住，给出「链接不完整」而不是含糊的「反应不存在」。
  if (!UUID_RE.test(id)) {
    return (
      <NoAccessResult
        title="链接不完整"
        subTitle="地址里的反应编号不完整（应为 36 位，形如 8-4-4-4-12）。请从项目详情页点「打开」重新进入。"
      />
    )
  }

  let reaction: SaReactionDetail | null = null
  let loadError: unknown = null
  try {
    reaction = await fetchSaReactionDetail(id)
  } catch (error) {
    loadError = error
    console.warn('反应详情加载失败:', error)
  }

  if (!reaction) {
    // 分情况提示：无权限 / 已删除 / 其他失败，不再统一显示成「反应不存在」
    if (loadError instanceof PermissionDeniedError) {
      return (
        <NoAccessResult
          title="没有查看权限"
          subTitle="查看该反应需要「反应安全评估-查看」权限，请联系管理员为你的账号分配。"
        />
      )
    }
    if (loadError instanceof Error && loadError.message.includes('404')) {
      return <NoAccessResult title="反应不存在" subTitle="该反应可能已被删除。" />
    }
    return (
      <NoAccessResult
        title="反应加载失败"
        subTitle={loadError instanceof Error ? loadError.message : '请刷新页面重试。'}
      />
    )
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

  // 法规命中与清单名称：概览页签展示"该反应涉及哪些受管制物质"
  let regulatoryHits: SaRegulatoryHit[] = []
  let regulatoryLists: SaRegulatoryList[] = []
  try {
    ;[regulatoryHits, regulatoryLists] = await Promise.all([
      fetchSaReactionRegulatoryHits(id),
      fetchSaRegulatoryLists(),
    ])
  } catch (error) {
    console.warn('法规命中加载失败:', error)
  }

  // 综合评价：= 热释放评级（HAZOP 已按需求剔除），取不到不影响页面
  let overall: SaOverallRating | null = null
  try {
    overall = await fetchSaOverallRating(id)
  } catch (error) {
    console.warn('综合评价加载失败:', error)
  }

  return (
    // 全屏工作台：用负外边距抵消 AppShell 的内边距（p-3 / md:p-6），
    // 高度锁成一屏（顶栏 64px），这样「运行评估 / 导出报告 / 返回项目」
    // 始终可见，只有分区内容区滚动。与「安全管理 · 知识库」页同一做法。
    <div className="-m-3 flex h-[calc(100vh-64px)] flex-col overflow-hidden md:-m-6">
      <ReactionWorkspace
        reaction={reaction}
        overall={overall}
        thermalGrading={thermalGrading}
        sdsFiles={sdsFiles}
        regulatoryHits={regulatoryHits}
        regulatoryLists={regulatoryLists}
        canCreate={canCreate}
        canUpdate={canUpdate}
        canDelete={canDelete}
      />
    </div>
  )
}