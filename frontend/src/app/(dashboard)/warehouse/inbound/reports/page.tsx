import { PageBoundary } from '@/components/common/PageBoundary'
import { InboundFilterBar, InboundNav, InboundPageHeader, ReportUploadClient } from '@/components/warehouse'
import { loadPageData } from '@/lib/api/server/page-data'
import { fetchSupplierReports } from '@/lib/api/server/warehouse'

export const dynamic = 'force-dynamic'

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

function asText(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]
  return value
}

export default async function InboundReportsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const status = asText(params.status)
  const keyword = asText(params.keyword)

  const result = await loadPageData(() => fetchSupplierReports({ status, keyword, page: 1, page_size: 50 }))

  return (
    <div className="space-y-4">
      <InboundPageHeader
        title="报告单识别"
        description="上传供应商报告单由 AI 识别关键字段，人工校对后再写入内网 Excel 请验表。"
      />
      <InboundNav />

      <InboundFilterBar path="/warehouse/inbound/reports" variant="reports" values={{ keyword, status }} />

      <PageBoundary result={result} level="block">
        {(data) => (
          <ReportUploadClient
            initialReports={data.items}
            initialTotal={data.total}
            status={status}
            keyword={keyword}
          />
        )}
      </PageBoundary>
    </div>
  )
}