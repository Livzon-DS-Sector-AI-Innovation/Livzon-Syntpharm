import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { InspectionPage } from '@/components/equipment/inspection'
import { unwrapResponse } from '@/lib/api/server/base'
import {
  fetchCategories,
  fetchEquipments,
  fetchInspectionTemplates,
  fetchLocationTree,
} from '@/lib/api/server/equipment'
import { useInspectionStore } from '@/stores/inspection'
import { server } from '../../mocks/server'
import { createEquipmentHandlers } from '../../mocks/handlers/equipment'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('equipment/inspection/page.tsx（设备巡检）数据接线测试', () => {
  beforeEach(() => {
    useInspectionStore.setState({ activeTab: 'tasks', executingTaskId: null, templates: [] })
  })

  it('Function Entry：fetchInspectionTemplates 命中真实 OpenAPI 路径、透传 is_active 并解包分页', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    const [tplRes, eqRes, cats, locs] = await Promise.all([
      fetchInspectionTemplates({ is_active: true, page: 1, page_size: 200 }),
      fetchEquipments({ page: 1, page_size: 200 }),
      fetchCategories(),
      fetchLocationTree(),
    ])

    expect(tplRes.items).toHaveLength(1)
    expect((tplRes.items[0] as { name: string }).name).toBe('反应釜日常巡检模板')
    expect(tplRes.total).toBe(1)
    expect(Array.isArray(eqRes.data)).toBe(true)
    expect(unwrapResponse<unknown[]>(cats)).toHaveLength(1)
    expect(unwrapResponse<unknown[]>(locs)).toHaveLength(1)

    const tplCall = recorder.byPath('/api/v1/equipment/maintenance/inspection-templates/')[0]
    expect(tplCall.searchParams.get('is_active')).toBe('true')
    expect(tplCall.searchParams.get('page_size')).toBe('200')
  })

  it('Render Entry：InspectionPage 默认加载巡检任务，切换巡检路线与巡检模板页签均正确请求并渲染', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    renderWithProviders(
      <InspectionPage
        initialTemplates={[]}
        initialEquipments={[]}
        initialCategories={[]}
        initialLocations={[]}
      />,
    )

    expect(await screen.findByText('IT-20261224-001')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/equipment/inspection/tasks').length).toBeGreaterThanOrEqual(1)
    })

    await user.click(screen.getByRole('tab', { name: /巡检线路/ }))
    expect(await screen.findByText('101合成车间日常巡检路线')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/equipment/inspection/routes').length).toBeGreaterThanOrEqual(1)
    })

    await user.click(screen.getByRole('tab', { name: /巡检模板/ }))

    expect(await screen.findByText('反应釜日常巡检模板')).toBeInTheDocument()
    await waitFor(() => {
      expect(
        recorder.byPath('/api/v1/equipment/maintenance/inspection-templates/').length,
      ).toBeGreaterThanOrEqual(1)
    })
  })

  it('Render Entry：路线新建/保存后 triggerRoutesRefresh 递增刷新键，页面重新请求路线列表', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    renderWithProviders(
      <InspectionPage
        initialTemplates={[]}
        initialEquipments={[]}
        initialCategories={[]}
        initialLocations={[]}
      />,
    )

    await user.click(screen.getByRole('tab', { name: /巡检线路/ }))
    expect(await screen.findByText('101合成车间日常巡检路线')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/equipment/inspection/routes')).toHaveLength(1)
    })

    // 模拟路线抽屉保存成功后触发刷新（InspectionRouteDrawer / InspectionRouteEquipmentDrawer 的行为）
    useInspectionStore.getState().triggerRoutesRefresh()

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/equipment/inspection/routes')).toHaveLength(2)
    })
  })
})
