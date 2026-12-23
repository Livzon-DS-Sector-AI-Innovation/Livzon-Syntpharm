import { Space } from 'antd'
import { getCurrentUser } from '@/actions/auth'
import { RegulatoryPanel } from '@/components/research'
import { RegulatoryBatchCard } from '@/components/research/safety-assessment/RegulatoryBatchCard'
import { NoAccessResult } from '@/components/settings'
import { fetchSafetyOverview, fetchSaRegulatoryListsAdmin } from '@/lib/api/server/research/safety-assessment'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'
import type { SaRegulatoryList } from '@/types/research/safety-assessment'

export const dynamic = 'force-dynamic'

/**
 * 反应安全评估 · 法规清单查询。
 *
 * 本页是**只读查询**：按 CAS 检索受管制物质、按项目批量比对命中情况。
 * 清单的导入 / 启停 / 删除属于模块配置，已迁到「研发管理 → 模块配置 → 法规清单」
 * （需求 #255 决策 10、30），那里用独立的 `research:sa-regulatory-list:*` 权限码。
 */
export default async function SafetyAssessmentRegulatoryPage() {
  const user = await getCurrentUser()

  if (!user) {
    return <NoAccessResult title="请先登录" subTitle="登录后即可查看法规清单。" />
  }

  if (!(await hasPermission(PERM.researchSaRegulatoryListRead))) {
    return (
      <NoAccessResult subTitle="查看法规清单需要「法规清单查看」权限，请联系管理员为你的账号分配。" />
    )
  }

  let lists: SaRegulatoryList[] = []
  try {
    // 连停用的清单一起取：批量比对要能解释「这个物质为什么没命中」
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

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>法规清单查询</h1>
        <p style={{ color: 'var(--text-secondary)', margin: '4px 0 0' }}>
          按 CAS 号检索受管制物质、按项目批量比对命中情况；反应物料是否命中，见各反应「概览」页签。
          清单的导入 / 启停 / 删除在「研发管理 → 模块配置 → 法规清单」中操作。
        </p>
      </div>
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        <RegulatoryBatchCard projects={projects} />
        <RegulatoryPanel lists={lists} />
      </Space>
    </div>
  )
}
