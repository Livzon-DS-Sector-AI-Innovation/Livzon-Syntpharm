import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import RdProjectsPage from '@/app/(dashboard)/research/projects/page'
import RdProjectDetailPage from '@/app/(dashboard)/research/projects/[id]/page'
import RdProjectValidationPage from '@/app/(dashboard)/research/projects/[id]/validation/page'
import RdProjectFilingPage from '@/app/(dashboard)/research/projects/[id]/filing/page'
import ProcessOptimizationPageWrapper from '@/app/(dashboard)/research/process-optimization/page'
import { fetchOptimizations as fetchOptimizationsServer } from '@/lib/api/server/research/process-optimization'
import {
  fetchRdProject as fetchRdProjectServer,
  fetchRdProjects as fetchRdProjectsServer,
} from '@/lib/api/server/research/rd-project'
import {
  fetchFindings,
  fetchMilestones,
  fetchStages,
  fetchTracks,
} from '@/lib/api/client/research/rd-project'
import { server } from '../../mocks/server'
import {
  buildOptimization,
  buildRdMilestone,
  buildRdProcessValidation,
  buildRdProject,
  buildRdRegistrationFiling,
  buildRdResearchFinding,
  buildRdResearchTrack,
  buildRdStageDeliverable,
  buildRdStageRecord,
  createResearchHandlers,
} from '../../mocks/handlers/research'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('research/projects/page.tsx（研发项目列表）数据接线测试', () => {
  it('Function Entry + RSC Render Entry：服务端正确解包分页信封并渲染首屏列表，客户端关键词查询透传参数', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [
          buildRdProject({
            id: 'proj-list-1',
            name: '沙库巴曲缬沙坦原料药',
            api_name: 'Sacubitril/Valsartan',
            cas_number: '936623-90-4',
            current_stage: 'optimization',
            overall_progress: 55,
          }),
        ],
      }),
    )

    // Function Entry：校验 server API 正确解包 DataResponse 分页信封
    const serverRes = await fetchRdProjectsServer({ stage: 'optimization', page: 2, page_size: 10 })
    expect(serverRes.items).toHaveLength(1)
    expect(serverRes.items[0].name).toBe('沙库巴曲缬沙坦原料药')
    expect(serverRes.total).toBe(1)
    const serverCall = recorder.byPath('/api/v1/research/rd-projects')[0]
    expect(serverCall.searchParams.get('stage')).toBe('optimization')
    expect(serverCall.searchParams.get('page')).toBe('2')
    expect(serverCall.searchParams.get('page_size')).toBe('10')

    recorder.clear()

    // RSC Render Entry：服务端首屏直出数据（不再因未解包而渲染空表）
    const ui = await RdProjectsPage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    })
    renderWithProviders(ui)

    expect(screen.getByText('沙库巴曲缬沙坦原料药')).toBeInTheDocument()
    expect(screen.getByText('Sacubitril/Valsartan')).toBeInTheDocument()
    expect(screen.getByText('936623-90-4')).toBeInTheDocument()
    expect(screen.getByText('55%')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/rd-projects')).toHaveLength(1)

    // 客户端关键词回车重取
    const searchInput = screen.getByPlaceholderText('搜索名称/CAS号')
    await user.type(searchInput, '936623{Enter}')

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/research/rd-projects')
      expect(calls.some((c) => c.searchParams.get('keyword') === '936623')).toBe(true)
    })
  })

  it('服务端 500 错误时降级为空列表而不抛白屏', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder))
    server.use(mockHttpError('/api/v1/research/rd-projects', 500, undefined, 'get', recorder))

    const ui = await RdProjectsPage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    })
    renderWithProviders(ui)

    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/research/rd-projects')).toHaveLength(1)
  })

  it('RSC Render Entry：URL 携带 status 筛选时首屏取数即带上筛选条件（概览页「进行中/已完成」卡片直达）', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [
          buildRdProject({
            id: 'proj-filter-1',
            name: '司美格鲁肽原料药',
            status: 'active',
          }),
        ],
      }),
    )

    const ui = await RdProjectsPage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({ status: 'active' }),
    })
    renderWithProviders(ui)

    const calls = recorder.byPath('/api/v1/research/rd-projects')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('status')).toBe('active')
  })

  it('新建项目弹窗：状态可选择并随表单提交（概览页「进行中/已完成」统计依赖该字段写入）', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [buildRdProject({ id: 'proj-create-1', name: '新建测试项目' })],
      }),
    )

    const ui = await RdProjectsPage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    })
    renderWithProviders(ui)

    // 权限门在权限加载完成前不渲染，需等待
    await user.click(await screen.findByRole('button', { name: /新建项目/ }))

    // 必填项
    await user.type(await screen.findByLabelText('品种名称'), '新建测试项目')
    await user.type(screen.getByLabelText('API全称'), 'Test API')

    // 状态选择：默认「立项」，改为「进行中」
    const statusSelect = await screen.findByLabelText('项目状态')
    await user.click(statusSelect)
    await user.click(await screen.findByTitle('进行中'))

    await user.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => {
      const posts = recorder.byPath('/api/v1/research/rd-projects').filter((c) => c.method === 'POST')
      expect(posts).toHaveLength(1)
      expect(posts[0].body?.status).toBe('active')
    })
  })

  it('新建项目弹窗：当前阶段可选择并随表单提交', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [buildRdProject({ id: 'proj-create-2', name: '阶段测试项目' })],
      }),
    )

    const ui = await RdProjectsPage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    })
    renderWithProviders(ui)

    await user.click(await screen.findByRole('button', { name: /新建项目/ }))
    await user.type(await screen.findByLabelText('品种名称'), '阶段测试项目')
    await user.type(screen.getByLabelText('API全称'), 'Stage API')

    // 当前阶段：默认「立项管理」，改为「注册申报」
    const stageSelect = await screen.findByLabelText('当前阶段')
    await user.click(stageSelect)
    await user.click(await screen.findByTitle('注册申报'))

    await user.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => {
      const posts = recorder.byPath('/api/v1/research/rd-projects').filter((c) => c.method === 'POST')
      expect(posts).toHaveLength(1)
      expect(posts[0].body?.current_stage).toBe('filing')
    })
  })

  it('编辑项目弹窗：状态回填既有值并随更新请求提交', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjects: [
          buildRdProject({
            id: 'proj-edit-1',
            name: '待编辑项目',
            status: 'completed',
          }),
        ],
      }),
    )

    const ui = await RdProjectsPage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    })
    renderWithProviders(ui)

    // 「编辑」是无 href 的 <a>，没有 link role，按文本定位
    await user.click(await screen.findByText('编辑'))

    // 状态回填为既有值「已完成」（AntD Select 的选中项渲染在 .ant-select-selection-item）
    const statusSelect = await screen.findByLabelText('项目状态')
    expect(statusSelect.closest('.ant-select')).toHaveTextContent('已完成')

    await user.click(statusSelect)
    await user.click(await screen.findByTitle('进行中'))

    await user.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => {
      const puts = recorder
        .byPath('/api/v1/research/rd-projects/proj-edit-1')
        .filter((c) => c.method === 'PUT')
      expect(puts).toHaveLength(1)
      expect(puts[0].body?.status).toBe('active')
    })
  })
})

