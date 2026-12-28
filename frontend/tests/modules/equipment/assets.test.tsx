import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EquipmentPage } from '@/app/(dashboard)/equipment/assets/EquipmentPage'
import { unwrapResponse } from '@/lib/api/server/base'
import {
  fetchCategoryTree,
  fetchDepartments,
  fetchEquipments,
  fetchEquipmentStatistics,
  fetchLocationTree,
} from '@/lib/api/server/equipment'
import { server } from '../../mocks/server'
import { buildEquipment, createEquipmentHandlers } from '../../mocks/handlers/equipment'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('equipment/assets/page.tsx（设备资产台账）数据接线测试', () => {
  it('Function Entry：服务端取数函数正确透传筛选参数并解包设备列表与统计信封', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEquipmentHandlers(recorder, {
        equipments: [buildEquipment({ id: 'eq-201', name: '201离心机', asset_no: 'FA-201' })],
      }),
    )

    const [categories, locations, eqRes, statsRes, departments] = await Promise.all([
      fetchCategoryTree(),
      fetchLocationTree(),
      fetchEquipments({ page: 1, page_size: 20, keyword: '离心机' }),
      fetchEquipmentStatistics({}),
      fetchDepartments(),
    ])

    expect(unwrapResponse<unknown[]>(categories)).toHaveLength(1)
    expect(unwrapResponse<unknown[]>(locations)).toHaveLength(1)
    expect(departments).toHaveLength(1)
    expect(unwrapResponse<{ name: string }[]>(eqRes)[0].name).toBe('201离心机')
    expect(unwrapResponse<{ total: number }>(statsRes).total).toBe(1)

    expect(recorder.byPath('/api/v1/equipment/categories')[0].searchParams.get('tree')).toBe('true')
    expect(recorder.byPath('/api/v1/equipment/locations')[0].searchParams.get('tree')).toBe('true')
    expect(recorder.byPath('/api/v1/equipment/equipments')[0].searchParams.get('keyword')).toBe('离心机')
    expect(recorder.byPath('/api/v1/equipment/equipments/statistics')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/equipment/departments')).toHaveLength(1)
  })

  it('Render Entry：EquipmentPage 渲染设备资产行与统计数据', async () => {
    const recorder = createRequestRecorder()
    const item = buildEquipment({ id: 'eq-101', name: '101反应釜', asset_no: 'FA-2026-001' })
    server.use(...createEquipmentHandlers(recorder, { equipments: [item] }))

    renderWithProviders(
      <EquipmentPage
        initialCategories={[]}
        initialLocations={[]}
        initialEquipments={[item as never]}
        initialTotal={1}
        initialStatistics={null}
        initialDepartments={[]}
      />,
    )

    expect(await screen.findByText('101反应釜')).toBeInTheDocument()
    expect(screen.getByText('FA-2026-001')).toBeInTheDocument()

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/equipment/equipments/statistics').length).toBeGreaterThanOrEqual(1)
    })
  })
})
