import { PageBoundary } from '@/components/common/PageBoundary'
import { InboundNav, InboundPageHeader, TankerRulesClient } from '@/components/warehouse'
import { loadPageData } from '@/lib/api/server/page-data'
import { fetchTankerRules } from '@/lib/api/server/warehouse'

export const dynamic = 'force-dynamic'

export default async function InboundTankerRulesPage() {
  const result = await loadPageData(() => fetchTankerRules())

  return (
    <div className="space-y-4">
      <InboundPageHeader
        title="槽车物料规则"
        description="命中规则的物料入库时自动分流到槽车溶剂表；停用或删除只影响后续同步。"
      />
      <InboundNav />

      <PageBoundary result={result} level="block">
        {(rules) => <TankerRulesClient rules={rules} />}
      </PageBoundary>
    </div>
  )
}