describe('research/projects/[id]/page.tsx（研发项目详情）数据接线测试', () => {
  it('Function Entry + RSC Render Entry：正确解包项目详情及裸数组里程碑/阶段记录，并切换阶段交付物页签', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        rdProjectDetail: buildRdProject({
          id: 'proj-det-1',
          name: '司美格鲁肽原料药',
          api_name: 'Semaglutide',
          cas_number: '910463-68-2',
          current_stage: 'initiation',
        }),
        milestones: [
          buildRdMilestone({
            id: 'ms-det-1',
            project_id: 'proj-det-1',
            title: '工艺可行性里程碑',
            decision: 'go',
          }),
        ],
        stages: [
          buildRdStageRecord({
            id: 'st-det-1',
            project_id: 'proj-det-1',
            stage: 'initiation',
            version: 1,
            gate_review_status: 'approved',
          }),
        ],
        projectTracks: [buildRdResearchTrack({ id: 'trk-det-1', name: '多肽杂质谱研究' })],
        findings: [buildRdResearchFinding({ id: 'fnd-det-1', conclusion: 'RP-HPLC 分离度大于 2.0' })],
        deliverables: [
          buildRdStageDeliverable({
            id: 'del-det-1',
            project_id: 'proj-det-1',
            stage: 'initiation',
            deliverable_type: 'literature_review',
            title: '技术调研报告',
            version: 'v1.5',
            file_name: '司美格鲁肽调研.pdf',
          }),
        ],
      }),
    )

    // Function Entry：校验 server 详情解包与 4 个裸数组子接口解包
    const project = await fetchRdProjectServer('proj-det-1')
    expect(project.id).toBe('proj-det-1')
    expect(project.name).toBe('司美格鲁肽原料药')

    const [ms, st, trks, fnds] = await Promise.all([
      fetchMilestones('proj-det-1'),
      fetchStages('proj-det-1'),
      fetchTracks('proj-det-1'),
      fetchFindings('trk-det-1'),
    ])
    expect(ms[0].title).toBe('工艺可行性里程碑')
    expect(st[0].gate_review_status).toBe('approved')
    expect(trks[0].name).toBe('多肽杂质谱研究')
    expect(fnds[0].conclusion).toBe('RP-HPLC 分离度大于 2.0')

    recorder.clear()

    // RSC Render Entry：服务端直出项目详情 + 客户端拉取里程碑/阶段记录
    const ui = await RdProjectDetailPage({ params: Promise.resolve({ id: 'proj-det-1' }) })
    renderWithProviders(ui)

    expect(screen.getByRole('heading', { name: '司美格鲁肽原料药' })).toBeInTheDocument()
    expect(await screen.findByText('里程碑 (1)')).toBeInTheDocument()
    expect(await screen.findByText('阶段记录 (1)')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/research/rd-projects/proj-det-1')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/research/projects/proj-det-1/milestones')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/research/projects/proj-det-1/stages')).toHaveLength(1)

    await user.click(screen.getByRole('tab', { name: '里程碑 (1)' }))
    expect(await screen.findByText('工艺可行性里程碑')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: '阶段交付物' }))
    expect(await screen.findByText('司美格鲁肽调研.pdf')).toBeInTheDocument()
    const delivCalls = recorder.byPath('/api/v1/research/rd-stage-deliverables')
    expect(delivCalls).toHaveLength(1)
    expect(delivCalls[0].searchParams.get('project_id')).toBe('proj-det-1')
  })

  it('项目不存在（404）时渲染「项目不存在」降级提示', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder))
    server.use(
      mockHttpError('/api/v1/research/rd-projects/{project_id}', 404, undefined, 'get', recorder),
    )

    const ui = await RdProjectDetailPage({ params: Promise.resolve({ id: 'missing-id' }) })
    renderWithProviders(ui)

    expect(screen.getByText('项目不存在')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/rd-projects/missing-id')).toHaveLength(1)
  })
})

