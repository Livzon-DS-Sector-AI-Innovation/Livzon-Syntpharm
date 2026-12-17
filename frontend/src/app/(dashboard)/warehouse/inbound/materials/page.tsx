import { PageBoundary } from '@/components/common/PageBoundary'
import {
  InboundNav,
  InboundPageHeader,
  MaterialMasterClient,
} from '@/components/warehouse'
import { loadPageData } from '@/lib/api/server/page-data'
import { fetchMaterialMasters } from '@/lib/api/server/warehouse'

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

export default async function InboundMaterialsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const page = asNumber(params.page, 1)
  const pageSize = asNumber(params.page_size, 20)
  const keyword = asText(params.keyword)

  const result = await loadPageData(() =>
    fetchMaterialMasters({ keyword, page, page_size: pageSize }),
  )

  return (
    <div className="space-y-4">
      <InboundPageHeader
        title="新增物料"
        description="维护独立的物料档案：可手工录入，也可上传报告单/图片 OCR 预填；不进入库台账、不同步飞书。"
      />
      <InboundNav />

      <PageBoundary result={result} level="block">
        {(data) => (
          <MaterialMasterClient
            initialItems={data.items}
            initialTotal={data.total}
            page={page}
            pageSize={pageSize}
            keyword={keyword}
          />
        )}
      </PageBoundary>
    </div>
  )
}