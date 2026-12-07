import { PageBoundary } from '@/components/common/PageBoundary'
import {
  InboundFilterBar,
  InboundNav,
  InboundPageHeader,
  InboundSyncBar,
  TankerRecordTable,
} from '@/components/warehouse'
import { loadPageData } from '@/lib/api/server/page-data'
import { fetchInboundSyncLogs, fetchInboundTankers } from '@/lib/api/server/warehouse'
import type { InboundSyncLog } from '@/types/warehouse'

export const dynamic = 'force-dynamic'

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

function asText(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]
  return value
}

function asNumber(value: string | string[] | undefined, fallback: number): number {
  const parsed = Number(asText(value))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export default async function InboundTankersPage({ searchParams }: PageProps) {
  const params = await searchParams
  const page = asNumber(params.page, 1)
  const pageSize = asNumber(params.page_size, 20)
  const query = {
    keyword: asText(params.keyword),
    batch_no: asText(params.batch_no),
    material_name: asText(params.material_name),
    start_date: asText(params.start_date),
    end_date: asText(params.end_date),
    page,
    page_size: pageSize,
  }

  const result = await loadPageData(() => fetchInboundTankers(query))
  let latestLog: InboundSyncLog | null = null
  try {
    const logs = await fetchInboundSyncLogs({ direction: 'feishu_to_inbound', limit: 1 })
    latestLog = logs[0] ?? null
  } catch {
    latestLog = null
  }

  return (
    <div className="space-y-4">
      <InboundPageHeader
        title="槽车溶剂"
        description="飞书「槽车溶剂」多维表整表同步的记录；命中槽车物料规则的入库记录也会分流到本表，不进入常规原料入库台账。"
      />
      <InboundNav />

      <InboundFilterBar
        path="/warehouse/inbound/tankers"
        variant="tanker"
        values={{
          keyword: query.keyword,
          batch_no: query.batch_no,
          material_name: query.material_name,
          start_date: query.start_date,
          end_date: query.end_date,
        }}
      />

      <InboundSyncBar
        lastLog={latestLog}
        direction="feishu_to_inbound"
        description="槽车溶剂表整表同步到本表；入库台账中命中槽车物料规则的记录也在此呈现"
      />

      <PageBoundary result={result} level="block">
        {(data) => (
          <TankerRecordTable items={data.items} total={data.total} page={page} pageSize={pageSize} />
        )}
      </PageBoundary>
    </div>
  )
}