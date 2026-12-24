import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StatsDashboard } from '@/components/equipment'
import { unwrapResponse } from '@/lib/api/server/base'
import {
  fetchCalibrationPlans,
  fetchEquipmentStatistics,
  fetchOverdueMaintenancePlans,
  fetchStockWarnings,
  fetchWorkOrders,
  fetchWorkOrderStatistics,
} from '@/lib/api/server/equipment'
import { server } from '../../mocks/server'
import { buildCalibrationPlan, buildMaintenancePlan, createEquipmentHandlers } from '../../mocks/handlers/equipment'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('equipment/stats/page.tsx（设备管理概览看板）数据接线测试', () => {
  it('Function Entry：看板所需的 6 路服务端聚合接口全部正确发起请求并解包', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEquipmentHandlers(recorder))

    const [eqStats, woStats, warnings, overdue, calPlans, recentOrders] = await Promise.all([
      fetchEquipmentStatistics(),
      fetchWorkOrderStatistics(),
      fetchStockWarnings(),
      fetchOverdueMaintenancePlans(),
      fetchCalibrationPlans({ status: '启用', page_size: 100 }),
      fetchWorkOrders({ page: 1, page_size: 10 }),
    ])

    expect(unwrapResponse<{ total: number }>(eqStats).total).toBe(1)
    expect(unwrapResponse<{ total: number }>(woStats).total).toBe(1)
    expect(unwrapResponse<unknown[]>(warnings)).toHaveLength(1)
    expect(unwrapResponse<{ plan_name: string }[]>(overdue)[0].plan_name).toBe('逾期保养计划A')
    expect(unwrapResponse<unknown[]>(calPlans)).toHaveLength(1)
    expect(unwrapResponse<unknown[]>(recentOrders)).toHaveLength(1)

    expect(recorder.byPath('/api/v1/equipment/maintenance/plans/overdue')).toHaveLength(1)
    const calCall = recorder.byPath('/api/v1/equipment/maintenance/calibration/plans')[0]
    expect(calCall.searchParams.get('status')).toBe('启用')
    expect(calCall.searchParams.get('page_size')).toBe('100')
  })

  it('Render Entry：StatsDashboard 渲染设备汇总指标与逾期保养/工单信息', async () => {
    renderWithProviders(
      <StatsDashboard
        initialData={{
          equipmentStats: {
            total: 42,
            by_status: { '在用': 36, '备用': 4, '维修中': 2, '停用': 0, '报废': 0 },
            by_category: { '反应设备': 20 },
            by_location: { '101合成车间': 20 },
          } as never,
          workOrderStats: {
            total: 5,
            pending: 2,
            in_progress: 1,
            completed: 2,
            by_status: { '待接单': 2 },
            by_priority: { '高': 1 },
            by_type: { '故障维修': 5 },
          } as never,
          stockWarnings: [
            {
              spare_part: {
                id: 'sp-1',
                code: 'SP-SEAL-001',
                name: '204型机械密封件',
                specification: 'DN80',
                unit: '套',
                category: '密封件',
                default_supplier: '华东密封厂',
                unit_price: 420,
                is_active: true,
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
                created_by: null,
                updated_by: null,
              },
              stock: {
                id: 'stk-1',
                spare_part_id: 'sp-1',
                warehouse_location: 'A区-03货架',
                current_qty: 3,
                safety_qty: 5,
                min_order_qty: 10,
              },
              shortage: 2,
            },
          ],
          overduePlans: [buildMaintenancePlan({ plan_name: '逾期保养计划A' }) as never],
          calibrationPlans: [buildCalibrationPlan() as never],
          recentWorkOrders: [
            {
              id: 'wo-1',
              work_order_no: 'WO-2026-001',
              equipment_name: '101反应釜',
              status: '待处理',
              priority: '高',
              order_type: '故障维修',
            } as never,
          ],
        }}
      />,
    )

    expect(await screen.findByText('逾期保养计划A')).toBeInTheDocument()
    expect(screen.getByText('WO-2026-001')).toBeInTheDocument()
  })
})
