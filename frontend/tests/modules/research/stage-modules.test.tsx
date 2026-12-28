import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import InitiationsPage from '@/app/(dashboard)/research/initiations/page'
import ProcessValidationPageWrapper from '@/app/(dashboard)/research/process-validation/page'
import RegistrationFilingPageWrapper from '@/app/(dashboard)/research/registration-filing/page'
import RouteDevelopmentPageWrapper from '@/app/(dashboard)/research/route-development/page'
import ReportsPage from '@/app/(dashboard)/research/reports/page'
import ResearchTracksPage from '@/app/(dashboard)/research/research-tracks/page'
import { ReportPage } from '@/components/research/ReportPage'
import { server } from '../../mocks/server'
import {
  buildRdInitiation,
  buildRdProcessValidation,
  buildRdProject,
  buildRdRegistrationFiling,
  buildRdReport,
  buildResearchRoute,
  buildResearchTrackListItem,
  createResearchHandlers,
} from '../../mocks/handlers/research'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('research/initiations/page.tsx（立项管理）数据接线测试', () => {
  it('Render Entry：按 stage=initiation 拉取项目，进入项目后按 project_id 加载立项记录', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [
          buildRdProject({
            id: 'proj-init-1',
            name: '拉考沙胺原料药',
            api_name: 'Lacosamide',
            current_stage: 'initiation',
          }),
        ],
        initiations: [
          buildRdInitiation({
            id: 'init-10',
            project_id: 'proj-init-1',
            project_background: '抗癫痫核心仿制品种立项背景',
            review_status: 'approved',
            approval_status: 'approved',
            review_score: 9,
          }),
        ],
      }),
    )

    renderWithProviders(<InitiationsPage />)

    expect(await screen.findByText('拉考沙胺原料药')).toBeInTheDocument()
    const projCalls = recorder.byPath('/api/v1/research/rd-projects')
    expect(projCalls).toHaveLength(1)
    expect(projCalls[0].searchParams.get('stage')).toBe('initiation')
    expect(projCalls[0].searchParams.get('page_size')).toBe('100')

    await user.click(screen.getByRole('button', { name: /进\s*入/ }))

    expect(await screen.findByText('抗癫痫核心仿制品种立项背景')).toBeInTheDocument()
    expect(screen.getByText('9/10')).toBeInTheDocument()
    const initCalls = recorder.byPath('/api/v1/research/initiations')
    expect(initCalls).toHaveLength(1)
    expect(initCalls[0].searchParams.get('project_id')).toBe('proj-init-1')
  })
})

describe('research/process-validation/page.tsx（工艺验证）数据接线测试', () => {
  it('Render Entry：按 stage=validation 拉取项目，进入后按 project_id 加载验证记录', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [
          buildRdProject({
            id: 'proj-val-1',
            name: '达格列净原料药',
            current_stage: 'validation',
          }),
        ],
        validations: [
          buildRdProcessValidation({
            id: 'val-10',
            project_id: 'proj-val-1',
            validation_conclusion: '三批商业规模验证均通过放行标准',
            status: 'completed',
          }),
        ],
      }),
    )

    renderWithProviders(<ProcessValidationPageWrapper />)

    expect(await screen.findByText('达格列净原料药')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/rd-projects')[0].searchParams.get('stage')).toBe(
      'validation',
    )

    await user.click(screen.getByRole('button', { name: /进\s*入/ }))

    expect(await screen.findByText('三批商业规模验证均通过放行标准')).toBeInTheDocument()
    const valCalls = recorder.byPath('/api/v1/research/process-validations')
    expect(valCalls).toHaveLength(1)
    expect(valCalls[0].searchParams.get('project_id')).toBe('proj-val-1')
  })
})

describe('research/registration-filing/page.tsx（申报资料）数据接线测试', () => {
  it('Render Entry：按 stage=filing 拉取项目，进入后按 project_id 加载申报记录', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [
          buildRdProject({
            id: 'proj-fil-1',
            name: '恩格列净原料药',
            current_stage: 'filing',
          }),
        ],
        filings: [
          buildRdRegistrationFiling({
            id: 'fil-10',
            project_id: 'proj-fil-1',
            status: 'submitted',
            notes: '已提交 CDE 登记号 Y20260008',
          }),
        ],
      }),
    )

    renderWithProviders(<RegistrationFilingPageWrapper />)

    expect(await screen.findByText('恩格列净原料药')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/rd-projects')[0].searchParams.get('stage')).toBe(
      'filing',
    )

    await user.click(screen.getByRole('button', { name: /进\s*入/ }))

    expect(await screen.findByText('已提交 CDE 登记号 Y20260008')).toBeInTheDocument()
    expect(screen.getByText('已提交')).toBeInTheDocument()
    const filingCalls = recorder.byPath('/api/v1/research/registration-filings')
    expect(filingCalls).toHaveLength(1)
    expect(filingCalls[0].searchParams.get('project_id')).toBe('proj-fil-1')
  })
})

