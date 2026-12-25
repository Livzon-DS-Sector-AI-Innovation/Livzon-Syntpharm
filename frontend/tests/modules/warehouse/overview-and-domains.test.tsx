import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import WarehouseOverviewPage from '@/app/(dashboard)/warehouse/page'
import RawMaterialPage from '@/app/(dashboard)/warehouse/raw-material/page'
import PackagingPage from '@/app/(dashboard)/warehouse/packaging/page'
import ProductPage from '@/app/(dashboard)/warehouse/product/page'
import { server } from '../../mocks/server'
import {
  buildFeishuDomainRecords,
  buildFeishuTable,
  createWarehouseHandlers,
} from '../../mocks/handlers/warehouse'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('warehouse（概览 + 成品/包材/五金飞书快照页）数据接线测试', () => {
  it('RSC Entry：warehouse/page.tsx 请求飞书表目录并汇总已启用表数与同步记录数', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createWarehouseHandlers(recorder, {
        tables: [
          buildFeishuTable({ id: 'tbl-1', is_enabled: true, record_count: 120 }),
          buildFeishuTable({ id: 'tbl-2', is_enabled: true, record_count: 80 }),
          buildFeishuTable({ id: 'tbl-3', is_enabled: false, record_count: 999 }),
        ],
      }),
    )

    const ui = await WarehouseOverviewPage()
    renderWithProviders(ui)

    expect(screen.getByText('仓储概览')).toBeInTheDocument()
    expect(screen.getByText('200')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/warehouse/feishu/tables')).toHaveLength(1)
  })

  it('RSC Entry：warehouse/page.tsx 接口失败时渲染 PageBoundary 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      mockHttpError('/api/v1/warehouse/feishu/tables', 500, { code: 500, message: '服务异常' }, 'get', recorder),
    )

    const ui = await WarehouseOverviewPage()
    renderWithProviders(ui)

    expect(screen.getByText('仓储概览')).toBeInTheDocument()
    expect(screen.getAllByText(/加载失败|稍后重试|暂时无法加载|服务暂时异常/).length).toBeGreaterThanOrEqual(1)
  })

  it('RSC Entry：warehouse/raw-material（成品）传 table_id 拉取域表目录与记录并渲染表格', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createWarehouseHandlers(recorder, {
        tables: [buildFeishuTable({ id: 'tbl-fp-1', business_domain: 'finished_product', name: '成品台账' })],
        domainRecords: buildFeishuDomainRecords({
          records: [{ record_id: 'r-1', fields: { 物料名称: '头孢呋辛成品', 批号: 'FP-2026-09' } }],
        }),
      }),
    )

    const ui = await RawMaterialPage({
      searchParams: Promise.resolve({ table_id: 'tbl-fp-1', keyword: '头孢' }),
    })
    renderWithProviders(ui)

    expect(screen.getByText('头孢呋辛成品')).toBeInTheDocument()
    expect(screen.getByText('FP-2026-09')).toBeInTheDocument()

    const tableCall = recorder.byPath('/api/v1/warehouse/feishu/tables')[0]
    expect(tableCall.searchParams.get('business_domain')).toBe('finished_product')
    const recCall = recorder.byPath('/api/v1/warehouse/feishu/domains/finished_product/records')[0]
    expect(recCall.searchParams.get('table_id')).toBe('tbl-fp-1')
    expect(recCall.searchParams.get('keyword')).toBe('头孢')
  })

  it('RSC Entry：warehouse/packaging（原辅料及包材）与 warehouse/product（五金）分别命中各自业务域接口并渲染记录', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createWarehouseHandlers(recorder, {
        tables: [buildFeishuTable({ id: 'tbl-pkg-1', business_domain: 'materials_packaging', name: '包材表' })],
        domainRecords: buildFeishuDomainRecords({
          records: [{ record_id: 'r-pkg', fields: { 物料名称: '药用铝塑复合袋', 批号: 'PK-2026-01' } }],
        }),
      }),
    )

    const pkgUi = await PackagingPage({
      searchParams: Promise.resolve({ table_id: 'tbl-pkg-1' }),
    })
    renderWithProviders(pkgUi)
    expect(screen.getByText('药用铝塑复合袋')).toBeInTheDocument()
    expect(
      recorder.byPath('/api/v1/warehouse/feishu/domains/materials_packaging/records'),
    ).toHaveLength(1)

    server.use(
      ...createWarehouseHandlers(recorder, {
        tables: [buildFeishuTable({ id: 'tbl-hw-1', business_domain: 'hardware', name: '五金表' })],
        domainRecords: buildFeishuDomainRecords({
          records: [{ record_id: 'r-hw', fields: { 物料名称: '316L卡箍接头', 批号: 'HW-2026-05' } }],
        }),
      }),
    )

    const prodUi = await ProductPage({
      searchParams: Promise.resolve({ table_id: 'tbl-hw-1' }),
    })
    renderWithProviders(prodUi)
    expect(screen.getByText('316L卡箍接头')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/warehouse/feishu/domains/hardware/records')).toHaveLength(1)
  })
})
