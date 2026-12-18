import { fetchCpvParametersServer, fetchCpvProductServer } from '@/actions/quality-cpv'
import { CppBatchDataClient } from '@/components/quality/CppBatchDataClient'
import { QcDataUnavailable as DataUnavailable } from '@/components/quality/QcDataUnavailable'

export const dynamic = 'force-dynamic'

export default async function CppBatchesPage({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params

  let product, parameters
  try {
    ;[product, parameters] = await Promise.all([
      fetchCpvProductServer(productId),
      fetchCpvParametersServer(productId, 'CPP'),
    ])
  } catch (err) {
    console.error(err)
    return (
      <>
        <h1 className="sr-only">CPP 批次数据</h1>
        <DataUnavailable title="CPP 批次数据暂不可用" description="品种不存在或接口异常，请稍后重试。" />
      </>
    )
  }

  return (
    <>
      <h1 className="sr-only">CPP 批次数据</h1>
      <CppBatchDataClient productId={productId} initialProduct={product!} initialParameters={parameters!} />
    </>
  )
}
