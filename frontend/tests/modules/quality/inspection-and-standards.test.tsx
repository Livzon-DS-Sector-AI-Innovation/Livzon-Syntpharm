import { Suspense } from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import {
  fetchQcAttentionBatches,
  fetchQcBatches,
  fetchQcItems,
  fetchQcProductOrNull,
  fetchQcProducts,
  fetchQcStandards,
  fetchQcStats,
} from '@/lib/api/server/qc-report'
import { QcProductListClient, QcReportClient } from '@/components/quality/qc-report'
import InspectionStandardsPage from '@/app/(dashboard)/quality/inspection/standards/page'
import InspectionTableListPage from '@/app/(dashboard)/quality/inspection-table/page'
import InspectionTableDetailPage from '@/app/(dashboard)/quality/inspection-table/[id]/page'
import { server } from '../../mocks/server'
import {
  createQualityHandlers,
  DEFAULT_INSPECTION_STANDARDS,
  DEFAULT_QC_BATCH_PAGE,
} from '../../mocks/handlers/quality'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

function createResolvedParams<T>(value: T): Promise<T> {
  return Object.assign(Promise.resolve(value), { status: 'fulfilled' as const, value })
}

describe('质量检验报表、检验标准与检验数据表 5 页数据接线', () => {
  it('quality/inspection 品种总览页：服务端取品种与关注批次，客户端渲染并支持按名称过滤', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const [products, attention] = await Promise.all([
      fetchQcProducts(),
      fetchQcAttentionBatches(20),
    ])

    expect(recorder.byPath('/api/v1/quality/qc-report/products')).toHaveLength(1)
    const attnReqs = recorder.byPath('/api/v1/quality/qc-report/attention-batches')
    expect(attnReqs).toHaveLength(1)
    expect(attnReqs[0].searchParams.get('limit')).toBe('20')

    renderWithProviders(
      <QcProductListClient
        initialProducts={products}
        initialAttention={attention}
        loadFailed={false}
      />,
    )

    expect((await screen.findAllByText(/艾普拉唑原料药/)).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('ILP260301')).toBeInTheDocument()
  })

  it('quality/inspection/[productId] 检验报表页（TC-014 交互切换标准）：服务端取数解包且切标准触发客户端重取', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const product = await fetchQcProductOrNull('qc-prod-1')
    expect(product?.name).toBe('艾普拉唑原料药')

    const standards = await fetchQcStandards('qc-prod-1')
    const defaultStdId = standards.find((s) => s.is_default)?.id
    const [items, batches, stats] = await Promise.all([
      fetchQcItems('qc-prod-1', defaultStdId),
      fetchQcBatches({ productId: 'qc-prod-1', page: 1, page_size: 20, standard_id: defaultStdId }),
      fetchQcStats('qc-prod-1', defaultStdId),
    ])

    expect(recorder.byPath('/api/v1/quality/qc-report/products/qc-prod-1/standards')).toHaveLength(1)
    expect(
      recorder.byPath('/api/v1/quality/qc-report/products/qc-prod-1/batches')[0].searchParams.get(
        'standard_id',
      ),
    ).toBe('qc-std-1')

    renderWithProviders(
      <QcReportClient
        productId="qc-prod-1"
        productName={product!.name}
        abbr={product!.abbr}
        qualityStandard={product!.quality_standard}
        initialItems={items}
        initialBatches={{ ...DEFAULT_QC_BATCH_PAGE, ...batches }}
        initialStats={stats}
        standards={standards.map((s) => ({ id: s.id, code: s.code, name: s.name }))}
      />,
    )

    expect((await screen.findAllByText(/艾普拉唑原料药/)).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('ILP260301')).toBeInTheDocument()

    // 切换标准页签 → 触发携带新 standard_id 的客户端重取
    const user = userEvent.setup()
    await user.click(screen.getByText('USP43'))

    await waitFor(() => {
      const batchReqs = recorder.byPath('/api/v1/quality/qc-report/products/qc-prod-1/batches')
      expect(batchReqs.some((r) => r.searchParams.get('standard_id') === 'qc-std-2')).toBe(true)
    })
  })

  it('quality/inspection/standards 检验标准页（TC-014 分页）：请求标准列表、渲染行并支持翻页到第 2 页与空态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        standards: DEFAULT_INSPECTION_STANDARDS,
        standardsTotal: 35,
      }),
    )

    const { unmount } = renderWithProviders(<InspectionStandardsPage />)

    expect(await screen.findByText('QS-RM-001')).toBeInTheDocument()
    expect(screen.getByText('枸橼酸铋钾质量标准')).toBeInTheDocument()

    const reqs = recorder.byPath('/api/v1/quality/standards')
    expect(reqs.length).toBeGreaterThanOrEqual(1)
    expect(reqs[0].searchParams.get('page')).toBe('1')
    expect(reqs[0].searchParams.get('page_size')).toBe('20')

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))

    await waitFor(() => {
      expect(
        recorder.byPath('/api/v1/quality/standards').some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    unmount()

    server.use(...createQualityHandlers(recorder, { standards: [], standardsTotal: 0 }))
    renderWithProviders(<InspectionStandardsPage />)
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
  })

  it('quality/inspection-table 与 [id] 详情页：验证信封解包修复后列表与详情行正确渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const { unmount } = renderWithProviders(<InspectionTableListPage />)

    expect(await screen.findByText('枸橼酸铋钾入厂检验记录表')).toBeInTheDocument()
    const listReqs = recorder.byPath('/api/v1/quality/inspection-table')
    expect(listReqs.length).toBeGreaterThanOrEqual(1)
    expect(listReqs[0].searchParams.get('page')).toBe('1')
    expect(listReqs[0].searchParams.get('page_size')).toBe('10')

    unmount()

    renderWithProviders(
      <Suspense fallback={<div>loading</div>}>
        <InspectionTableDetailPage params={createResolvedParams({ id: 'tbl-1' })} />
      </Suspense>,
    )

    expect(await screen.findByText(/枸橼酸铋钾入厂检验记录表/)).toBeInTheDocument()
    expect(await screen.findByDisplayValue('RM260301')).toBeInTheDocument()
    expect(screen.getByDisplayValue('99.7%（合格）')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/inspection-table/tbl-1').length).toBeGreaterThanOrEqual(1)
  })

  it('quality/inspection/[productId] 不存在品种时 fetchQcProductOrNull 返回 null', async () => {
    const recorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/quality/qc-report/products/{product_id}',
        404,
        { code: 404, message: '品种不存在' },
        'get',
        recorder,
      ),
    )

    const result = await fetchQcProductOrNull('missing-id')
    expect(result).toBeNull()
    expect(recorder.byPath('/api/v1/quality/qc-report/products/missing-id')).toHaveLength(1)
  })
})
