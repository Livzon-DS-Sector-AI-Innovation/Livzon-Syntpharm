import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ProductOutputPage from '@/app/(dashboard)/production/product-output/page'
import WorkshopProductsPage from '@/app/(dashboard)/production/product-output/[workshop]/page'
import ProductOutputRecordsPage from '@/app/(dashboard)/production/product-output/[workshop]/[productId]/page'
import AllProductsPage from '@/app/(dashboard)/production/product-output/all-products/page'
import ProductDetailPage from '@/app/(dashboard)/production/product-output/product/[productName]/page'
import { fetchAnnualReview, getProductOutputs } from '@/actions/product-output'
import { setTestNavigation } from '../../setup'
import { server } from '../../mocks/server'
import {
  buildAnnualReview,
  buildProductOutput,
  buildProductOutputSummary,
  buildWorkshopProduct,
  createProductionHandlers,
} from '../../mocks/handlers/production'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('production/product-output/page.tsx（产品管理与年度回顾）数据接线测试', () => {
  it('默认车间产量页签拉取年度产量数据，切换年度回顾页签正确解包 AnnualReviewApiResponse 并渲染指标与排行', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    const currentYear = new Date().getFullYear()
    server.use(
      ...createProductionHandlers(recorder, {
        productOutputs: [
          buildProductOutput({
            id: 'po-hub-1',
            workshop: '101车间',
            product_name: '7-ACP',
            weight: 1200,
            production_date: `${currentYear}-03-15`,
          }),
        ],
        annualReview: buildAnnualReview({
          year: currentYear,
          overview: {
            total_weight: 18600,
            previous_year_weight: 15000,
            weight_yoy: 24,
            total_batches: 62,
            previous_year_batches: 50,
            batch_yoy: 24,
            active_workshops: 5,
            active_products: 11,
          },
          workshop_ranking: [
            { workshop: '101车间', total_weight: 9800, batch_count: 32 },
          ],
          top_products: [
            {
              rank: 1,
              product_name: '美罗培南母核',
              workshop: '101车间',
              total_weight: 5400,
              batch_count: 18,
              avg_weight: 300,
            },
          ],
        }),
      }),
    )

    // Function Entry：验证 fetchAnnualReview 正确解包后端 AnnualReviewApiResponse 信封
    const reviewData = await fetchAnnualReview(currentYear)
    expect(reviewData.overview?.total_weight).toBe(18600)
    expect(reviewData.top_products?.[0]?.product_name).toBe('美罗培南母核')
    expect(recorder.byPath('/api/v1/production/product-output/annual-review')[0].searchParams.get('year')).toBe(
      String(currentYear),
    )
    recorder.clear()

    renderWithProviders(<ProductOutputPage />)

    // 默认「车间产量」页签发起年度产品产量请求
    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/production/product-output')
      expect(calls.length).toBeGreaterThanOrEqual(1)
      expect(calls[0].searchParams.get('start_date')).toBe(`${currentYear}-01-01`)
      expect(calls[0].searchParams.get('end_date')).toBe(`${currentYear}-12-31`)
      expect(calls[0].searchParams.get('page_size')).toBe('5000')
    })

    // 切换「年度回顾」页签并断言渲染结果（修复裸响应解包后不再落入空态）
    await user.click(screen.getByRole('tab', { name: '年度回顾' }))

    expect(await screen.findByText('车间年度产量排名', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('美罗培南母核')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/product-output/annual-review')).toHaveLength(1)
  })

  it('车间产量请求 500 错误时展示加载失败告警', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder))
    server.use(mockHttpError('/api/v1/production/product-output', 500, undefined, 'get', recorder))

    renderWithProviders(<ProductOutputPage />)

    expect(await screen.findByText('加载失败')).toBeInTheDocument()
  })
})

describe('production/product-output/[workshop]/page.tsx（车间产品列表）数据接线测试', () => {
  it('按 workshop 参数请求车间产品、产量汇总与批次统计，并正确解包 batch_counts 渲染非零批次数', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { workshop: encodeURIComponent('101车间') } })
    server.use(
      ...createProductionHandlers(recorder, {
        workshopProducts: [
          buildWorkshopProduct({
            id: 'prod-ws-1',
            name: '7-ACA精制品',
            workshop: '101车间',
            description: '无菌车间主力品种',
          }),
        ],
        summaryByPeriod: {
          monthly: buildProductOutputSummary({ grand_total: 850 }),
          yearly: buildProductOutputSummary({ grand_total: 6400 }),
        },
        batchCounts: [{ product_id: 'prod-ws-1', batch_count: 9 }],
      }),
    )

    const pageElement = await WorkshopProductsPage({
      params: Promise.resolve({ workshop: encodeURIComponent('101车间') }),
    })
    renderWithProviders(pageElement)

    expect(await screen.findByText('7-ACA精制品')).toBeInTheDocument()
    expect(screen.getByText('无菌车间主力品种')).toBeInTheDocument()
    // 校验修复后的 batch_counts 解包：渲染 9 批而非恒为 0 批
    await waitFor(() => {
      expect(screen.getAllByText('9 批').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText(/850/)).toBeInTheDocument()
      expect(screen.getByText(/6400/)).toBeInTheDocument()
    })

    expect(recorder.byPath('/api/v1/production/products/workshop/101%E8%BD%A6%E9%97%B4')).toHaveLength(1)
    const summaryCalls = recorder.byPath('/api/v1/production/product-output/summary')
    expect(summaryCalls.some((c) => c.searchParams.get('product_id') === 'prod-ws-1')).toBe(true)
    const batchCountCalls = recorder.byPath('/api/v1/production/product-output/batch-count')
    expect(batchCountCalls.some((c) => c.searchParams.get('product_id') === 'prod-ws-1')).toBe(true)
  })

  it('车间无产品时展示空态引导', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder, { workshopProducts: [] }))

    const pageElement = await WorkshopProductsPage({
      params: Promise.resolve({ workshop: encodeURIComponent('102车间') }),
    })
    renderWithProviders(pageElement)

    expect(await screen.findByText('暂无产品，请点击新增产品')).toBeInTheDocument()
  })
})

