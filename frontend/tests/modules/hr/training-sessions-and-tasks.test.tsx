import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TrainingRecordsPage from '@/app/(dashboard)/hr/training/records/page'
import TrainingSelectTasksPage from '@/app/(dashboard)/hr/training/select-tasks/page'
import TrainingSelectPage from '@/app/hr/training/select/page'
import TrainingSpecialistsPage from '@/app/(dashboard)/hr/training/specialists/page'
import { server } from '../../mocks/server'
import {
  buildDepartment,
  buildTrainingSelectTask,
  buildTrainingSelectTaskListItem,
  buildTrainingSession,
  buildTrainingSessionSelectTask,
  buildTrainingSpecialist,
  buildTrainingTeam,
  createHrHandlers,
} from '../../mocks/handlers/hr'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('hr 培训列表、选人任务与培训专员数据接线（#128）', () => {
  it('TrainingRecordsPage (/hr/training/records)：Wave 1 服务端首屏 + Wave 2 查询与翻页 page=2 回归校验', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        trainingSessions: [
          buildTrainingSession({
            id: 'session-1',
            subject: 'GMP 年度复训',
            department: '质量保证部',
            status: 'selecting',
            select_tasks: [
              buildTrainingSessionSelectTask({
                department: '生产车间',
                status: 'submitted',
                employee_names: ['甲员工', '乙员工', '丙员工'],
              }),
            ],
          }),
        ],
        trainingSessionsTotal: 25,
      }),
    )

    // Wave 1：RSC 首屏取数
    const ui = await TrainingRecordsPage()
    const wave1Reqs = recorder.byPath('/api/v1/hr/training-sessions')
    expect(wave1Reqs).toHaveLength(1)
    expect(wave1Reqs[0].searchParams.get('page')).toBe('1')
    expect(wave1Reqs[0].searchParams.get('page_size')).toBe('20')

    renderWithProviders(ui)

    expect(screen.getByText('GMP 年度复训')).toBeInTheDocument()
    expect(screen.getByText('选择中')).toBeInTheDocument()
    expect(screen.getByText('生产车间(3人)')).toBeInTheDocument()

    // Wave 2：关键词筛选 + 点击「查询」
    server.use(
      ...createHrHandlers(recorder, {
        trainingSessions: [
          buildTrainingSession({
            id: 'session-2',
            subject: '防爆安全专项培训',
            department: '安环部',
            status: 'confirmed',
            select_tasks: [],
          }),
        ],
        trainingSessionsTotal: 25,
      }),
    )
    await user.type(screen.getByPlaceholderText('主题/培训师'), '安全')
    await user.click(screen.getByRole('button', { name: /查\s*询/ }))

    expect(await screen.findByText('防爆安全专项培训')).toBeInTheDocument()
    const queryReqs = recorder
      .byPath('/api/v1/hr/training-sessions')
      .filter((r) => r.searchParams.get('keyword') === '安全')
    expect(queryReqs).toHaveLength(1)
    expect(queryReqs[0].searchParams.get('page')).toBe('1')

    // 翻页回归：点击第 2 页必须携带最新 page=2（修复旧闭包仍发 page=1 的缺陷）
    server.use(
      ...createHrHandlers(recorder, {
        trainingSessions: [
          buildTrainingSession({
            id: 'session-p2',
            subject: '第二页无菌确认培训',
            department: '质量保证部',
            status: 'archived',
            select_tasks: [],
          }),
        ],
        trainingSessionsTotal: 25,
      }),
    )
    await user.click(screen.getByTitle('2'))
    expect(await screen.findByText('第二页无菌确认培训')).toBeInTheDocument()
    const page2Reqs = recorder
      .byPath('/api/v1/hr/training-sessions')
      .filter((r) => r.searchParams.get('page') === '2')
    expect(page2Reqs).toHaveLength(1)
  })

  it('TrainingSelectTasksPage (/hr/training/select-tasks)：Wave 1 服务端任务列表 + Wave 2 客户端刷新与 500 降级', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        trainingSelectTasks: [
          buildTrainingSelectTaskListItem({
            token: 'tok-101',
            subject: '清洁验证操作培训',
            department: '质量保证部',
            has_result: true,
            selected_count: 4,
          }),
        ],
      }),
    )

    const ui = await TrainingSelectTasksPage()
    expect(recorder.byPath('/api/v1/hr/training-select-tasks')).toHaveLength(1)

    const { unmount } = renderWithProviders(ui)
    expect(screen.getByText('清洁验证操作培训')).toBeInTheDocument()
    expect(screen.getByText('已选择 (4人)')).toBeInTheDocument()

    // Wave 2：点击刷新按钮拉取最新任务列表
    server.use(
      ...createHrHandlers(recorder, {
        trainingSelectTasks: [
          buildTrainingSelectTaskListItem({
            token: 'tok-202',
            subject: '无菌灌装复训',
            department: '生产二部',
            has_result: false,
            selected_count: 0,
          }),
        ],
      }),
    )
    await user.click(screen.getByRole('button', { name: /刷新/ }))
    expect(await screen.findByText('无菌灌装复训')).toBeInTheDocument()
    expect(screen.getByText('等待选择')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/training-select-tasks')).toHaveLength(2)

    unmount()

    // 500 容错：不崩页，回退空态
    server.use(mockHttpError('/api/v1/hr/training-select-tasks', 500))
    const fallbackUi = await TrainingSelectTasksPage()
    renderWithProviders(fallbackUi)
    expect((await screen.findAllByText('暂无培训选择任务')).length).toBeGreaterThanOrEqual(1)
  })

  it('TrainingSelectPage (/hr/training/select)：独立选人页缺 token / 有效 token 双波取数 / 过期 404 分支', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        trainingSelectTaskDetail: buildTrainingSelectTask({
          department: '质量保证部',
          training_date: '2026-12-22',
          subject: '清洁验证操作培训',
          trainer: '吴讲师',
        }),
        departments: [buildDepartment({ id: 'd-qa', name: '质量保证部', code: 'QA' })],
      }),
    )

    // 分支 1：缺 token 不发请求
    const missingUi = await TrainingSelectPage({ searchParams: Promise.resolve({}) })
    const { unmount: unmountMissing } = renderWithProviders(missingUi)
    expect(screen.getByText('缺少任务令牌，请从飞书消息中点击链接进入。')).toBeInTheDocument()
    expect(recorder.requests).toHaveLength(0)
    unmountMissing()

    // 分支 2：有效 token — Wave 1 RSC 取任务详情 + Wave 2 客户端取部门列表
    const validUi = await TrainingSelectPage({
      searchParams: Promise.resolve({ token: 'tok-abc' }),
    })
    expect(recorder.byPath('/api/v1/hr/training-select-tasks/tok-abc')).toHaveLength(1)

    const { unmount: unmountValid } = renderWithProviders(validUi)
    expect(screen.getByText('选择受训人员')).toBeInTheDocument()
    expect(screen.getByText(/清洁验证操作培训/)).toBeInTheDocument()
    expect(screen.getByText(/吴讲师/)).toBeInTheDocument()
    await waitFor(() => {
      const deptReqs = recorder.byPath('/api/v1/hr/departments')
      expect(deptReqs).toHaveLength(1)
      expect(deptReqs[0].searchParams.get('page_size')).toBe('100')
    })
    unmountValid()

    // 分支 3：过期 / 404 token
    server.use(mockHttpError('/api/v1/hr/training-select-tasks/{token}', 404))
    const expiredUi = await TrainingSelectPage({
      searchParams: Promise.resolve({ token: 'tok-expired' }),
    })
    renderWithProviders(expiredUi)
    expect(screen.getByText('任务已过期或不存在，请重新发送选择任务。')).toBeInTheDocument()
  })

  it('TrainingSelectPage (/hr/training/select)：401/403/500 鉴权与服务错误如实呈现且带语义标题（TC-11 回归）', async () => {
    // 401 未登录：如实提示「请先登录」，绝不伪装成任务已过期
    server.use(mockHttpError('/api/v1/hr/training-select-tasks/{token}', 401))
    const unauthUi = await TrainingSelectPage({
      searchParams: Promise.resolve({ token: 'tok-unauth' }),
    })
    const { unmount: unmount401 } = renderWithProviders(unauthUi)
    expect(screen.getByRole('heading', { level: 1, name: '选择受训人员' })).toBeInTheDocument()
    expect(screen.getByText('请先登录')).toBeInTheDocument()
    expect(screen.queryByText(/任务已过期或不存在/)).not.toBeInTheDocument()
    unmount401()

    // 403 无权：如实呈现权限拒绝边界
    server.use(mockHttpError('/api/v1/hr/training-select-tasks/{token}', 403))
    const forbiddenUi = await TrainingSelectPage({
      searchParams: Promise.resolve({ token: 'tok-forbidden' }),
    })
    const { unmount: unmount403 } = renderWithProviders(forbiddenUi)
    expect(screen.getByRole('heading', { level: 1, name: '选择受训人员' })).toBeInTheDocument()
    expect(screen.getByText('无权访问该培训任务')).toBeInTheDocument()
    expect(screen.queryByText(/任务已过期或不存在/)).not.toBeInTheDocument()
    unmount403()

    // 500 服务端异常：呈现通用错误边界，不伪装成任务已过期
    server.use(mockHttpError('/api/v1/hr/training-select-tasks/{token}', 500))
    const errUi = await TrainingSelectPage({
      searchParams: Promise.resolve({ token: 'tok-err' }),
    })
    renderWithProviders(errUi)
    expect(screen.getByRole('heading', { level: 1, name: '选择受训人员' })).toBeInTheDocument()
    expect(screen.queryByText(/任务已过期或不存在/)).not.toBeInTheDocument()
  })

  it('TrainingSpecialistsPage (/hr/training/specialists)：拉取专员/部门/班组且正确透传 factory=old 参数（TC-004 回归）', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        trainingSpecialists: [
          buildTrainingSpecialist({
            id: 'spec-1',
            department: '生产一部',
            employee_name: '陈专员',
            employee_number: 'E0088',
            feishu_open_id: 'ou_spec_0088',
          }),
        ],
        trainingTeams: [
          buildTrainingTeam({
            id: 'team-1',
            name: '提取车间A班',
            department: '生产一部',
            specialist_name: '陈专员',
            employee_names: ['王班长', '赵操作'],
          }),
        ],
        departments: [buildDepartment({ id: 'd-1', name: '生产一部', code: 'P1' })],
      }),
    )

    renderWithProviders(<TrainingSpecialistsPage />)

    expect(await screen.findByText('陈专员')).toBeInTheDocument()
    expect(screen.getByText('E0088')).toBeInTheDocument()
    expect(screen.getByText('ou_spec_0088')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/hr/training-specialists')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/hr/departments')).toHaveLength(1)

    // 回归校验：fetchTrainingTeams 必须透传 factory=old
    await waitFor(() => {
      const teamReqs = recorder.byPath('/api/v1/hr/training-teams')
      expect(teamReqs.length).toBeGreaterThanOrEqual(1)
      expect(teamReqs[0].searchParams.get('factory')).toBe('old')
    })

    // 切换到「自定义受训班组」页签，渲染班组数据
    await user.click(screen.getByRole('tab', { name: '自定义受训班组' }))
    expect(await screen.findByText('提取车间A班')).toBeInTheDocument()
    expect(screen.getByText('王班长、赵操作')).toBeInTheDocument()
  })
})
