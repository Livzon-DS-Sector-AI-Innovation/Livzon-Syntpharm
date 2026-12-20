import { fetchCpvParametersServer, fetchCpvProductServer, fetchCpvWideServer } from '@/actions/quality-cpv'
import { CppProcessClient } from '@/components/quality/CppProcessClient'
import { QcDataUnavailable as DataUnavailable } from '@/components/quality/QcDataUnavailable'

export const dynamic = 'force-dynamic'

export default async function CppProcessPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>
  searchParams: Promise<{ param?: string; upload?: string }>
}) {
  const { productId } = await params
  const { param, upload } = await searchParams

  let product, parameters, wide
  try {
    ;[product, parameters, wide] = await Promise.all([
      fetchCpvProductServer(productId),
      fetchCpvParametersServer(productId, 'CPP'),
      fetchCpvWideServer(productId, 'CPP'),
    ])
  } catch (err) {
    console.error(err)
    return (
      <>
        <h1 className="sr-only">CPP 工艺参数</h1>
        <DataUnavailable title="CPP 数据暂不可用" description="品种不存在或接口异常，请稍后重试。" />
      </>
    )
  }

  return (
    <>
      <h1 className="sr-only">CPP 工艺参数</h1>
      <CppProcessClient
        productId={productId}
        productName={product!.name}
        parameters={parameters!}
        batches={wide!.items}
        totalBatches={wide!.total}
        initialParamId={param}
        autoOpenUpload={upload === '1'}
      />
    </>
  )
}
