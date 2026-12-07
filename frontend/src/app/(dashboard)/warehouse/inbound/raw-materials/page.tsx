import { PageBoundary } from '@/components/common/PageBoundary'
import {
  InboundColumnSetting,
  InboundColumnsProvider,
  InboundFilterBar,
  InboundNav,
  InboundPageHeader,
  InboundRecordTable,
  InboundSyncBar,
} from '@/components/warehouse'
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

  // 台账与同步日志互不依赖：并行发起，避免串行等待把首屏拖长；
  // 日志只用于顶部横幅，取失败降级为空，不影响台账渲染
  const [result, inboundLogs] = await Promise.all([
    loadPageData(() => fetchInboundRawMaterials(query)),
    fetchInboundSyncLogs({ direction: 'feishu_to_inbound', limit: 1 }).catch((): InboundSyncLog[] => []),
  ])
  const latestLog: InboundSyncLog | null = inboundLogs[0] ?? null

  return (
    <div className="space-y-4">
      <InboundPageHeader
        title="原料入库台账"
        description="飞书多维表同步生成的常规原料入库记录；槽车物料只进入槽车溶剂表。"
      />
      <InboundNav />

      <InboundColumnsProvider>
        <InboundColumnSetting />

        <InboundFilterBar
          path="/warehouse/inbound/raw-materials"
          variant="raw"
          values={{
            keyword: query.keyword,
            batch_no: query.batch_no,
            material_name: query.material_name,
            start_date: query.start_date,
            end_date: query.end_date,
          }}
        />

        {/* 本条链路只有「飞书多维表 → 入库台账」一个方向；请验表→飞书属另一条链路，不在此页展示 */}
        <InboundSyncBar
          lastLog={latestLog}
          direction="feishu_to_inbound"
          description="从飞书多维表同步入库记录（每日 16:25 自动执行），已存在的记录不会重复生成厂内批号"
        />

        <PageBoundary result={result} level="block">
          {(data) => (
            <InboundRecordTable items={data.items} total={data.total} page={page} pageSize={pageSize} />
          )}
        </PageBoundary>
      </InboundColumnsProvider>
    </div>
  )
}