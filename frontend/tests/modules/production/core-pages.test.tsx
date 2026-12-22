import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ProductionDashboard from '@/app/(dashboard)/production/page'
import BatchesPage from '@/app/(dashboard)/production/batches/page'
import PlanPage from '@/app/(dashboard)/production/plan/page'
import ProcessPage from '@/app/(dashboard)/production/process/page'
import RecordsPage from '@/app/(dashboard)/production/records/page'
import BalancePage from '@/app/(dashboard)/production/balance/page'
import {
  getBatches,
  getMaterialBalance,
  getPlans,
  getProcessSpecs,
  getProductionRecords,
} from '@/actions/production'
import { BatchStatus } from '@/types/production'
import { setTestNavigation } from '../../setup'
import { server } from '../../mocks/server'
import {
  buildBatch,
  buildMaterialBalance,
  buildProcessSpec,
  buildProductionPlan,
  buildProductionRecord,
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

describe('production/plan/page.tsx（生产计划）数据接线测试', () => {
  it('Function Entry + Render Entry：请求 /api/v1/production/plans 并渲染计划行与月份搜索参数', async () => {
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
    renderWithProviders(<PlanPage />)

    expect(await screen.findByText('PLAN-2026-Q4')).toBeInTheDocument()
    expect(screen.getByText('四季度原料药排产计划')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/plans')[0].searchParams.get('plan_month')).toBe('2026-11')
  })

  it('空列表时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder, { plans: [] }))

    renderWithProviders(<PlanPage />)

    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
  })
})

describe('production/process/page.tsx（工艺规程）数据接线测试', () => {
  it('Function Entry + Render Entry：请求 /api/v1/production/process-specs 并透传产品编码查询参数', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        processSpecs: [
          buildProcessSpec({
            id: 'spec-10',
            spec_code: 'SOP-SYN-099',
            spec_name: '美罗培南精制工艺规程',
            product_code: 'API-099',
            version: 'V3.0',
          }),
        ],
      }),
    )

    const fnRes = await getProcessSpecs({ page: 1, page_size: 10, product_code: 'API-099' })
    expect(fnRes.data).toHaveLength(1)
    expect(recorder.byPath('/api/v1/production/process-specs')[0].searchParams.get('product_code')).toBe('API-099')
    recorder.clear()

    setTestNavigation({ search: 'product_code=API-099' })
    renderWithProviders(<ProcessPage />)

    expect(await screen.findByText('SOP-SYN-099')).toBeInTheDocument()
    expect(screen.getByText('美罗培南精制工艺规程')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/process-specs')[0].searchParams.get('product_code')).toBe('API-099')
  })
})

describe('production/records/page.tsx（生产记录）数据接线测试', () => {
  it('Function Entry + Render Entry：首屏拉取批次下拉，选择批次后请求批生产记录并渲染行', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        batches: [
          buildBatch({
            id: 'batch-rec-1',
            batch_no: 'B20261277',
            product_name: '美罗培南',
          }),
        ],
        productionRecords: [
          buildProductionRecord({
            id: 'rec-77',
            batch_id: 'batch-rec-1',
            record_no: 'EBR-77-01',
            step_name: '结晶析出与离心',
            operator_name: '孙工',
            result: '收率达标',
          }),
        ],
      }),
    )

    // Function Entry
    const fnRes = await getProductionRecords('batch-rec-1', 1, 50)
    expect(fnRes.data).toHaveLength(1)
    const fnCall = recorder.byPath('/api/v1/production/batches/batch-rec-1/records')[0]
    expect(fnCall.searchParams.get('page')).toBe('1')
    expect(fnCall.searchParams.get('page_size')).toBe('50')
    recorder.clear()

    renderWithProviders(<RecordsPage />)

    // 首屏拉取批次下拉，未选批次时展示引导空态
    expect(await screen.findByText('请先选择批次')).toBeInTheDocument()
    await waitFor(() => {
      const batchCalls = recorder.byPath('/api/v1/production/batches')
      expect(batchCalls.length).toBeGreaterThanOrEqual(1)
      expect(batchCalls[0].searchParams.get('page_size')).toBe('100')
    })

    // 选择批次后触发批记录查询
    const selectCombobox = screen.getByRole('combobox')
    await user.click(selectCombobox)
    const option = await screen.findByText(/B20261277/)
    await user.click(option)

    expect(await screen.findByText('EBR-77-01')).toBeInTheDocument()
    expect(screen.getByText('结晶析出与离心')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/batches/batch-rec-1/records')).toHaveLength(1)
  })
})

describe('production/balance/page.tsx（物料平衡）数据接线测试', () => {
  it('Function Entry + Render Entry：首屏拉取批次下拉，选择批次后请求物料平衡并渲染平衡率与结论', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        batches: [
          buildBatch({
            id: 'batch-bal-1',
            batch_no: 'B20261266',
            product_name: '头孢他啶',
          }),
        ],
        materialBalance: buildMaterialBalance({
          id: 'bal-66',
          batch_id: 'batch-bal-1',
          input_qty: 600,
          output_qty: 588,
          loss_qty: 12,
          balance_rate: 98.0,
          min_balance_rate: 95.0,
          is_balanced: true,
        }),
      }),
    )

    const fnRes = await getMaterialBalance('batch-bal-1')
    expect(fnRes.data.balance_rate).toBe(98.0)
    expect(recorder.byPath('/api/v1/production/batches/batch-bal-1/balance')).toHaveLength(1)
    recorder.clear()

    renderWithProviders(<BalancePage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/production/batches').length).toBeGreaterThanOrEqual(1)
    })

    const selectCombobox = screen.getByRole('combobox')
    await user.click(selectCombobox)
    const option = await screen.findByText(/B20261266/)
    await user.click(option)

    expect(await screen.findByText('物料平衡合格')).toBeInTheDocument()
    expect(screen.getByText(/98\.00%/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/production/batches/batch-bal-1/balance')).toHaveLength(1)
  })
})
