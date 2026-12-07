import { PageBoundary } from '@/components/common/PageBoundary'
import { InboundFilterBar, InboundSyncBar, TankerRecordTable } from '@/components/warehouse'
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
    vehicle_no: asText(params.vehicle_no),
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
      <div>
        <h1 className="mb-1 text-[22px] font-semibold text-[var(--color-charcoal)]">槽车专用管理表</h1>
        <p className="text-[13px] text-[var(--color-steel)]">
          命中槽车物料规则的入库记录仅在本表呈现，不进入常规原料入库台账。
        </p>
      </div>

      <InboundSyncBar
        lastLog={latestLog}
        direction="feishu_to_inbound"
        description="槽车记录与常规台账由同一次飞书同步产生，分流结果按槽车物料规则判定"
      />

      <InboundFilterBar
        action="/warehouse/inbound/tankers"
        variant="tanker"
        values={{
          keyword: query.keyword,
          batch_no: query.batch_no,
          material_name: query.material_name,
          vehicle_no: query.vehicle_no,
          start_date: query.start_date,
          end_date: query.end_date,
        }}
      />

      <PageBoundary result={result} level="block">
        {(data) => (
          <TankerRecordTable items={data.items} total={data.total} page={page} pageSize={pageSize} />
        )}
      </PageBoundary>
    </div>
  )
}