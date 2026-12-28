import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AIWorkflowConfigPage from '@/app/(dashboard)/safety/ai-workflow-config/page'
import ScheduledTasksPage from '@/app/(dashboard)/safety/scheduled-tasks/page'
import NewScheduledTaskPage from '@/app/(dashboard)/safety/scheduled-tasks/new/page'
import EditScheduledTaskPage from '@/app/(dashboard)/safety/scheduled-tasks/[id]/page'
import { ModuleSettingsPage } from '@/components/module-settings'
import { server } from '../../mocks/server'
import {
  buildAIWorkflowConfig,
  buildScheduledTask,
  buildScheduledTaskLog,
  createSafetyHandlers,
} from '../../mocks/handlers/safety'
import {
  buildModuleSetting,
  buildRole,
  createSharedAuthHandlers,
} from '../../mocks/handlers/shared'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('safety AI 工作流配置、定时任务与模块设置数据接线（#127）', () => {
  it('AIWorkflowConfigPage (/safety/ai-workflow-config)：RSC 拉取 page_size=500 工作流配置并渲染卡片，500 时回退内置工作流', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        aiWorkflowConfigs: [
          buildAIWorkflowConfig({
            id: 'wf-101',
            module_code: 'hazard',
            workflow_name: '隐患AI智能分级与整改建议引擎',
          }),
        ],
      }),
    )

    const ui = await AIWorkflowConfigPage()
    const { unmount } = renderWithProviders(ui)

    expect(screen.getByText('隐患AI智能分级与整改建议引擎')).toBeInTheDocument()
    const reqs = recorder.byPath('/api/v1/safety/ai-workflow-configs')
    expect(reqs).toHaveLength(1)
    expect(reqs[0].searchParams.get('page_size')).toBe('500')

    unmount()

    // 500 故障时页内容错降级，不崩页，保留内置工作流列表
    server.use(
      mockHttpError('/api/v1/safety/ai-workflow-configs', 500, {
        code: 500,
        message: '工作流服务异常',
      }),
    )
    const fallbackUi = await AIWorkflowConfigPage()
    renderWithProviders(fallbackUi)
    expect(screen.getByText('AI 工作流配置')).toBeInTheDocument()
  })

  it('ScheduledTasksPage (/safety/scheduled-tasks)：RSC 拉取首屏任务列表，支持点击查看执行日志抽屉', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        scheduledTasks: [
          buildScheduledTask({
            id: 'task-101',
            name: '早班隐患风险汇总推送',
            feishu_chat_name: '安环管理大群',
            cron_expression: '0 8 * * *',
          }),
        ],
        scheduledTasksTotal: 1,
        scheduledTaskLogs: [
          buildScheduledTaskLog({
            id: 'log-101',
            task_id: 'task-101',
            status: 'success',
            duration_ms: 1420,
          }),
        ],
      }),
    )

    const ui = await ScheduledTasksPage()
    renderWithProviders(ui)

    expect(screen.getByText('早班隐患风险汇总推送')).toBeInTheDocument()
    expect(screen.getByText('安环管理大群')).toBeInTheDocument()
    expect(screen.getByText(/共 1 个定时任务/)).toBeInTheDocument()

    const listReqs = recorder.byPath('/api/v1/safety/scheduled-tasks')
    expect(listReqs).toHaveLength(1)
    expect(listReqs[0].searchParams.get('page')).toBe('1')
    expect(listReqs[0].searchParams.get('page_size')).toBe('20')

    // 点击「查看日志」打开 ScheduledTaskLogDrawer 拉取 /logs
    await user.click(screen.getByTitle('查看日志'))
    expect(await screen.findByText('1420ms')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/scheduled-tasks/task-101/logs')).toHaveLength(1)
  })

  it('NewScheduledTaskPage (/safety/scheduled-tasks/new)：挂载自动请求数据源选项与飞书群聊并渲染复选框', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        dataSourceOptions: [
          {
            key: 'open_hazards',
            label: '未闭环隐患汇总',
            description: '统计未关闭隐患',
            default_enabled: true,
          },
          {
            key: 'today_special_ops',
            label: '当日特殊作业清单',
            description: '汇总当日动火受限等作业',
            default_enabled: false,
          },
        ],
        feishuChats: [{ chat_id: 'oc_ehs_01', name: 'EHS安全值班群' }],
      }),
    )

    renderWithProviders(<NewScheduledTaskPage />)

    expect(screen.getByRole('heading', { name: '新建定时任务' })).toBeInTheDocument()
    expect(await screen.findByText('未闭环隐患汇总')).toBeInTheDocument()
    expect(screen.getByText('当日特殊作业清单')).toBeInTheDocument()

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/safety/scheduled-tasks/data-source-options')).toHaveLength(1)
      expect(recorder.byPath('/api/v1/safety/scheduled-tasks/feishu-chats')).toHaveLength(1)
    })
  })

  it('EditScheduledTaskPage (/safety/scheduled-tasks/[id])：RSC 加载任务详情并回显表单，无数据时触发 notFound', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        scheduledTaskDetail: buildScheduledTask({
          id: 'task-202',
          name: '周度安全例会提醒',
          cron_expression: '0 9 * * 1',
        }),
      }),
    )

    const ui = await EditScheduledTaskPage({ params: Promise.resolve({ id: 'task-202' }) })
    renderWithProviders(ui)

    expect(screen.getByText('编辑定时任务 — 周度安全例会提醒')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/scheduled-tasks/task-202')).toHaveLength(1)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/safety/scheduled-tasks/data-source-options').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/safety/scheduled-tasks/feishu-chats').length).toBeGreaterThanOrEqual(1)
    })

    // 任务不存在（data: null）时调用 notFound()
    server.use(...createSafetyHandlers(recorder, { scheduledTaskDetail: null }))
    await expect(
      EditScheduledTaskPage({ params: Promise.resolve({ id: 'task-missing' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('SafetySettingsPage (/safety/settings)：渲染安全管理模块权限与运行配置', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: ['safety:admin:read', 'platform:module-setting:manage'],
        isSuperuser: true,
        roles: [
          buildRole({
            id: 'role-safety-1',
            code: 'safety:manager',
            name: '安全管理主管',
            module_code: 'safety',
          }),
        ],
        moduleSettings: [
          buildModuleSetting({
            id: 'ms-safety-1',
            module: 'safety',
            key: 'SAFETY_HAZARD_OVERDUE_DAYS',
            label: '隐患超期预警天数',
            value: '7',
          }),
        ],
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'safety' })
    renderWithProviders(ui)

    expect(await screen.findByText('安全管理主管')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: '运行配置' }))
    expect(await screen.findByText('隐患超期预警天数')).toBeInTheDocument()

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/module-settings')
          .some((r) => r.searchParams.get('module') === 'safety'),
      ).toBe(true)
    })
  })

  it('SafetySettingsPage (/safety/settings)：无权限时拉取模块联系人并展示降级提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: [],
        isSuperuser: false,
        moduleContacts: {
          module_code: 'safety',
          module_name: '安全管理',
          delegates: [{ user_id: 'u-safety-owner', name: '安环负责人' }],
          owners: [],
        },
      }),
    )

    const deniedUi = await ModuleSettingsPage({ moduleCode: 'safety' })
    renderWithProviders(deniedUi)
    expect(screen.getByText(/需要模块管理权限/)).toBeInTheDocument()
    expect(screen.getByText(/安环负责人/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/permission/module-contacts/safety')).toHaveLength(1)
  })
})
