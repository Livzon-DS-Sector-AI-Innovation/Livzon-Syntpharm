import { Space } from 'antd'
import { getCurrentUser } from '@/actions/auth'
import { RegulatoryPanel } from '@/components/research'
import { RegulatoryAdminCard } from '@/components/research/safety-assessment/RegulatoryAdminCard'
import { RegulatoryBatchCard } from '@/components/research/safety-assessment/RegulatoryBatchCard'
import { NoAccessResult } from '@/components/settings'
import { fetchSafetyOverview, fetchSaRegulatoryListsAdmin } from '@/lib/api/server/research/safety-assessment'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'
import type { SaRegulatoryList } from '@/types/research/safety-assessment'

export const dynamic = 'force-dynamic'

/**
 * 反应安全评估 · 法规清单浏览。
 *
 * 四类清单（易制毒/易制爆/监控化学品/危险化学品）由 seed 脚本导入，
 * 本页只做检索；反应物料的命中结果在工作台「概览」页签展示。
 */
export default async function SafetyAssessmentRegulatoryPage() {
  const user = await getCurrentUser()

  if (!user) {
    return <NoAccessResult title="请先登录" subTitle="登录后即可查看法规清单。" />
  }

  if (!(await hasPermission(PERM.researchSafetyAssessmentRead))) {
    return (
      <NoAccessResult subTitle="查看反应安全评估需要「反应安全评估查看」权限，请联系管理员为你的账号分配。" />
    )
  }

  let lists: SaRegulatoryList[] = []
  try {
    // 管理页要连停用的一起看，否则停用后就找不到、也无法重新启用
    lists = await fetchSaRegulatoryListsAdmin()
  } catch (error) {
    console.warn('法规清单加载失败:', error)
  }

  let projects: { id: string; name: string }[] = []
  try {
    const overview = await fetchSafetyOverview()
    projects = overview.items.map((item) => ({ id: item.project_id, name: item.project_name }))
  } catch (error) {
    console.warn('项目列表加载失败:', error)
  }

  const canManage = await hasPermission(PERM.researchSafetyAssessmentUpdate)

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>法规清单</h1>
        <p style={{ color: '#666', margin: '4px 0 0' }}>
          按 CAS 号检索受管制物质；反应物料是否命中，见各反应「概览」页签的法规提示。
        </p>
      </div>
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        <RegulatoryAdminCard lists={lists} canManage={canManage} />
        <RegulatoryBatchCard projects={projects} />
        <RegulatoryPanel lists={lists} />
      </Space>
    </div>
  )
}