describe('production/product-output/[workshop]/[productId]/page.tsx（产品产量记录）数据接线测试', () => {
  it('并发拉取产品详情、产量列表（默认按 production_date desc 排序）及日/月/年汇总并渲染', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({
      params: { workshop: encodeURIComponent('101车间'), productId: 'prod-rec-1' },
    })
    server.use(
      ...createProductionHandlers(recorder, {
        productDetail: buildWorkshopProduct({
          id: 'prod-rec-1',
          name: '头孢他啶母核',
          workshop: '101车间',
        }),
        productOutputs: [
          buildProductOutput({
            id: 'po-rec-1',
            product_id: 'prod-rec-1',
            workshop: '101车间',
            product_name: '头孢他啶母核',
            batch_no: 'PO20261299',
            weight: 412.5,
          }),
        ],
        summaryByPeriod: {
          daily: buildProductOutputSummary({ grand_total: 120 }),
          monthly: buildProductOutputSummary({ grand_total: 980 }),
          yearly: buildProductOutputSummary({ grand_total: 5300 }),
        },
      }),
    )

    // Function Entry
    const fnRes = await getProductOutputs({
      product_id: 'prod-rec-1',
      sort_by: 'production_date',
      sort_order: 'desc',
      page: 1,
      page_size: 20,
    })
    expect(fnRes.data).toHaveLength(1)
    recorder.clear()

    renderWithProviders(<ProductOutputRecordsPage />)

    expect(await screen.findByText('头孢他啶母核 - 产量记录')).toBeInTheDocument()
    expect(await screen.findByText('PO20261299')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/production/products/prod-rec-1')).toHaveLength(1)
    const listCall = recorder.byPath('/api/v1/production/product-output')[0]
    expect(listCall.searchParams.get('product_id')).toBe('prod-rec-1')
    expect(listCall.searchParams.get('sort_by')).toBe('production_date')
    expect(listCall.searchParams.get('sort_order')).toBe('desc')
    expect(recorder.byPath('/api/v1/production/product-output/summary')).toHaveLength(3)
  })
})

describe('production/product-output/all-products/page.tsx（全部产品聚合）数据接线测试', () => {
  it('按 page_size=200 拉取产量记录并跨车间聚合展示总产量、总批次与涉及车间', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        productOutputs: [
          buildProductOutput({
            id: 'po-all-1',
            product_id: 'prod-a',
            product_name: '盐酸大观霉素',
            workshop: '101车间',
            weight: 200,
          }),
          buildProductOutput({
            id: 'po-all-2',
            product_id: 'prod-a',
            product_name: '盐酸大观霉素',
            workshop: '201车间',
            weight: 150.5,
          }),
        ],
      }),
    )

    renderWithProviders(<AllProductsPage />)

    expect(await screen.findByText('盐酸大观霉素')).toBeInTheDocument()
    expect(screen.getByText('350.50 kg')).toBeInTheDocument()
    expect(screen.getByText('2 批')).toBeInTheDocument()
    expect(screen.getByText('101车间、201车间')).toBeInTheDocument()

    const call = recorder.byPath('/api/v1/production/product-output')[0]
    expect(call.searchParams.get('page')).toBe('1')
    expect(call.searchParams.get('page_size')).toBe('200')
  })

  it('接口 500 错误时展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder))
    server.use(mockHttpError('/api/v1/production/product-output', 500, undefined, 'get', recorder))

    renderWithProviders(<AllProductsPage />)

    expect(await screen.findByText(/重新加载|重试/)).toBeInTheDocument()
    expect(screen.queryByText('7-ACP')).not.toBeInTheDocument()
  })
})

describe('production/product-output/product/[productName]/page.tsx（跨车间产品生产详情）数据接线测试', () => {
  it('透传 product_name 查询参数并按车间维度聚合渲染明细表', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { productName: encodeURIComponent('美罗培南') } })
    server.use(
      ...createProductionHandlers(recorder, {
        productOutputs: [
          buildProductOutput({
            id: 'po-det-1',
            product_name: '美罗培南',
            workshop: '301车间',
            batch_no: 'MP20261201',
            production_date: '2026-12-08',
            weight: 275.25,
          }),
        ],
      }),
    )

    renderWithProviders(<ProductDetailPage />)

    expect(await screen.findByText('美罗培南 - 生产详情')).toBeInTheDocument()
    expect(await screen.findByText('301车间')).toBeInTheDocument()
    expect(screen.getByText('MP20261201')).toBeInTheDocument()
    expect(screen.getAllByText('275.25').length).toBeGreaterThanOrEqual(1)

    const call = recorder.byPath('/api/v1/production/product-output')[0]
    expect(call.searchParams.get('product_name')).toBe('美罗培南')
    expect(call.searchParams.get('page_size')).toBe('200')
  })

  it('无生产记录时展示空态', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { productName: encodeURIComponent('未知品种') } })
    server.use(...createProductionHandlers(recorder, { productOutputs: [] }))

    renderWithProviders(<ProductDetailPage />)

    expect(await screen.findByText('暂无生产数据')).toBeInTheDocument()
  })
})
