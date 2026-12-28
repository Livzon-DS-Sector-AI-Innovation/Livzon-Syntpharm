import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ProductionDashboard from '@/app/(dashboard)/production/page'
import BatchesPage from '@/app/(dashboard)/production/batches/page'
import PlanPage from '@/app/(dashboard)/production/plan/page'
import PlanMatrixPage from '@/app/(dashboard)/production/plan/[planId]/page'
import SalesPlanPage from '@/app/(dashboard)/production/sales-plan/page'
import SalesPlanDetailPage from '@/app/(dashboard)/production/sales-plan/[planId]/page'
import { getBatches, getPlans, getSalesPlans } from '@/actions/production'
import { BatchStatus } from '@/types/production'
import { setTestNavigation } from '../../setup'
import { server } from '../../mocks/server'
import {
  buildBatch,
  buildPlanMatrix,
  buildProductionPlan,
  buildSalesLine,
  buildSalesPlan,
  createProductionHandlers,
} from '../../mocks/handlers/production'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('production/page.tsx（生产管理概览）数据接线测试', () => {
  it('发起 /api/v1/production/batches?page_size=100 并渲染统计卡片与最近批次', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        batches: [
          buildBatch({
            id: 'b-dash-1',
            batch_no: 'B20261288',
            product_code: 'API-88',
            product_name: '头孢呋辛钠',
            status: 'in_progress',
          }),
          buildBatch({
            id: 'b-dash-2',
            batch_no: 'B20261289',
            product_code: 'API-89',
            product_name: '阿奇霉素',
            status: 'completed',
          }),
        ],
      }),
    )

    renderWithProviders(<ProductionDashboard />)

    expect(await screen.findByText('B20261288')).toBeInTheDocument()
    expect(screen.getByText('B20261289')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()

    const calls = recorder.byPath('/api/v1/production/batches')
    expect(calls.length).toBeGreaterThanOrEqual(1)
    expect(calls[0].searchParams.get('page_size')).toBe('100')
  })

  it('后端 500 错误时展示 DataUnavailable 降级态而非伪装成空表', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder))
    server.use(mockHttpError('/api/v1/production/batches', 500, undefined, 'get', recorder))

    renderWithProviders(<ProductionDashboard />)

    expect(await screen.findByText(/重新加载|重试/)).toBeInTheDocument()
    expect(screen.queryByText('B20261201')).not.toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/batches').length).toBeGreaterThanOrEqual(1)
  })
})

describe('production/batches/page.tsx（批次管理）数据接线测试', () => {
  it('Function Entry + Render Entry：按分页与批号筛选透传 query 参数并渲染批次列表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        batches: [
          buildBatch({
            id: 'b-list-1',
            batch_no: 'B20261205',
            product_code: 'API-105',
            product_name: '盐酸克林霉素',
          }),
        ],
      }),
    )

    // Function Entry：校验 Server Action -> server API -> 信封透传
    const raw = await getBatches({ page: 2, page_size: 10, status: BatchStatus.IN_PROGRESS, batch_no: 'B2026' })
    expect(raw.code).toBe(200)
    expect(raw.data).toHaveLength(1)
    const fnCall = recorder.byPath('/api/v1/production/batches')[0]
    expect(fnCall.searchParams.get('page')).toBe('2')
    expect(fnCall.searchParams.get('page_size')).toBe('10')
    expect(fnCall.searchParams.get('status')).toBe('in_progress')
    expect(fnCall.searchParams.get('batch_no')).toBe('B2026')

    recorder.clear()

    // Render Entry（含 URL 回链筛选参数 batch_no）
    setTestNavigation({ search: 'batch_no=B20261205' })
    renderWithProviders(<BatchesPage />)

    expect(await screen.findByText('B20261205')).toBeInTheDocument()
    expect(screen.getByText('盐酸克林霉素')).toBeInTheDocument()
    const initCall = recorder.byPath('/api/v1/production/batches')[0]
    expect(initCall.searchParams.get('page')).toBe('1')
    expect(initCall.searchParams.get('page_size')).toBe('20')
    expect(initCall.searchParams.get('batch_no')).toBe('B20261205')
  })

  it('空列表时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder, { batches: [] }))

    renderWithProviders(<BatchesPage />)

    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
  })
})

