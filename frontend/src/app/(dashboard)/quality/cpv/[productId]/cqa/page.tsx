import Link from 'next/link'
import { fetchCqaAnalysisServer, fetchCqaChipsServer, fetchCpvProductServer } from '@/actions/quality-cpv'
import { CpvCqaAnalysisClient } from '@/components/quality/CpvCqaAnalysisClient'
import { CpvCqaEmptyBind } from '@/components/quality/CpvCqaEmptyBind'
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

  const product = await fetchCpvProductServer(productId).catch(() => null)
  let chips: CpvCqaChipsData | null = null
  let analysis: CpvCqaAnalysis | null = null

  /** 三个分支都要能回到品种详情，统一用这条面包屑导航 */
  const crumb = (
    <nav className="mb-3 flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
      <Link href="/quality/cpv" className="hover:text-[var(--brand-primary)]">
        持续工艺验证
      </Link>
      <span>/</span>
      <Link href={`/quality/cpv/${productId}`} className="hover:text-[var(--brand-primary)]">
        {product?.name ?? '品种详情'}
      </Link>
      <span>/</span>
      <span className="text-[var(--text-secondary)]">CQA 参数</span>
    </nav>
  )

  try {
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
    const raw = err instanceof Error ? err.message : ''
    // 两种情况都需要「选品种 + 添加标准」的入口，不能只丢一段说明：
    //   ① 原质检品种被删（绑定被清空）
    //   ② 从未绑定过质检品种
    const needBind =
      raw.includes('已被删除') || raw.includes('尚未绑定') || raw.includes('请先选择')
    return (
      <div>
        <h1 className="sr-only">CQA 参数</h1>
        {crumb}
        {needBind ? (
          <CpvCqaEmptyBind
            productId={productId}
            qcProductId={product?.qc_product_id ?? null}
            attachedCodes={[]}
          />
        ) : (
          <BoundaryResult
            kind="error"
            title="CQA 分析暂不可用"
            subTitle={raw || '该品种尚未绑定质量检验品种，或检验台账没有可分析的 CQA 项目。'}
            extra={<RetryRefreshButton />}
          />
        )}
      </div>
    )
  }

  if (chips && chips.chips.length === 0) {
    // 没有考察项不是异常：给「添加标准」入口，便于删除标准后重新绑定
    return (
      <div>
        <h1 className="sr-only">CQA 参数</h1>
        {crumb}
        <CpvCqaEmptyBind
          productId={productId}
          qcProductId={product?.qc_product_id ?? null}
          attachedCodes={chips.standards.map((standard) => standard.code)}
        />
      </div>
    )
  }

  if (!chips || !analysis) {
    return (
      <div>
        <h1 className="sr-only">CQA 参数</h1>
        {crumb}
        <EmptyState
          description="暂无可分析的 CQA"
          hint="该品种在检验台账中还没有标记为 CQA 的检验项目，请先完成检验结果导入。"
        />
      </div>
    )
  }

  return (
    <div>
      <h1 className="sr-only">CQA 参数</h1>
      {crumb}
      <CpvCqaAnalysisClient
        productId={productId}
        productName={product?.name ?? '品种详情'}
        qcProductId={product?.qc_product_id ?? null}
        standards={chips.standards.map((standard) => standard.code)}
        initialStandard={chips.standard_code}
        initialChips={chips}
        initialAnalysis={analysis}
      />
    </div>
  )
}
