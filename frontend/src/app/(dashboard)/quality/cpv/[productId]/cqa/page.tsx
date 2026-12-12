import { fetchCqaAnalysisServer, fetchCqaChipsServer, fetchCpvProductServer } from '@/actions/quality-cpv'
import { CpvCqaAnalysisClient } from '@/components/quality/CpvCqaAnalysisClient'
import { BoundaryResult } from '@/components/common/BoundaryResult'
import { RetryRefreshButton } from '@/components/common/RetryRefreshButton'
import { EmptyState } from '@/components/ui'
import type { CpvCqaAnalysis, CpvCqaChipsData } from '@/types/quality-cpv'

export const dynamic = 'force-dynamic'

export default async function CpvCqaPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>
  searchParams: Promise<{ std?: string; item?: string }>
}) {
  const { productId } = await params
  const { std, item } = await searchParams

  let product, chips: CpvCqaChipsData | null = null, analysis: CpvCqaAnalysis | null = null
  try {
    product = await fetchCpvProductServer(productId)
    chips = await fetchCqaChipsServer(productId)
    const wanted = std ? chips.standards.find((standard) => standard.code === std) : undefined
    if (wanted) {
      chips = await fetchCqaChipsServer(productId, wanted.id)
    }
    // 详情页速览用 ?item= 直达某个子项，需反查它所属的考察项
    const targetChip = item
      ? chips.chips.find((chip) => chip.items.some((entry) => entry.id === item))
      : undefined
    const activeChip = targetChip ?? chips.chips[0]
    if (activeChip) {
      analysis = await fetchCqaAnalysisServer(productId, {
        cqa_name: activeChip.name,
        standard_id: chips.standard_id,
        item_id: targetChip ? item : undefined,
      })
    }
  } catch (err) {
    console.error(err)
    return (
      <>
        <h1 className="sr-only">CQA 参数</h1>
        <BoundaryResult
          kind="error"
          title="CQA 分析暂不可用"
          subTitle="该品种尚未绑定质量检验品种，或检验台账没有可分析的 CQA 项目。"
          extra={<RetryRefreshButton />}
        />
      </>
    )
  }

  if (!chips || chips.chips.length === 0 || !analysis) {
    return (
      <>
        <h1 className="sr-only">CQA 参数</h1>
        <EmptyState
          description="暂无可分析的 CQA"
          hint="该品种在检验台账中还没有标记为 CQA 的检验项目，请先完成检验结果导入。"
        />
      </>
    )
  }

  return (
    <>
      <h1 className="sr-only">CQA 参数</h1>
      <CpvCqaAnalysisClient
        productId={productId}
        productName={product!.name}
        standards={chips.standards.map((standard) => standard.code)}
        initialStandard={chips.standard_code}
        initialChips={chips}
        initialAnalysis={analysis}
      />
    </>
  )
}
