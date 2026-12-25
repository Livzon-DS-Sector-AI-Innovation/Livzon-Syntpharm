
import { SparePartsPage } from '@/components/equipment'
import { unwrapPaginated, unwrapResponse } from '@/lib/api/server/base'
import { fetchSpareParts, fetchStockWarnings } from '@/lib/api/server/equipment'
import { SparePart, StockWarning } from '@/types/equipment/generated-bridge'

export const dynamic = 'force-dynamic'

export default async function SparePartsPageWrapper() {
  let spareParts: SparePart[] = []
  let sparePartTotal = 0
  let stockWarnings: StockWarning[] = []

  try {
    const [sparePartsRaw, warningsRaw] = await Promise.all([
      fetchSpareParts({ page: 1, page_size: 20 }),
      fetchStockWarnings(),
    ])
    const paged = unwrapPaginated<SparePart>(sparePartsRaw)
    spareParts = paged.items
    sparePartTotal = paged.total
    const warningsData = unwrapResponse<StockWarning[]>(warningsRaw)
    stockWarnings = Array.isArray(warningsData) ? warningsData : []
  } catch (error) {
    // 不把故障伪装成空数据：交给 equipment/error.tsx 统一降级并提供重试
    console.error('备件管理数据加载失败:', error)
    throw error
  }

  return (
    <SparePartsPage
      initialSpareParts={spareParts}
      initialSparePartTotal={sparePartTotal}
      initialStockWarnings={stockWarnings}
    />
  )
}
