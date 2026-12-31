import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ResearchPage from '@/app/(dashboard)/research/page'
import DeliverableTemplatesPage from '@/app/(dashboard)/research/deliverable-templates/page'
import ICHAnalysisPageWrapper from '@/app/(dashboard)/research/ich-analysis/page'
import ModuleSettingsPage from '@/components/module-settings/ModuleSettingsPage'
import { server } from '../../mocks/server'
import {
  buildDeliverableTemplate,
  buildIchRecord,
  buildProjectProgressItem,
  buildStatsOverview,
  createResearchHandlers,
} from '../../mocks/handlers/research'
import { buildGrant, buildRole, createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('research/page.tsx（研发统计总览）数据接线测试', () => {
  it('Render Entry：并发请求 stats/overview 与 stats/project-progress 并渲染概览指标、分布表与项目进度', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        statsOverview: buildStatsOverview({
          projects: { total: 11, by_stage: { route_dev: 6, filing: 5 }, by_status: { active: 3, completed: 2 } },
          tracks: { total: 17, by_type: { impurity: 10, stability: 7 } },
          deliverables: { total: 29, by_status: { completed: 20 } },
        }),
        projectProgress: [
          buildProjectProgressItem({
            id: 'proj-stat-1',
            name: '美罗培南原料药',
            current_stage: 'pilot',
            status: 'active',
            progress: 72,
            target_filing_date: '2027-09-30',
          }),
        ],
      }),
    )

    renderWithProviders(<ResearchPage />)

    expect(await screen.findByText('美罗培南原料药')).toBeInTheDocument()
    // 概览卡片：研发项目=项目总数（全部在研与历史项目）、进行中=状态进行中、已完成=状态已完成
    // 「进行中」同时出现在卡片标题与项目进度表的状态标签（mock 的 status=active），
    // 因此按卡片容器定位标题，避免 getByText 命中多个元素。
    const cardTitles = (label: string) =>
      screen.getAllByText(label).filter((el) => el.closest('.ant-statistic') !== null)
    expect(cardTitles('研发项目')).toHaveLength(1)
    expect(cardTitles('进行中')).toHaveLength(1)
    expect(cardTitles('已完成')).toHaveLength(1)
    expect(screen.getByText('11')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('2027-09-30')).toBeInTheDocument()
    // 进度表状态列展示真实 status（mock 为 active → 进行中）；
    // 阶段信息由「当前阶段」列独立承载（pilot → 中试研究）
    expect(screen.getByText('中试研究')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/research/stats/overview')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/research/stats/project-progress')).toHaveLength(1)
  })

  it('500 错误态不崩溃且不渲染残留统计内容', async () => {
    const recorder = createRequestRecorder()
    server.use(
      mockHttpError('/api/v1/research/stats/overview', 500, undefined, 'get', recorder),
      mockHttpError('/api/v1/research/stats/project-progress', 500, undefined, 'get', recorder),
    )

    renderWithProviders(<ResearchPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/research/stats/overview')).toHaveLength(1)
    })
    expect(screen.queryByText('美罗培南原料药')).not.toBeInTheDocument()
  })
})

describe('research/deliverable-templates/page.tsx（交付物模板管理）数据接线测试', () => {
  it('Render Entry：加载模板列表并渲染模板名称、阶段与启用状态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        deliverableTemplates: [
          buildDeliverableTemplate({
            id: 'tpl-1',
            name: '工艺路线确认报告模板',
            stage: 'route_dev',
            deliverable_type: 'route_confirmation',
            is_active: true,
          }),
        ],
      }),
    )

    renderWithProviders(<DeliverableTemplatesPage />)

    expect(await screen.findByText('工艺路线确认报告模板')).toBeInTheDocument()
    expect(screen.getByText('打通路线')).toBeInTheDocument()
    expect(screen.getByText('启用')).toBeInTheDocument()
    expect(await screen.findByText(/反应安全评估报告模板\.docx/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/deliverable-templates')).toHaveLength(1)
    expect(
      recorder.byPath('/api/v1/research/deliverable-templates/safety-assessment/template'),
    ).toHaveLength(1)
  })

  it('空态与 500 错误态安全渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder, { deliverableTemplates: [] }))

    renderWithProviders(<DeliverableTemplatesPage />)
    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)

    const errRecorder = createRequestRecorder()
    server.use(...createResearchHandlers(errRecorder))
    server.use(
      mockHttpError('/api/v1/research/deliverable-templates', 500, undefined, 'get', errRecorder),
    )
    renderWithProviders(<DeliverableTemplatesPage />)
    await waitFor(() => {
      expect(errRecorder.byPath('/api/v1/research/deliverable-templates')).toHaveLength(1)
    })
    expect(screen.queryByText('小试工艺优化报告标准模板')).not.toBeInTheDocument()
  })
})

