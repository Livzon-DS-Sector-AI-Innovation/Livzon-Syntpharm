
import { SparePartsPage } from '@/components/equipment'
import { fetchSpareParts, fetchStockWarnings } from '@/lib/api/server/equipment'
import { SparePart, StockWarning } from '@/types/equipment/generated-bridge'

export const dynamic = 'force-dynamic'

export default async function SparePartsPageWrapper() {
  let spareParts: SparePart[] = []
  let sparePartTotal = 0
  let stockWarnings: StockWarning[] = []

  try {
    const result = await Promise.all([
      fetchSpareParts({ page: 1, page_size: 20 }),
      fetchStockWarnings(),
    ])
    spareParts = result[0].items
    sparePartTotal = result[0].total
    stockWarnings = result[1]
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
