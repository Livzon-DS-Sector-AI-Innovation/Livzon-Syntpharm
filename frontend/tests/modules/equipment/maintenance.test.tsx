import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { MaintenancePage } from '@/components/equipment'
import { unwrapResponse } from '@/lib/api/server/base'
import {
  fetchCalibrationPlans,
  fetchCalibrationRecords,
  fetchFailureCodes,
  fetchMaintenancePlans,
  fetchWorkOrders,
  fetchWorkOrderStatistics,
} from '@/lib/api/server/equipment'
import { useEquipmentStore } from '@/stores/equipment'
import { server } from '../../mocks/server'
import { createEquipmentHandlers } from '../../mocks/handlers/equipment'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('equipment/maintenance/page.tsx（设备维保与校准）数据接线测试', () => {
  beforeEach(() => {
    useEquipmentStore.setState({ maintenanceTab: 'work-orders' })
  })

  it('Function Entry：维保工单、统计、故障代码、校准与保养计划接口均正确请求并解包', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    const [orders, woStats, symptoms, causes, actions, calPlans, calRecs, mPlans] = await Promise.all([
      fetchWorkOrders({ page: 1, page_size: 20, status: '待处理' }),
      fetchWorkOrderStatistics(),
      fetchFailureCodes('symptoms'),
      fetchFailureCodes('causes'),
      fetchFailureCodes('actions'),
      fetchCalibrationPlans({ page: 1, page_size: 20 }),
      fetchCalibrationRecords({ page: 1, page_size: 20 }),
      fetchMaintenancePlans({ page: 1, page_size: 20 }),
    ])

    expect(unwrapResponse<{ work_order_no: string }[]>(orders)[0].work_order_no).toBe('WO-2026-001')
    expect(unwrapResponse<{ total: number }>(woStats).total).toBe(1)
    expect(unwrapResponse<{ code: string }[]>(symptoms)[0].code).toBe('SYM-01')
    expect(unwrapResponse<{ code: string }[]>(causes)).toHaveLength(1)
    expect(unwrapResponse<{ code: string }[]>(actions)).toHaveLength(1)
    expect(unwrapResponse<{ calibration_type: string }[]>(calPlans)[0].calibration_type).toBe('外部检定')
    expect(unwrapResponse<{ certificate_no: string }[]>(calRecs)[0].certificate_no).toBe('CERT-2026-001')
    expect(unwrapResponse<{ plan_name: string }[]>(mPlans)[0].plan_name).toBe('101反应釜月度保养')

    expect(recorder.byPath('/api/v1/equipment/maintenance/work-orders')[0].searchParams.get('status')).toBe('待处理')
    expect(recorder.byPath('/api/v1/equipment/maintenance/calibration/plans')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/equipment/maintenance/calibration/records')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/equipment/maintenance/plans')).toHaveLength(1)
  })

  it('Render Entry：MaintenancePage 拉取接单超时配置与工单并渲染工单列表', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    renderWithProviders(
      <MaintenancePage
        initialEquipments={[]}
        initialWorkOrders={[]}
        initialWorkOrderTotal={0}
        initialWorkOrderStatistics={{
          total: 0,
          pending: 0,
          in_progress: 0,
          completed: 0,
          by_status: {},
          by_priority: {},
          by_type: {},
        } as never}
        initialFailureCodes={{ symptoms: [], causes: [], actions: [] }}
        initialCalibrationPlans={[]}
        initialCalibrationPlanTotal={0}
        initialCalibrationRecords={[]}
        initialCalibrationRecordTotal={0}
        initialMaintenancePlans={[]}
        initialMaintenancePlanTotal={0}
      />,
    )

    expect(await screen.findByText('WO-2026-001')).toBeInTheDocument()
    expect(screen.getByText('机械密封渗漏处理')).toBeInTheDocument()
    await waitFor(() => {
      expect(
        recorder.byPath('/api/v1/equipment/maintenance/config/claim-timeout').length,
      ).toBeGreaterThanOrEqual(1)
      expect(
        recorder.byPath('/api/v1/equipment/maintenance/work-orders/').length +
          recorder.byPath('/api/v1/equipment/maintenance/work-orders').length,
      ).toBeGreaterThanOrEqual(1)
    })
  })
})