describe('research/ich-analysis/page.tsx（ICH Q3C/Q3D 杂质识别）数据接线测试', () => {
  it('Render Entry：加载分析历史并在点击「查看」后按 record_id 拉取 Q3D/Q3C 详情', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        ichRecords: [
          buildIchRecord({
            id: 'ich-99',
            filename: '西格列汀合成工艺.docx',
          }),
        ],
      }),
    )

    renderWithProviders(<ICHAnalysisPageWrapper />)

    expect(await screen.findByText('西格列汀合成工艺.docx')).toBeInTheDocument()
    const listCalls = recorder.byPath('/api/v1/research/ich/records')
    expect(listCalls).toHaveLength(1)
    expect(listCalls[0].searchParams.get('page')).toBe('1')
    expect(listCalls[0].searchParams.get('page_size')).toBe('10')

    await user.click(screen.getByRole('button', { name: /查\s*看/ }))

    expect(await screen.findByText(/Q3D 元素杂质 \(1 个\)/)).toBeInTheDocument()
    expect(screen.getByText(/Q3C 溶剂残留 \(1 个\)/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/ich/records/ich-99')).toHaveLength(1)
  })

  it('历史为空时渲染空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder, { ichRecords: [] }))

    renderWithProviders(<ICHAnalysisPageWrapper />)
    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
  })
})

describe('research/settings/page.tsx（研发模块配置）数据接线测试', () => {
  it('服务端准入 + Render Entry：按 module_code=research 加载岗位角色与授权', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: ['research:admin:read'],
        isSuperuser: false,
        roles: [
          buildRole({
            id: 'role-rd-lead',
            code: 'research:lead',
            name: '研发项目负责人',
            module_code: 'research',
          }),
        ],
        grants: [
          buildGrant({
            id: 'grant-rd-1',
            role_id: 'role-rd-lead',
            role_code: 'research:lead',
            role_name: '研发项目负责人',
            user_name: '孙研发',
          }),
        ],
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'research' })
    renderWithProviders(ui)

    expect(await screen.findByText('孙研发', {}, { timeout: 5000 })).toBeInTheDocument()
    await waitFor(
      () => {
        expect(screen.getAllByText('研发项目负责人').length).toBeGreaterThanOrEqual(2)
      },
      { timeout: 5000 },
    )

    const roleCalls = recorder.byPath('/api/v1/permission/roles')
    expect(roleCalls.length).toBeGreaterThanOrEqual(1)
    expect(roleCalls[0].searchParams.get('module_code')).toBe('research')

    const grantCalls = recorder.byPath('/api/v1/permission/grants')
    expect(grantCalls.length).toBeGreaterThanOrEqual(1)
    expect(grantCalls[0].searchParams.get('module_code')).toBe('research')
  })

  it('无权限分支请求模块联系人并展示无权提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: [],
        isSuperuser: false,
        moduleContacts: {
          module_code: 'research',
          module_name: '研发管理',
          delegates: [{ user_id: 'u-rd-del', name: '钱总监' }],
          owners: [],
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'research' })
    renderWithProviders(ui)

    expect(screen.getByText(/需要模块管理权限/)).toBeInTheDocument()
    expect(screen.getByText(/钱总监/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/permission/module-contacts/research')).toHaveLength(1)
  })
})
