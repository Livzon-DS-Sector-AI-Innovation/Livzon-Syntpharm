import {
  fetchCqaChipsServer,
  fetchCpvOverviewServer,
  fetchCpvProductServer,
  fetchCpvProductsServer,
  fetchCpvParametersServer,
  fetchCpvWideServer,
} from '@/actions/quality-cpv'
import { CpvProductDetailClient } from '@/components/quality/CpvProductDetailClient'
import type { CpvCqaChipsData, CpvOverview, CpvProductWithStats } from '@/types/quality-cpv'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

export default async function CpvProductDetailPage({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params

  let product, cppParams, cqaChips: CpvCqaChipsData | null, stats: CpvProductWithStats | undefined
  let cppBatchCount = 0
  let cppLastBatch: string | null = null
  let overview: CpvOverview | null = null
  try {
    const [productData, cppParameterData, listData, cppWide, overviewData] = await Promise.all([
      fetchCpvProductServer(productId),
      fetchCpvParametersServer(productId, 'CPP'),
      fetchCpvProductsServer({ page: 1, page_size: 100 }),
      fetchCpvWideServer(productId, 'CPP'),
      fetchCpvOverviewServer(productId).catch((err) => {
        console.error(err)
        return null
      }),
    ])
    product = productData
    cppParams = cppParameterData
    stats = listData.items?.find((item) => item.id === productId)
    cppBatchCount = cppWide.total
    cppLastBatch = cppWide.items.length ? cppWide.items[cppWide.items.length - 1].batch_no : null
    overview = overviewData
    cqaChips = await fetchCqaChipsServer(productId).catch(() => null)
  } catch {
    notFound()
  }

  return (
    <>
      <h1 className="sr-only">品种详情</h1>
      <CpvProductDetailClient
        productId={productId}
        product={product!}
        cppParams={cppParams!}
        cppBatchCount={cppBatchCount}
        cppLastBatch={cppLastBatch}
        cqaChips={cqaChips ?? null}
        stats={stats ?? null}
        overview={overview}
      />
    </>
  )
}
