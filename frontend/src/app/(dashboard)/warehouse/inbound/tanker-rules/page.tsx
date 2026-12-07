import { PageBoundary } from '@/components/common/PageBoundary'
import { TankerRulesClient } from '@/components/warehouse'
import { loadPageData } from '@/lib/api/server/page-data'
import { fetchTankerRules } from '@/lib/api/server/warehouse'

export const dynamic = 'force-dynamic'

export default async function InboundTankerRulesPage() {
  const result = await loadPageData(() => fetchTankerRules())

  return (
    <div className="space-y-4">
      <div>
        <h1 className="mb-1 text-[22px] font-semibold text-[var(--color-charcoal)]">槽车物料规则</h1>
        <p className="text-[13px] text-[var(--color-steel)]">
          命中规则的物料入库时自动分流到槽车专用表；停用或删除只影响后续同步。
        </p>
      </div>

      <PageBoundary result={result} level="block">
        {(rules) => <TankerRulesClient rules={rules} />}
      </PageBoundary>
    </div>
  )
}