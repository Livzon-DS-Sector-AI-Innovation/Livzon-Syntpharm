'use client'

import { useQuery } from '@tanstack/react-query'
import { Alert, Skeleton } from 'antd'
import { RegulatoryAdminCard } from '@/components/research'
import { usePermission } from '@/hooks/usePermission'
import { useListRefresh } from '@/hooks/useListRefresh'
import { fetchRegulatoryLists } from '@/lib/api/client/research/safety-assessment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'

/**
 * 「法规清单（用于反应安全评估）」嵌入研发模块配置页签（需求 #255 决策 10、30）。
 *
 * 清单的导入 / 启停 / 删除从反应安全评估页面迁到这里：
 * - 它属于模块级配置，权限也独立成 `research:sa-regulatory-list:*`；
 * - 反应安全评估页面只保留只读查询（检索 + 批量比对），供工艺人员日常使用。
 *
 * 数据走客户端查询（页签是客户端渲染），变更后由卡片的 `onChanged` 触发重新拉取。
 */
export default function ResearchSaRegulatorySettings({ embedded = false }: { embedded?: boolean }) {
  const { can, loading: permissionLoading } = usePermission()
  const refreshList = useListRefresh()
  const canManage = can(PERM.researchSaRegulatoryListCreate)

  const listsQuery = useQuery({
    queryKey: queryKeys.researchSafetyRegulatoryLists,
    queryFn: () => fetchRegulatoryLists(),
  })

  if (permissionLoading || listsQuery.isLoading) {
    return <Skeleton active paragraph={{ rows: 8 }} />
  }

  return (
    <div>
      {!embedded && (
        <div style={{ marginBottom: 12 }}>
          <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>法规清单</h3>
        </div>
      )}
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        title="这里的清单标注「用于反应安全评估」"
        description="按 CAS 号匹配易制毒 / 易制爆 / 监控化学品 / 危险化学品等名录。清单变更只影响新的命中检查，已导出的历史报告不受影响。工艺人员的查询与批量比对仍在「研发管理 → 反应安全评估 → 法规清单查询」页面。"
      />
      {listsQuery.isError && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="法规清单加载失败"
          description={listsQuery.error instanceof Error ? listsQuery.error.message : '请刷新页面重试'}
        />
      )}
      <RegulatoryAdminCard
        lists={listsQuery.data ?? []}
        canManage={canManage}
        onChanged={() => {
          void refreshList([queryKeys.researchSafetyRegulatoryLists])
        }}
      />
    </div>
  )
}