describe('research/projects/[id]/validation 与 filing 子页面数据接线测试', () => {
  it('projects/[id]/validation/page.tsx：透传 route id 作为 project_id 拉取工艺验证记录', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        validations: [
          buildRdProcessValidation({
            id: 'val-sub-1',
            project_id: 'proj-sub-1',
            validation_conclusion: '连续三批验证均达到预定可接受标准',
            status: 'in_progress',
          }),
        ],
      }),
    )

    const ui = await RdProjectValidationPage({ params: Promise.resolve({ id: 'proj-sub-1' }) })
    renderWithProviders(ui)

    expect(await screen.findByText('连续三批验证均达到预定可接受标准')).toBeInTheDocument()
    expect(screen.getByText('进行中')).toBeInTheDocument()
    const calls = recorder.byPath('/api/v1/research/process-validations')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('project_id')).toBe('proj-sub-1')
  })

  it('projects/[id]/filing/page.tsx：透传 route id 作为 project_id 拉取申报资料记录', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        filings: [
          buildRdRegistrationFiling({
            id: 'fil-sub-1',
            project_id: 'proj-sub-2',
            status: 'approved',
            notes: '已获 CDE 批准转 A',
          }),
        ],
      }),
    )

    const ui = await RdProjectFilingPage({ params: Promise.resolve({ id: 'proj-sub-2' }) })
    renderWithProviders(ui)

    expect(await screen.findByText('已获 CDE 批准转 A')).toBeInTheDocument()
    expect(screen.getByText('已批准')).toBeInTheDocument()
    const calls = recorder.byPath('/api/v1/research/registration-filings')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('project_id')).toBe('proj-sub-2')
  })
})

describe('research/process-optimization/page.tsx（工艺优化）数据接线测试', () => {
  it('Function Entry + RSC Render Entry：服务端与客户端两波取数均正确解包并渲染优化任务列表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        optimizations: [
          buildOptimization({
            id: 'opt-88',
            name: '加氢还原温度 DOE 优化',
            status: 'in_progress',
            current_module: 'doe',
          }),
        ],
      }),
    )

    // Function Entry：校验 server fetchOptimizations 正确解包 DataResponse 分页信封
    const serverRes = await fetchOptimizationsServer({
      project_id: 'proj-1',
      status: 'in_progress',
      page: 1,
      page_size: 10,
    })
    expect(serverRes.items).toHaveLength(1)
    expect(serverRes.items[0].name).toBe('加氢还原温度 DOE 优化')
    expect(serverRes.total).toBe(1)
    const serverCall = recorder.byPath('/api/v1/research/optimizations')[0]
    expect(serverCall.searchParams.get('project_id')).toBe('proj-1')
    expect(serverCall.searchParams.get('status')).toBe('in_progress')

    recorder.clear()

    // RSC + Client Render Entry
    const ui = await ProcessOptimizationPageWrapper()
    renderWithProviders(ui)

    expect(await screen.findByText('加氢还原温度 DOE 优化')).toBeInTheDocument()
    expect(screen.getByText('DOE实验设计')).toBeInTheDocument()
    expect(screen.getByText('进行中')).toBeInTheDocument()

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/research/optimizations')
      // 服务端 1 次 + 客户端 React Query 1 次
      expect(calls.length).toBeGreaterThanOrEqual(2)
      expect(calls[0].searchParams.get('page_size')).toBe('10')
    })
  })
})
