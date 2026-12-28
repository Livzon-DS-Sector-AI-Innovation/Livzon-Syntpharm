import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import RegistrationPage from '@/app/(dashboard)/registration/page'
import ProjectsPage from '@/app/(dashboard)/registration/projects/page'
import ReviewPage from '@/app/(dashboard)/registration/review/page'
import {
  fetchProjectKpiServer,
  fetchProjectLogsServer,
  fetchRegistrationProjectsServer,
} from '@/actions/registration'
import { server } from '../../mocks/server'
import {
  buildDrug,
  buildDrugPrediction,
  buildLedgerSummary,
  buildProgressLog,
  buildProjectKpi,
  buildRegistrationProject,
  createRegistrationHandlers,
} from '../../mocks/handlers/registration'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('registration/page.tsx（注册管理概览）数据接线测试', () => {
  it('并发拉取台账汇总、审评品种与在审预测并渲染核心指标和待办队列', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        ledgerSummary: buildLedgerSummary({
          domestic_count: 33,
          overseas_count: 19,
          overseas_countries: 14,
          copp_count: 11,
          wc_count: 7,
          reviewing_count: 6,
        }),
        drugs: [
          buildDrug({
            id: 'drug-home-1',
            name: '注射用美罗培南',
            acceptance_date: '2026-07-01',
          }),
        ],
        drugPrediction: buildDrugPrediction({
          drug_id: 'drug-home-1',
          estimated_approval_date: '2027-05-20',
        }),
      }),
    )

    renderWithProviders(<RegistrationPage />)

    expect(await screen.findByText('注射用美罗培南', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText(/COPP 11 份 · WC 7 份证书/)).toBeInTheDocument()
    expect(screen.getByText('14')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/registration/ledger/summary').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/registration/drugs').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/registration/drugs/drug-home-1/prediction').length).toBeGreaterThanOrEqual(1)
  })
})

describe('registration/projects/page.tsx（注册项目）数据接线测试', () => {
  it('Function Entry + Render Entry：拉取项目列表、KPI 与审评品种，点击项目抽屉拉取进展日志', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        projects: [
          buildRegistrationProject({
            id: 'proj-reg-99',
            project_no: 'REG-2026-099',
            name: '盐酸万古霉素欧盟CEP申报',
            product_name: '盐酸万古霉素',
            latest_progress: '已完成杂质谱研究',
            latest_log: buildProgressLog({
              id: 'log-latest-99',
              project_id: 'proj-reg-99',
              content: '已完成杂质谱研究',
            }),
          }),
        ],
        projectKpi: buildProjectKpi({
          pre_submission: 5,
          accepted_reviewing: 8,
          due_soon: 1,
          approved: 12,
        }),
        projectLogs: [
          buildProgressLog({
            id: 'log-99',
            project_id: 'proj-reg-99',
            content: '已提交EDQM官方补正回复',
          }),
        ],
      }),
    )

    // Function Entry：校验服务端代理路径与查询参数
    const [fnProjects, fnKpi, fnLogs] = await Promise.all([
      fetchRegistrationProjectsServer({ search: '万古霉素', status: 'in_progress' }),
      fetchProjectKpiServer(),
      fetchProjectLogsServer('proj-reg-99'),
    ])
    expect(fnProjects).toHaveLength(1)
    expect(fnKpi.approved).toBe(12)
    expect(fnLogs[0].content).toBe('已提交EDQM官方补正回复')
    const projCall = recorder.byPath('/api/v1/registration/projects/')[0]
    expect(projCall.searchParams.get('search')).toBe('万古霉素')
    expect(projCall.searchParams.get('status')).toBe('in_progress')
    recorder.clear()

    // Render Entry
    renderWithProviders(<ProjectsPage />)

    expect(await screen.findByText('盐酸万古霉素欧盟CEP申报')).toBeInTheDocument()
    expect(screen.getByText('已完成杂质谱研究')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/projects/').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/registration/projects/kpi').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/registration/drugs').length).toBeGreaterThanOrEqual(1)

    // 点击项目行打开详情抽屉并加载进展日志
    await user.click(screen.getByText('盐酸万古霉素欧盟CEP申报'))

    expect(await screen.findByText('已提交EDQM官方补正回复', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/projects/proj-reg-99/logs').length).toBeGreaterThanOrEqual(1)
  })

  it('项目列表 500 错误时展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createRegistrationHandlers(recorder))
    server.use(mockHttpError('/api/v1/registration/projects/', 500, undefined, 'get', recorder))

    renderWithProviders(<ProjectsPage />)

    expect(await screen.findByText(/重新加载|重试/)).toBeInTheDocument()
    expect(screen.queryByText('头孢曲松钠国内登记项目')).not.toBeInTheDocument()
  })
})

describe('registration/review/page.tsx（审评进度）数据接线测试', () => {
  it('拉取审评品种列表并渲染，点击品种打开详情抽屉拉取预测与关联项目', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        drugs: [
          buildDrug({
            id: 'drug-rev-1',
            name: '阿托伐他汀钙原料药',
            type: '化学原料药',
            acceptance_date: '2026-04-10',
            registration_number: 'Y20260000888',
          }),
        ],
        drugPrediction: buildDrugPrediction({
          drug_id: 'drug-rev-1',
          estimated_approval_date: '2027-02-28',
        }),
        projects: [
          buildRegistrationProject({
            id: 'proj-link-1',
            drug_id: 'drug-rev-1',
            market: '欧盟',
            registration_type: 'CEP申报',
            name: '阿托伐他汀钙关联登记项目',
          }),
        ],
      }),
    )

    renderWithProviders(<ReviewPage />)

    expect(await screen.findByText('阿托伐他汀钙原料药')).toBeInTheDocument()
    expect(screen.getByText(/Y20260000888/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/drugs').length).toBeGreaterThanOrEqual(1)

    // 点击品种打开详情抽屉，触发 prediction 与按 drug_id 反查关联项目
    await user.click(screen.getByText('阿托伐他汀钙原料药'))

    await waitFor(
      () => {
        expect(recorder.byPath('/api/v1/registration/drugs/drug-rev-1/prediction').length).toBeGreaterThanOrEqual(1)
        const projCalls = recorder.byPath('/api/v1/registration/projects/')
        expect(projCalls.some((c) => c.searchParams.get('drug_id') === 'drug-rev-1')).toBe(true)
      },
      { timeout: 5000 },
    )
    expect(await screen.findByText(/欧盟 · CEP申报/)).toBeInTheDocument()
  })
})
