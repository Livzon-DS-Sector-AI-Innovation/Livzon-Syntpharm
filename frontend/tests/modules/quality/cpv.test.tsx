import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import {
  fetchCpvOverviewServer,
  fetchCpvParametersServer,
  fetchCpvProductServer,
  fetchCpvProductsServer,
  fetchCpvWideServer,
  fetchCqaAnalysisServer,
  fetchCqaChipsServer,
} from '@/actions/quality-cpv'
import { CpvProductListClient } from '@/components/quality/CpvProductListClient'
import { CpvProductDetailClient } from '@/components/quality/CpvProductDetailClient'
import { CpvCqaAnalysisClient } from '@/components/quality/CpvCqaAnalysisClient'
import { CpvCqaEmptyBind } from '@/components/quality/CpvCqaEmptyBind'
import { CppProcessClient } from '@/components/quality/CppProcessClient'
import { CppBatchDataClient } from '@/components/quality/CppBatchDataClient'
import type { CpvProductWithStats } from '@/types/quality-cpv'
import { server } from '../../mocks/server'
import { createQualityHandlers, DEFAULT_CPV_WIDE_BATCHES } from '../../mocks/handlers/quality'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('CPV 持续工艺确认 5 个页面数据接线（quality/cpv/*）', () => {
  it('cpv 品种列表页：服务端 fetchCpvProductsServer 解包分页信封且 CpvProductListClient 渲染品种与统计', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const result = await fetchCpvProductsServer({ page: 1, page_size: 50 })
    const reqs = recorder.byPath('/api/v1/quality/cpv/products')
    expect(reqs).toHaveLength(1)
    expect(reqs[0].searchParams.get('page')).toBe('1')
    expect(reqs[0].searchParams.get('page_size')).toBe('50')
    expect(result.items).toHaveLength(1)
    expect(result.total).toBe(1)

    renderWithProviders(
      <CpvProductListClient initialProducts={result.items as CpvProductWithStats[]} />,
    )

    expect(await screen.findByText('艾普拉唑原料药')).toBeInTheDocument()
    expect(screen.getByText('CP2025')).toBeInTheDocument()
  })

  it('cpv/[productId] 品种详情页：并发取数全部解包并在 CpvProductDetailClient 渲染 CQA/CPP 速览', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const [product, cppParams, listData, cppWide, overview, cqaChips] = await Promise.all([
      fetchCpvProductServer('cpv-prod-1'),
      fetchCpvParametersServer('cpv-prod-1', 'CPP'),
      fetchCpvProductsServer({ page: 1, page_size: 100 }),
      fetchCpvWideServer('cpv-prod-1', 'CPP'),
      fetchCpvOverviewServer('cpv-prod-1'),
      fetchCqaChipsServer('cpv-prod-1'),
    ])

    expect(recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1')).toHaveLength(1)
    expect(
      recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/parameters')[0].searchParams.get('type'),
    ).toBe('CPP')
    expect(recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/cpp')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/overview')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/cqa/chips')).toHaveLength(1)

    const stats = listData.items.find((i) => i.id === 'cpv-prod-1') ?? null
    renderWithProviders(
      <CpvProductDetailClient
        productId="cpv-prod-1"
        product={product}
        cppParams={cppParams}
        cppBatchCount={cppWide.total}
        cppLastBatch={cppWide.items[cppWide.items.length - 1]?.batch_no ?? null}
        cqaChips={cqaChips}
        stats={stats as CpvProductWithStats | null}
        overview={overview}
      />,
    )

    expect((await screen.findAllByText('艾普拉唑原料药')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('含量测定')).toBeInTheDocument()
    expect(screen.getByText('反应温度')).toBeInTheDocument()
  })

  it('cpv/[productId]/cqa 页：取 CQA chips 与分析数据并渲染 CpvCqaAnalysisClient 及空绑定态 CpvCqaEmptyBind', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const chips = await fetchCqaChipsServer('cpv-prod-1')
    const analysis = await fetchCqaAnalysisServer('cpv-prod-1', {
      cqa_name: chips.chips[0].name,
      standard_id: chips.standard_id,
    })

    const analysisReqs = recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/cqa/analysis')
    expect(analysisReqs).toHaveLength(1)
    expect(analysisReqs[0].searchParams.get('cqa_name')).toBe('含量测定')
    expect(analysisReqs[0].searchParams.get('standard_id')).toBe('qc-std-1')

    const { unmount } = renderWithProviders(
      <CpvCqaAnalysisClient
        productId="cpv-prod-1"
        productName="艾普拉唑原料药"
        qcProductId="qc-prod-1"
        standards={chips.standards.map((s) => s.code)}
        initialStandard={chips.standard_code}
        initialChips={chips}
        initialAnalysis={analysis}
      />,
    )

    expect((await screen.findAllByText('含量测定')).length).toBeGreaterThanOrEqual(1)
    expect((await screen.findAllByText(/1\.68/)).length).toBeGreaterThanOrEqual(1)
    unmount()

    renderWithProviders(
      <CpvCqaEmptyBind productId="cpv-prod-1" qcProductId={null} attachedCodes={[]} />,
    )
    expect(await screen.findByText(/绑定|关联|添加标准/)).toBeInTheDocument()
  })

  it('cpv/[productId]/cpp 页：取参数与宽表批次并渲染 CppProcessClient', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const [product, parameters, wide] = await Promise.all([
      fetchCpvProductServer('cpv-prod-1'),
      fetchCpvParametersServer('cpv-prod-1', 'CPP'),
      fetchCpvWideServer('cpv-prod-1', 'CPP'),
    ])

    renderWithProviders(
      <CppProcessClient
        productId="cpv-prod-1"
        productName={product.name}
        parameters={parameters}
        batches={wide.items}
        totalBatches={wide.total}
      />,
    )

    expect((await screen.findAllByText('反应温度')).length).toBeGreaterThanOrEqual(1)
    expect((await screen.findAllByText(/艾普拉唑原料药/)).length).toBeGreaterThanOrEqual(1)
  })

  it('cpv/[productId]/cpp/batches 页（TC-014 交互分页）：挂载自动拉取宽表并支持翻页到第 2 页与错误态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        cpvWideBatches: DEFAULT_CPV_WIDE_BATCHES,
        cpvWideTotal: 45,
      }),
    )

    const [product, parameters] = await Promise.all([
      fetchCpvProductServer('cpv-prod-1'),
      fetchCpvParametersServer('cpv-prod-1', 'CPP'),
    ])

    const { unmount } = renderWithProviders(
      <CppBatchDataClient
        productId="cpv-prod-1"
        initialProduct={product}
        initialParameters={parameters}
      />,
    )

    expect(await screen.findByText('ILP260301')).toBeInTheDocument()
    expect(screen.getByText('ILP260302')).toBeInTheDocument()

    const initialReqs = recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/cpp')
    expect(initialReqs.length).toBeGreaterThanOrEqual(1)
    expect(initialReqs[0].searchParams.get('page')).toBe('1')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '下一页' }))

    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/cpp')
      expect(reqs.some((r) => r.searchParams.get('page') === '2')).toBe(true)
    })

    unmount()

    // 后端 500 错误态
    const errRecorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/quality/cpv/products/{product_id}/cpp',
        500,
        { code: 500, message: 'CPV批次服务异常' },
        'get',
        errRecorder,
      ),
    )

    renderWithProviders(
      <CppBatchDataClient
        productId="cpv-prod-1"
        initialProduct={product}
        initialParameters={parameters}
      />,
    )

    await waitFor(() => {
      expect(errRecorder.byPath('/api/v1/quality/cpv/products/cpv-prod-1/cpp').length).toBeGreaterThanOrEqual(1)
    })
  })
})
