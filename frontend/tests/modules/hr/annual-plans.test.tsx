import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AnnualPlanPage, { generateMetadata } from '@/app/(dashboard)/hr/training/annual-plan/page'
import NewAnnualPlanPage from '@/app/(dashboard)/hr/training/annual-plan/new/page'
import { server } from '../../mocks/server'
import {
  buildAnnualTrainingPlan,
  buildAnnualTrainingPlanItem,
  buildDepartment,
  createHrHandlers,
} from '../../mocks/handlers/hr'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('hr 年度培训计划（全 3 种视图与新建页）数据接线（#128）', () => {
  it('AnnualPlanPage 模式 1（总列表 /hr/training/annual-plan）：拉取默认年份计划、弹窗拉取部门及空态', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        annualPlans: [
          buildAnnualTrainingPlan({
            id: 'plan-2026-rd',
            year: 2026,
            department: '合成研发中心',
            status: '审批通过',
          }),
        ],
        departments: [
          buildDepartment({ id: 'd-1', name: '合成研发中心', code: 'RD' }),
          buildDepartment({ id: 'd-2', name: '质量保证部', code: 'QA' }),
        ],
      }),
    )

    const ui = await AnnualPlanPage({ searchParams: Promise.resolve({}) })
    const { unmount } = renderWithProviders(ui)

    expect(await screen.findByText('合成研发中心')).toBeInTheDocument()
    expect(screen.getByText('2026 年度培训计划')).toBeInTheDocument()
    expect(screen.getByText('状态：审批通过')).toBeInTheDocument()

    const listReqs = recorder.byPath('/api/v1/hr/annual-training-plans')
    expect(listReqs).toHaveLength(1)
    expect(listReqs[0].searchParams.get('year')).toBe('2026')
    expect(listReqs[0].searchParams.get('page_size')).toBe('200')

    // 点击「新建年度计划」弹窗触发部门列表查询
    await user.click(screen.getByRole('button', { name: /新建年度计划/ }))
    await waitFor(() => {
      const deptReqs = recorder.byPath('/api/v1/hr/departments')
      expect(deptReqs).toHaveLength(1)
      expect(deptReqs[0].searchParams.get('page_size')).toBe('200')
    })

    unmount()

    // 空列表提示
    server.use(...createHrHandlers(recorder, { annualPlans: [] }))
    const emptyUi = await AnnualPlanPage({ searchParams: Promise.resolve({}) })
    renderWithProviders(emptyUi)
    expect(await screen.findByText('2026年暂无年度培训计划')).toBeInTheDocument()
  })

  it('AnnualPlanPage 模式 2（部门视图 /hr/training/annual-plan?department=质量保证部）：按部门查询及空态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        annualPlans: [
          buildAnnualTrainingPlan({
            id: 'plan-qa-2026',
            year: 2026,
            department: '质量保证部',
            status: '执行中',
          }),
        ],
      }),
    )

    const ui = await AnnualPlanPage({
      searchParams: Promise.resolve({ department: '质量保证部' }),
    })
    const { unmount } = renderWithProviders(ui)

    expect(await screen.findByText('2026 年度培训计划')).toBeInTheDocument()
    expect(screen.getByText('状态：执行中')).toBeInTheDocument()

    const reqs = recorder.byPath('/api/v1/hr/annual-training-plans')
    expect(reqs).toHaveLength(1)
    expect(reqs[0].searchParams.get('department')).toBe('质量保证部')
    expect(reqs[0].searchParams.get('page_size')).toBe('200')

    unmount()

    server.use(...createHrHandlers(recorder, { annualPlans: [] }))
    const emptyUi = await AnnualPlanPage({
      searchParams: Promise.resolve({ department: '质量保证部' }),
    })
    renderWithProviders(emptyUi)
    expect(await screen.findByText('质量保证部 暂无年度培训计划')).toBeInTheDocument()
  })

  it('AnnualPlanPage 模式 3（Hybrid 详情 /hr/training/annual-plan?id=plan-101）：Wave 1 服务端计划头 + Wave 2 明细与 tracking_status 渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        annualPlanDetail: buildAnnualTrainingPlan({
          id: 'plan-101',
          year: 2026,
          department: '质量保证部',
          status: '生效中',
        }),
        annualPlanItems: [
          buildAnnualTrainingPlanItem({
            id: 'item-1',
            plan_id: 'plan-101',
            month: '4月',
            content_and_textbook: 'GMP 偏差与 CAPA 实战',
            target_audience: 'QA 全员',
            confirmer: '周总监',
            confirm_date: '2026-04-12',
            tracking_status: '已评估',
          }),
        ],
      }),
    )

    // Wave 1：RSC 与 generateMetadata 分别校验服务端计划详情取数
    const meta = await generateMetadata({
      searchParams: Promise.resolve({ id: 'plan-101' }),
    })
    expect(meta.title).toBe('质量保证部2026年度培训计划')

    const ui = await AnnualPlanPage({
      searchParams: Promise.resolve({ id: 'plan-101' }),
    })
    expect(recorder.byPath('/api/v1/hr/annual-training-plans/plan-101')).toHaveLength(2)

    // Wave 2：AnnualPlanDetailClient 拉取明细、部门与讲师列表，并渲染 tracking_status
    renderWithProviders(ui)
    expect(screen.getByText('质量保证部2026年度培训计划')).toBeInTheDocument()
    expect(await screen.findByText('GMP 偏差与 CAPA 实战')).toBeInTheDocument()
    expect(screen.getByText('已评估')).toBeInTheDocument()
    expect(screen.getByText('周总监 / 2026-04-12')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/hr/annual-training-plans/plan-101/items')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/hr/departments')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/hr/trainers')).toHaveLength(1)

    // 500 故障时 generateMetadata 回退默认标题
    server.use(mockHttpError('/api/v1/hr/annual-training-plans/{plan_id}', 500))
    const fallbackMeta = await generateMetadata({
      searchParams: Promise.resolve({ id: 'plan-101' }),
    })
    expect(fallbackMeta.title).toBe('年度培训计划')
  })

  it('NewAnnualPlanPage (/hr/training/annual-plan/new)：挂载自动请求部门列表并渲染表单', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        departments: [
          buildDepartment({ id: 'd-qa', name: '质量保证部', code: 'QA' }),
          buildDepartment({ id: 'd-ehs', name: '安环部', code: 'EHS' }),
        ],
      }),
    )

    renderWithProviders(<NewAnnualPlanPage />)

    expect(await screen.findByRole('button', { name: /创建计划/ })).toBeInTheDocument()
    const deptReqs = recorder.byPath('/api/v1/hr/departments')
    expect(deptReqs).toHaveLength(1)
    expect(deptReqs[0].searchParams.get('page_size')).toBe('200')
  })
})