describe('research/route-development/page.tsx（打通路线）数据接线测试', () => {
  it('Render Entry：按 stage=route_dev 拉取项目，进入后拉取 /research/routes 并渲染路线列表', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [
          buildRdProject({
            id: 'proj-rt-1',
            name: '艾普拉唑原料药',
            current_stage: 'route_dev',
          }),
        ],
        routes: [
          buildResearchRoute({
            id: 'rt-10',
            route_no: 'RT-2026-088',
            name: '不对称氧化合成路线',
            status: 'in_progress',
          }),
        ],
      }),
    )

    renderWithProviders(<RouteDevelopmentPageWrapper />)

    expect(await screen.findByText('艾普拉唑原料药')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/rd-projects')[0].searchParams.get('stage')).toBe(
      'route_dev',
    )

    await user.click(screen.getByRole('button', { name: /进\s*入/ }))

    expect(await screen.findByText('RT-2026-088')).toBeInTheDocument()
    expect(screen.getByText('不对称氧化合成路线')).toBeInTheDocument()
    const routeCalls = recorder.byPath('/api/v1/research/routes')
    expect(routeCalls).toHaveLength(1)
    expect(routeCalls[0].searchParams.get('page')).toBe('1')
    expect(routeCalls[0].searchParams.get('page_size')).toBe('10')
  })
})

describe('research/reports/page.tsx（研发报告）数据接线测试', () => {
  it('Render Entry：页面挂载请求 /rd-projects，子组件 ReportPage 按 project_id 拉取报告列表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [buildRdProject({ id: 'proj-rpt-1', name: '氯吡格雷原料药' })],
        reports: [
          buildRdReport({
            id: 'rpt-20',
            project_id: 'proj-rpt-1',
            title: '氯吡格雷年度研发总结报告',
            report_type: 'annual',
            version: 'v3.0',
            status: 'approved',
          }),
        ],
      }),
    )

    renderWithProviders(<ReportsPage />)
    expect(await screen.findByText('请先选择一个项目')).toBeInTheDocument()
    await waitFor(() => {
      const projCalls = recorder.byPath('/api/v1/research/rd-projects')
      expect(projCalls).toHaveLength(1)
      expect(projCalls[0].searchParams.get('page_size')).toBe('100')
    })

    renderWithProviders(<ReportPage projectId="proj-rpt-1" />)
    expect(await screen.findByText('氯吡格雷年度研发总结报告')).toBeInTheDocument()
    expect(screen.getByText('年度报告')).toBeInTheDocument()
    expect(screen.getByText('v3.0')).toBeInTheDocument()
    expect(screen.getByText('已批准')).toBeInTheDocument()

    const reportCalls = recorder.byPath('/api/v1/research/reports')
    expect(reportCalls).toHaveLength(1)
    expect(reportCalls[0].searchParams.get('project_id')).toBe('proj-rpt-1')
  })
})

describe('research/research-tracks/page.tsx（研究项管理）数据接线测试', () => {
  it('Render Entry：加载全量研究项并在切换类型页签时透传 track_type 参数', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        allTracks: [
          buildResearchTrackListItem({
            id: 'trk-10',
            name: '多晶型稳定性考察',
            project_name: '利伐沙班原料药',
            type: 'crystal_form',
            status: 'active',
            priority: 'high',
          }),
        ],
      }),
    )

    renderWithProviders(<ResearchTracksPage />)

    expect(await screen.findByText('多晶型稳定性考察')).toBeInTheDocument()
    expect(screen.getByText('利伐沙班原料药')).toBeInTheDocument()
    expect(screen.getByText('共 1 条研究项')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/tracks')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/research/rd-projects')).toHaveLength(1)

    await user.click(screen.getByRole('tab', { name: /杂质研究/ }))

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/research/tracks')
      expect(calls.some((c) => c.searchParams.get('track_type') === 'impurity')).toBe(true)
    })
  })

  it('空态与 500 错误态安全降级', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder, { allTracks: [] }))

    renderWithProviders(<ResearchTracksPage />)
    expect(await screen.findByText('共 0 条研究项')).toBeInTheDocument()

    const errRecorder = createRequestRecorder()
    server.use(...createResearchHandlers(errRecorder))
    server.use(mockHttpError('/api/v1/research/tracks', 500, undefined, 'get', errRecorder))

    renderWithProviders(<ResearchTracksPage />)
    await waitFor(() => {
      expect(errRecorder.byPath('/api/v1/research/tracks')).toHaveLength(1)
    })
    expect(screen.queryByText('基因毒性杂质亚硝胺控制研究')).not.toBeInTheDocument()
  })
})
