import { getCurrentUser } from '@/actions/auth'
import { SafetyAssessmentOverview } from '@/components/research'
import { NoAccessResult } from '@/components/settings'
import { fetchSafetyOverview, fetchSaReportTemplates } from '@/lib/api/server/research/safety-assessment'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'
import type { SaOverviewResponse, SaReportTemplate } from '@/types/research/safety-assessment'

export const dynamic = 'force-dynamic'

const EMPTY_OVERVIEW: SaOverviewResponse = {
  stats: { project_total: 0, reaction_total: 0, high_risk_total: 0, pending_total: 0 },
  items: [],
}

export default async function SafetyAssessmentPage() {
  const user = await getCurrentUser()

  if (!user) {
    return <NoAccessResult title="请先登录" subTitle="登录后即可查看反应安全评估。" />
  }

  const [canRead, canCreateProject, canManageTemplate] = await Promise.all([
    hasPermission(PERM.researchSafetyAssessmentRead),
    hasPermission(PERM.researchProjectCreate),
    hasPermission(PERM.researchSafetyAssessmentTemplate),
  ])

  if (!canRead) {
    return (
      <NoAccessResult subTitle="查看反应安全评估需要「反应安全评估查看」权限，请联系管理员为你的账号分配。" />
    )
  }

  let initialData = EMPTY_OVERVIEW
  try {
    initialData = await fetchSafetyOverview()
  } catch (error) {
    // 后端不可用时降级为空态，页面交互（筛选、重试）仍可用
    console.warn('反应安全评估总览加载失败:', error)
  }

  // 报告母本：读失败不影响总览，卡片里会显示空态
  let templates: SaReportTemplate[] = []
  if (canManageTemplate) {
    try {
      templates = await fetchSaReportTemplates()
    } catch (error) {
      console.warn('报告母本加载失败:', error)
    }
  }

  return (
    <SafetyAssessmentOverview
      initialData={initialData}
      canCreateProject={canCreateProject}
      templates={templates}
      canManageTemplate={canManageTemplate}
    />
  )
}