describe('production/plan/page.tsx（生产计划列表）数据接线测试', () => {
  it('Function Entry + RSC/Client Render Entry：校验权限后请求 /api/v1/production/plans 并渲染计划行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        plans: [
          buildProductionPlan({
            id: 'plan-10',
            plan_no: 'PLAN-2026-Q4',
            plan_name: '四季度原料药排产计划',
            plan_month: '2026-12',
          }),
        ],
      }),
    )

    const fnRes = await getPlans({ page: 1, page_size: 10, plan_month: '2026-12' })
    expect(fnRes.data).toHaveLength(1)
    expect(recorder.byPath('/api/v1/production/plans')[0].searchParams.get('plan_month')).toBe('2026-12')
    recorder.clear()

    setTestNavigation({ search: 'plan_month=2026-11' })
    const ui = await PlanPage()
    renderWithProviders(ui)

    expect(await screen.findByText('PLAN-2026-Q4')).toBeInTheDocument()
    expect(screen.getByText('四季度原料药排产计划')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/plans')[0].searchParams.get('plan_month')).toBe('2026-11')
  })

  it('缺少生产计划查看权限时渲染无权限边界', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        auth: { permissions: [], isSuperuser: false },
      }),
    )

    const ui = await PlanPage()
    renderWithProviders(ui)

    expect(screen.getByText(/访问生产计划需要/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/plans')).toHaveLength(0)
  })
})

describe('production/plan/[planId]/page.tsx（生产计划矩阵）数据接线测试', () => {
  it('并发拉取计划头、矩阵与校验结果并渲染车间工序排产行', async () => {
    const recorder = createRequestRecorder()
    const plan = buildProductionPlan({
      id: 'plan-10',
      plan_no: 'PLAN-2026-M12',
      plan_name: '12月排产矩阵',
    })
    server.use(
      ...createProductionHandlers(recorder, {
        plans: [plan],
        planMatrix: buildPlanMatrix({
          plan_id: 'plan-10',
          plan_no: 'PLAN-2026-M12',
          plan_name: '12月排产矩阵',
        }),
      }),
    )

    const ui = await PlanMatrixPage({ params: Promise.resolve({ planId: 'plan-10' }) })
    renderWithProviders(ui)

    expect(await screen.findByText('101头孢车间')).toBeInTheDocument()
    expect(screen.getByText(/头孢曲松钠/)).toBeInTheDocument()

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/production/plans/plan-10').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/production/plans/plan-10/matrix').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/production/plans/plan-10/validation').length).toBeGreaterThanOrEqual(1)
    })
  })
})

describe('production/sales-plan/page.tsx 与 [planId]/page.tsx（销售计划）数据接线测试', () => {
  it('销售计划列表：Function Entry + Render Entry 透传 plan_month 并渲染计划编号', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        salesPlans: [
          buildSalesPlan({
            id: 'sp-10',
            plan_no: 'SP-2026-12',
            plan_month: '2026-12',
            remark: '12月销售排期',
          }),
        ],
      }),
    )

    const fnRes = await getSalesPlans({ page: 1, page_size: 10, plan_month: '2026-12' })
    expect(fnRes.data).toHaveLength(1)
    expect(recorder.byPath('/api/v1/production/sales-plans')[0].searchParams.get('plan_month')).toBe('2026-12')
    recorder.clear()

    setTestNavigation({ search: 'plan_month=2026-12' })
    const ui = await SalesPlanPage()
    renderWithProviders(ui)

    expect(await screen.findByText('SP-2026-12')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/sales-plans')[0].searchParams.get('plan_month')).toBe('2026-12')
  })

  it('销售计划详情：并发拉取计划头、明细、汇总与校验结果并渲染客户明细', async () => {
    const recorder = createRequestRecorder()
    const salesPlan = buildSalesPlan({ id: 'sp-10', plan_no: 'SP-2026-12' })
    server.use(
      ...createProductionHandlers(recorder, {
        salesPlans: [salesPlan],
        salesLines: [
          buildSalesLine({
            id: 'sl-10',
            plan_id: 'sp-10',
            product_name: '头孢曲松钠',
            customer_name: '华南制药有限公司',
          }),
        ],
      }),
    )

    const ui = await SalesPlanDetailPage({ params: Promise.resolve({ planId: 'sp-10' }) })
    renderWithProviders(ui)

    expect(await screen.findByText('华南制药有限公司')).toBeInTheDocument()
    expect(screen.getByText('头孢曲松钠')).toBeInTheDocument()

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/production/sales-plans/sp-10').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/production/sales-plans/sp-10/lines').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/production/sales-plans/sp-10/summaries').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/production/sales-plans/sp-10/validation').length).toBeGreaterThanOrEqual(1)
    })
  })
})
