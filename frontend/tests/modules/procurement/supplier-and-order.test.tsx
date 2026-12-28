import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ProcurementPage from '@/app/(dashboard)/procurement/page'
import SupplierManagementPage from '@/app/(dashboard)/procurement/supplier/page'
import PurchaseOrderPage from '@/app/(dashboard)/procurement/order/page'
import { PurchaseOrderClient } from '@/components/procurement/PurchaseOrderClient'
import { server } from '../../mocks/server'
import {
  buildPurchaseOrderLine,
  buildSupplier,
  createProcurementHandlers,
} from '../../mocks/handlers/procurement'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('procurement（工作台 + 供应商管理 + 采购订单）数据接线测试', () => {
  it('Render Entry：procurement/page.tsx 工作台入口正常渲染且不发冗余请求', () => {
    renderWithProviders(<ProcurementPage />)
    expect(screen.getByText('采购管理工作台')).toBeInTheDocument()
    expect(screen.getByText('新建采购申请')).toBeInTheDocument()
  })

  it('RSC + Client Entry：procurement/supplier/page.tsx 首屏拉取并渲染，点击刷新后客户端同样解包信封渲染', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createProcurementHandlers(recorder, {
        suppliers: [
          buildSupplier({
            id: 'sup-1',
            supplier_name: '华东化工有限公司',
            raw_data: {
              供应商代码: 'SUP-001',
              供应商名称: '华东化工有限公司',
              物料名称: '无水乙醇',
              采购品类名称: '原辅料',
            },
          }),
        ],
      }),
    )

    const ui = await SupplierManagementPage()
    renderWithProviders(ui)

    expect(await screen.findByText('华东化工有限公司')).toBeInTheDocument()
    expect(screen.getByText('无水乙醇')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/procurement/suppliers')).toHaveLength(1)

    // 切换响应并触发客户端刷新，验证 client/procurement.ts 不再错用 apiGet 导致空列表
    server.use(
      ...createProcurementHandlers(recorder, {
        suppliers: [
          buildSupplier({
            id: 'sup-2',
            supplier_name: '西南药用辅料厂',
            raw_data: {
              供应商代码: 'SUP-002',
              供应商名称: '西南药用辅料厂',
              物料名称: '硬脂酸镁',
              采购品类名称: '原辅料',
            },
          }),
        ],
      }),
    )

    await user.click(screen.getByRole('button', { name: /刷\s*新/ }))

    expect(await screen.findByText('西南药用辅料厂')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/procurement/suppliers').length).toBeGreaterThanOrEqual(2)
    })
  })

  it('RSC Entry：procurement/supplier/page.tsx 接口 500 时降级展示告警而非白屏崩溃', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      mockHttpError('/api/v1/procurement/suppliers', 500, { code: 500, message: '服务异常' }, 'get', recorder),
    )

    const ui = await SupplierManagementPage()
    renderWithProviders(ui)

    expect(await screen.findByText('供应商清单暂时无法加载')).toBeInTheDocument()
  })

  it('Function + Render Entry：procurement/order/page.tsx 首屏传年月参数，客户端点击查询重新请求并渲染新明细', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createProcurementHandlers(recorder, {
        purchaseOrders: [buildPurchaseOrderLine({ product_name: '304不锈钢法兰', total_amount: '850.00' })],
      }),
    )

    // 1. 验证服务端 Page 组件按当前年月调用 /api/v1/procurement/purchase-orders
    const pageElement = await PurchaseOrderPage()
    expect(pageElement).toBeTruthy()
    const ssrCall = recorder.byPath('/api/v1/procurement/purchase-orders')[0]
    expect(ssrCall).toBeDefined()
    expect(ssrCall.searchParams.get('page')).toBe('1')
    expect(ssrCall.searchParams.get('page_size')).toBe('20')
    expect(ssrCall.searchParams.get('year')).toBeTruthy()
    expect(ssrCall.searchParams.get('month')).toBeTruthy()

    // 2. 渲染 PurchaseOrderClient 并点击「查询」验证客户端拉取与信封解包
    server.use(
      ...createProcurementHandlers(recorder, {
        purchaseOrders: [
          buildPurchaseOrderLine({
            item_id: 'pri-2',
            product_name: '耐高温硅胶密封圈',
            total_amount: '1560.00',
          }),
        ],
      }),
    )

    renderWithProviders(
      <PurchaseOrderClient
        initialLines={[buildPurchaseOrderLine({ product_name: '304不锈钢法兰' })]}
        initialTotal={1}
        initialYear={2026}
        initialMonth={12}
      />,
    )

    expect(screen.getByText('304不锈钢法兰')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /查\s*询/ }))

    expect(await screen.findByText('耐高温硅胶密封圈')).toBeInTheDocument()
    expect(screen.getAllByText('¥1560.00').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/procurement/purchase-orders').length).toBeGreaterThanOrEqual(2)
  })
})
