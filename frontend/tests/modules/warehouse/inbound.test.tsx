import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import InboundRawMaterialsPage from '@/app/(dashboard)/warehouse/inbound/raw-materials/page'
import InboundTankersPage from '@/app/(dashboard)/warehouse/inbound/tankers/page'
import InboundTankerRulesPage from '@/app/(dashboard)/warehouse/inbound/tanker-rules/page'
import InboundMaterialsPage from '@/app/(dashboard)/warehouse/inbound/materials/page'
import { server } from '../../mocks/server'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import {
  buildInboundRecord,
  buildMaterialMaster,
  buildTankerRecord,
  buildTankerRule,
  createWarehouseHandlers,
} from '../../mocks/handlers/warehouse'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('warehouse/inbound（原料台账 + 槽车溶剂 + 槽车规则 + 物料档案）数据接线测试', () => {
  it('RSC Entry：inbound/raw-materials 透传筛选参数、并行拉取同步日志并渲染入库行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createWarehouseHandlers(recorder, {
        inboundRecords: [
          buildInboundRecord({
            internal_batch_no: 'RM-202612-088',
            material_name: '丙酮（原料级）',
            supplier_name: '华东溶剂有限公司',
          }),
        ],
      }),
    )

    const ui = await InboundRawMaterialsPage({
      searchParams: Promise.resolve({ keyword: '丙酮', page: '1', page_size: '20' }),
    })
    renderWithProviders(ui)

    expect(screen.getByText('RM-202612-088')).toBeInTheDocument()
    expect(screen.getByText('丙酮（原料级）')).toBeInTheDocument()
    expect(screen.getByText('华东溶剂有限公司')).toBeInTheDocument()

    const listCall = recorder.byPath('/api/v1/warehouse/inbound/raw-materials')[0]
    expect(listCall.searchParams.get('keyword')).toBe('丙酮')
    const logCall = recorder.byPath('/api/v1/warehouse/inbound/sync/logs')[0]
    expect(logCall.searchParams.get('direction')).toBe('feishu_to_inbound')
    expect(logCall.searchParams.get('limit')).toBe('1')
  })

  it('RSC Entry：inbound/tankers 拉取槽车记录与同步日志并渲染批次与数量', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createWarehouseHandlers(recorder, {
        tankerRecords: [
          buildTankerRecord({
            internal_batch_no: 'TK-202612-008',
            material_name: '二氯甲烷（槽车）',
            supplier_name: '鲁西化工物流',
          }),
        ],
      }),
    )

    const ui = await InboundTankersPage({
      searchParams: Promise.resolve({ batch_no: 'TK-202612', page: '1', page_size: '20' }),
    })
    renderWithProviders(ui)

    expect(screen.getByText('TK-202612-008')).toBeInTheDocument()
    expect(screen.getByText('二氯甲烷（槽车）')).toBeInTheDocument()
    expect(screen.getByText('鲁西化工物流')).toBeInTheDocument()

    const tankerCall = recorder.byPath('/api/v1/warehouse/inbound/tankers')[0]
    expect(tankerCall.searchParams.get('batch_no')).toBe('TK-202612')
  })

  it('RSC Entry：inbound/tanker-rules 拉取槽车分流规则并渲染物料名与别名标签', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createWarehouseHandlers(recorder, {
        tankerRules: [buildTankerRule({ material_name: '乙酸乙酯', aliases: ['EA', '醋酸乙酯'] })],
      }),
    )

    const ui = await InboundTankerRulesPage()
    renderWithProviders(ui)

    expect(screen.getByText('乙酸乙酯')).toBeInTheDocument()
    expect(screen.getByText('EA')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/warehouse/inbound/tanker-rules')).toHaveLength(1)
  })

  it('RSC Entry：inbound/materials 拉取物料档案并渲染，接口 500 时降级为 PageBoundary', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createWarehouseHandlers(recorder, {
        materials: [buildMaterialMaster({ material_code: 'MM-3001', name: '药用活性炭' })],
      }),
    )

    const ui = await InboundMaterialsPage({
      searchParams: Promise.resolve({ keyword: '活性炭', page: '1', page_size: '20' }),
    })
    renderWithProviders(ui)

    expect(screen.getByText('药用活性炭')).toBeInTheDocument()
    expect(screen.getByText('MM-3001')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/warehouse/inbound/materials')[0].searchParams.get('keyword')).toBe('活性炭')

    // 错误态
    server.use(
      mockHttpError('/api/v1/warehouse/inbound/materials', 500, { code: 500, message: '服务异常' }, 'get', recorder),
    )
    const errUi = await InboundMaterialsPage({ searchParams: Promise.resolve({}) })
    renderWithProviders(errUi)
    expect(screen.getAllByText(/加载失败|稍后重试|暂时无法加载|服务暂时异常/).length).toBeGreaterThanOrEqual(1)
  })
})
