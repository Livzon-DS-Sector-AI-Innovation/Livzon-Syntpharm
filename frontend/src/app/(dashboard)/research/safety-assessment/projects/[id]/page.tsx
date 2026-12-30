import { getCurrentUser } from '@/actions/auth'
import { ProjectReactionsPanel } from '@/components/research'
import { NoAccessResult } from '@/components/settings'
import { fetchSaProject, fetchSaReactionList } from '@/lib/api/server/research/safety-assessment'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'
import type { SaProjectInfo, SaReactionRead } from '@/types/research/safety-assessment'

export const dynamic = 'force-dynamic'

/**
 * 反应安全评估 · 项目详情（反应步骤列表）。
 *
 * 对应原系统 `/projects/:id`。项目信息取自研发项目主数据（`research.rd_projects`），
 * 反应列表来自安全评估自己的表，两者并行取，任一失败都降级为空态而不是白屏。
 */
export default async function SafetyAssessmentProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await getCurrentUser()

  if (!user) {
    return <NoAccessResult title="请先登录" subTitle="登录后即可查看反应安全评估。" />
  }

  const [canRead, canCreate, canDelete] = await Promise.all([
    hasPermission(PERM.researchSafetyAssessmentRead),
    hasPermission(PERM.researchSafetyAssessmentCreate),
    hasPermission(PERM.researchSafetyAssessmentDelete),
  ])

  if (!canRead) {
    return (
      <NoAccessResult subTitle="查看反应安全评估需要「反应安全评估查看」权限，请联系管理员为你的账号分配。" />
    )
  }

  let project: SaProjectInfo | null = null
  let reactions: SaReactionRead[] = []
  try {
    ;[project, reactions] = await Promise.all([fetchSaProject(id), fetchSaReactionList(id)])
  } catch (error) {
    console.warn('反应安全评估项目加载失败:', error)
  }

  if (!project) {
    return <NoAccessResult title="项目不存在" subTitle="该项目可能已被删除，或你的账号没有该研发项目的查看权限。" />
  }

  return <ProjectReactionsPanel project={project} reactions={reactions} canCreate={canCreate} canDelete={canDelete} />
}