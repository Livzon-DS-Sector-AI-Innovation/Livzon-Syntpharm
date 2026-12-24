import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ContractSummaryPage from '@/app/(dashboard)/procurement/contract-summary/page'
import ContractGenerationCategoryPage from '@/app/(dashboard)/procurement/contract-generation/[category]/page'
import { ContractGenerationClient } from '@/components/procurement/ContractGenerationClient'
import { InvoiceRecognitionClient } from '@/components/procurement/InvoiceRecognitionClient'
import { server } from '../../mocks/server'
import {
  buildContractRecord,
  buildInvoiceRecord,
  createProcurementHandlers,
} from '../../mocks/handlers/procurement'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('procurement（合同汇总 + 合同生成 + 发票识别）数据接线测试', () => {
  it('RSC + Client Entry：contract-summary/page.tsx 首屏渲染合同卡片，刷新后走客户端接口并解包信封', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createProcurementHandlers(recorder, {
        contracts: [
          buildContractRecord({
            id: 'con-1',
            title: '2026年12月原料药辅料采购合同',
            contract_number: 'LZNX-2026-1201',
          }),
        ],
      }),
    )

    const ui = await ContractSummaryPage()
    renderWithProviders(ui)

    expect(await screen.findByText('2026年12月原料药辅料采购合同')).toBeInTheDocument()
    expect(screen.getByText('LZNX-2026-1201')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/procurement/contracts')).toHaveLength(1)

    // 切换响应并点击刷新，验证客户端解包正常
    server.use(
      ...createProcurementHandlers(recorder, {
        contracts: [
          buildContractRecord({
            id: 'con-2',
            title: '2027年固定资产离心机采购合同',
            contract_number: 'LZNX-2027-0002',
            category: 'fixed-assets',
          }),
        ],
      }),
    )

    await user.click(screen.getByRole('button', { name: /刷\s*新/ }))

    expect(await screen.findByText('2027年固定资产离心机采购合同')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/procurement/contracts').length).toBeGreaterThanOrEqual(2)
  })

  it('RSC Entry：contract-summary/page.tsx 接口失败时显示首屏降级提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      mockHttpError('/api/v1/procurement/contracts', 500, { code: 500, message: '查询失败' }, 'get', recorder),
    )

    const ui = await ContractSummaryPage()
    renderWithProviders(ui)

    expect(await screen.findByText('合同汇总首屏加载失败')).toBeInTheDocument()
  })

  it('Function + Render Entry：contract-generation/[category]/page.tsx 校验路由分类并渲染对应模板表单', async () => {
    const recorder = createRequestRecorder()
    server.use(...createSharedAuthHandlers(recorder))

    const validElement = await ContractGenerationCategoryPage({
      params: Promise.resolve({ category: 'fixed-assets' }),
    })
    expect(validElement).toBeTruthy()

    await expect(
      ContractGenerationCategoryPage({ params: Promise.resolve({ category: 'bad-type' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')

    renderWithProviders(
      <ContractGenerationClient category="fixed-assets" categoryLabel="固定资产" />,
    )

    expect(screen.getByText('固定资产合同生成')).toBeInTheDocument()
    expect(screen.getByText('固定资产条款')).toBeInTheDocument()
  })

  it('Render Entry：invoice-recognition/page.tsx 挂载后请求历史记录接口并渲染发票号码与销售方汇总', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createProcurementHandlers(recorder, {
        invoiceRecords: [
          buildInvoiceRecord({
            id: 'inv-101',
            invoice_number: '26322000000999888777',
            seller_name: '宁波精密仪器有限公司',
            total_amount_with_tax_small: '2260.00',
          }),
        ],
      }),
    )

    renderWithProviders(
      <InvoiceRecognitionClient initialRecords={[]} initialTotal={0} />,
    )

    expect(await screen.findByText('26322000000999888777')).toBeInTheDocument()
    expect(screen.getAllByText('宁波精密仪器有限公司').length).toBeGreaterThanOrEqual(1)
    await waitFor(() => {
      expect(
        recorder.byPath('/api/v1/procurement/invoices/recognition-records').length,
      ).toBeGreaterThanOrEqual(1)
    })
  })
})
