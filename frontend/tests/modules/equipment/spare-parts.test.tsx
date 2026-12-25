import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { SparePartsPage } from '@/components/equipment'
import { unwrapPaginated, unwrapResponse } from '@/lib/api/server/base'
import { fetchSpareParts, fetchStockWarnings } from '@/lib/api/server/equipment'
import type { StockWarningResponse } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import { server } from '../../mocks/server'
import { createEquipmentHandlers, type SparePartSchema } from '../../mocks/handlers/equipment'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('equipment/spare-parts/page.tsx（备件管理）数据接线测试', () => {
  beforeEach(() => {
    useEquipmentStore.setState({
      sparePartPage: 1,
      sparePartPageSize: 20,
      sparePartKeyword: '',
      spareParts: [],
      sparePartTotal: 0,
      stockWarnings: [],
    })
  })

  it('Function Entry：fetchSpareParts 与 fetchStockWarnings 正确传参并经信封解包', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    const [partsRaw, warningsRaw] = await Promise.all([
      fetchSpareParts({ keyword: '密封', page: 1, page_size: 20 }),
      fetchStockWarnings(),
    ])

    const paged = unwrapPaginated<SparePartSchema>(partsRaw)
    expect(paged.items).toHaveLength(1)
    expect(paged.items[0].code).toBe('SP-SEAL-001')
    expect(paged.total).toBe(1)

    const warnings = unwrapResponse<StockWarningResponse[]>(warningsRaw)
    expect(warnings).toHaveLength(1)
    expect(warnings[0].spare_part.code).toBe('SP-SEAL-001')

    expect(recorder.byPath('/api/v1/equipment/spare-parts')[0].searchParams.get('keyword')).toBe('密封')
    expect(recorder.byPath('/api/v1/equipment/spare-parts/stock/warnings')).toHaveLength(1)
  })

  it('Render Entry：SparePartsPage 请求备件与预警接口并渲染备件行', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    renderWithProviders(
      <SparePartsPage initialSpareParts={[]} initialSparePartTotal={0} initialStockWarnings={[]} />,
    )

    expect(await screen.findByText('204型机械密封件')).toBeInTheDocument()
    expect(screen.getByText('SP-SEAL-001')).toBeInTheDocument()

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/equipment/spare-parts/stock/warnings').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('Render Entry：备件接口失败时展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))
    server.use(mockHttpError('/api/v1/equipment/spare-parts/', 500, { code: 500, message: '查询异常' }, 'get', recorder))

    renderWithProviders(
      <SparePartsPage initialSpareParts={[]} initialSparePartTotal={0} initialStockWarnings={[]} />,
    )

    expect(await screen.findByRole('button', { name: /重\s*试/ })).toBeInTheDocument()
  })
})
