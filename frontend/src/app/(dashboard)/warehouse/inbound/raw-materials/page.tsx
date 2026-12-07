import { PageBoundary } from '@/components/common/PageBoundary'
import { InboundFilterBar, InboundRecordTable, InboundSyncBar } from '@/components/warehouse'
import { loadPageData } from '@/lib/api/server/page-data'
import { fetchInboundRawMaterials, fetchInboundSyncLogs } from '@/lib/api/server/warehouse'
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

export default async function InboundRawMaterialsPage({ searchParams }: PageProps) {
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

  const result = await loadPageData(() => fetchInboundRawMaterials(query))
  let latestLog: InboundSyncLog | null = null
  let latestExcelLog: InboundSyncLog | null = null
  try {
    const [inboundLogs, excelLogs] = await Promise.all([
      fetchInboundSyncLogs({ direction: 'feishu_to_inbound', limit: 1 }),
      fetchInboundSyncLogs({ direction: 'excel_to_feishu', limit: 1 }),
    ])
    latestLog = inboundLogs[0] ?? null
    latestExcelLog = excelLogs[0] ?? null
  } catch {
    latestLog = null
    latestExcelLog = null
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="mb-1 text-[22px] font-semibold text-[var(--color-charcoal)]">原料入库台账</h1>
        <p className="text-[13px] text-[var(--color-steel)]">
          飞书多维表同步生成的常规原料入库记录；槽车物料只进入槽车专用表。
        </p>
      </div>

      <InboundSyncBar
        lastLog={latestLog}
        direction="feishu_to_inbound"
        description="从飞书多维表同步入库记录，已存在的记录不会重复生成厂内批号"
      />

      <InboundSyncBar
        lastLog={latestExcelLog}
        direction="excel_to_feishu"
        description="请验表补录数据同步到飞书多维表（每日 16:00 自动执行，16:20 失败补偿）"
      />

      <InboundFilterBar
        action="/warehouse/inbound/raw-materials"
        variant="raw"
        values={{
          keyword: query.keyword,
          batch_no: query.batch_no,
          material_name: query.material_name,
          start_date: query.start_date,
          end_date: query.end_date,
        }}
      />

      <PageBoundary result={result} level="block">
        {(data) => (
          <InboundRecordTable items={data.items} total={data.total} page={page} pageSize={pageSize} />
        )}
      </PageBoundary>
    </div>
  )
}