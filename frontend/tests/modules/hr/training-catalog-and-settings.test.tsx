import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SopCatalogPage from '@/app/(dashboard)/hr/training/sop-catalog/page'
import TrainersPage from '@/app/(dashboard)/hr/training/trainers/page'
import EvaluationFormPage from '@/app/(dashboard)/hr/training/evaluation-form/page'
import OnboardingTrainingPage from '@/app/(dashboard)/hr/training/onboarding/page'
import { ModuleSettingsPage } from '@/components/module-settings'
import { server } from '../../mocks/server'
import {
  buildEmployee,
  buildHrSystemSettings,
  buildPendingEvaluationItem,
  buildSopCatalogItem,
  buildTrainerItem,
  createHrHandlers,
  mockHrLegacyHttpError,
} from '../../mocks/handlers/hr'
import {
  buildModuleSetting,
  buildRole,
  createSharedAuthHandlers,
} from '../../mocks/handlers/shared'
import { createRequestRecorder } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('hr 培训目录、内训师、效果评估、入职培训与模块配置数据接线（#128）', () => {
  it('SopCatalogPage (/hr/training/sop-catalog)：拉取部门/类别/目录列表、关键词筛选与空态', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        sopDepartments: ['质量保证部', '生产一部'],
        sopCategories: ['质量管理', '安全生产'],
        sopCatalog: [
          buildSopCatalogItem({
            id: 'sop-1',
            sop_number: 'SOP-QA-001',
            file_name: '洁净区环境监测标准操作规程',
            category: '质量管理',
            department: '质量保证部',
          }),
        ],
        sopCatalogTotal: 1,
      }),
    )

    renderWithProviders(<SopCatalogPage />)

    expect(await screen.findByText('洁净区环境监测标准操作规程')).toBeInTheDocument()
    expect(screen.getByText('SOP-QA-001')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/sop-catalog/departments')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/hr/sop-catalog/categories')).toHaveLength(1)
    const initReqs = recorder.byPath('/api/v1/hr/sop-catalog')
    expect(initReqs).toHaveLength(1)
    expect(initReqs[0].searchParams.get('page')).toBe('1')
    expect(initReqs[0].searchParams.get('page_size')).toBe('50')

    // 关键词筛选返回空态
    server.use(
      ...createHrHandlers(recorder, {
        sopCatalog: [],
        sopCatalogTotal: 0,
      }),
    )
    await user.type(screen.getByPlaceholderText('搜索文件名称'), '不存在的SOP')
    await waitFor(() => {
      const kwReqs = recorder
        .byPath('/api/v1/hr/sop-catalog')
        .filter((r) => r.searchParams.get('keyword') === '不存在的SOP')
      expect(kwReqs.length).toBeGreaterThanOrEqual(1)
    })
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
  })

  it('TrainersPage (/hr/training/trainers)：拉取部门与内训师列表、关键词筛选与空态', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        sopDepartments: ['质量保证部'],
        trainers: [
          buildTrainerItem({
            id: 'tr-1',
            name: '刘内训',
            department: '质量保证部',
            qualification_scope: 'GMP 法规、偏差与变更管理',
            is_level1: true,
          }),
        ],
        trainersTotal: 1,
      }),
    )

    renderWithProviders(<TrainersPage />)

    expect(await screen.findByText('刘内训')).toBeInTheDocument()
    expect(screen.getByText('GMP 法规、偏差与变更管理')).toBeInTheDocument()
    expect(screen.getAllByText('一级培训师').length).toBeGreaterThanOrEqual(2)
    expect(recorder.byPath('/api/v1/hr/sop-catalog/departments')).toHaveLength(1)
    const initReqs = recorder.byPath('/api/v1/hr/trainers')
    expect(initReqs).toHaveLength(1)
    expect(initReqs[0].searchParams.get('page')).toBe('1')
    expect(initReqs[0].searchParams.get('page_size')).toBe('50')

    // 关键词筛选触发空态
    server.use(
      ...createHrHandlers(recorder, {
        trainers: [],
        trainersTotal: 0,
      }),
    )
    await user.type(screen.getByPlaceholderText('搜索姓名'), '无此讲师')
    await waitFor(() => {
      const kwReqs = recorder
        .byPath('/api/v1/hr/trainers')
        .filter((r) => r.searchParams.get('keyword') === '无此讲师')
      expect(kwReqs.length).toBeGreaterThanOrEqual(1)
    })
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
  })

  it('EvaluationFormPage (/hr/training/evaluation-form)：拉取待评估列表并渲染提示，500 时展示降级告警与重试按钮', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        pendingEvaluations: [
          buildPendingEvaluationItem({
            id: 'pe-1',
            content: '无菌工艺验证实操培训',
            department: '质量保证部',
            expected_count: 16,
          }),
        ],
      }),
    )

    const { unmount } = renderWithProviders(<EvaluationFormPage />)
    expect(await screen.findByText('1 条培训待评估，选择后自动填表')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/training-evaluations/pending')).toHaveLength(1)

    unmount()

    // 500 故障展示降级告警，不把故障伪装成空列表
    server.use(mockHrLegacyHttpError('/api/v1/hr/training-evaluations/pending', 500, recorder))
    renderWithProviders(<EvaluationFormPage />)
    expect(await screen.findByText('无法自动带出培训计划，仍可手动填写表单。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /重\s*试/ })).toBeInTheDocument()
  })

  it('OnboardingTrainingPage (/hr/training/onboarding)：挂载预取 SOP 选项与目录，选人后渲染 SOP 清单', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        employees: [
          buildEmployee({
            id: 'emp-new-1',
            employee_number: 'E901',
            name: '徐新员',
            department: '质量保证部',
            position: 'QC分析员',
          }),
        ],
        sopCatalog: [
          buildSopCatalogItem({
            id: 'sop-onb-1',
            sop_number: 'SOP-QC-108',
            file_name: '高效液相色谱仪操作规程',
          }),
        ],
      }),
    )

    renderWithProviders(<OnboardingTrainingPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/hr/sop-catalog/departments')).toHaveLength(1)
      expect(recorder.byPath('/api/v1/hr/sop-catalog/categories')).toHaveLength(1)
      expect(recorder.byPath('/api/v1/hr/trainers')).toHaveLength(1)
      expect(recorder.byPath('/api/v1/hr/sop-catalog')).toHaveLength(1)
    })

    // 展开远程员工选择器触发 /api/v1/hr/employees，并选中员工后展示已加载的 SOP 条目
    await user.click(screen.getByRole('combobox'))
    expect(await screen.findByText('徐新员')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/employees')).toHaveLength(1)

    await user.click(screen.getByText('徐新员'))
    expect(await screen.findByText('SOP-QC-108')).toBeInTheDocument()
    expect(screen.getByText('高效液相色谱仪操作规程')).toBeInTheDocument()
  })

  it('HrSettingsPage (/hr/settings)：有权限时渲染权限管理、飞书 Bot 配置与运行配置三页签', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: ['hr:admin:read', 'platform:module-setting:manage'],
        roles: [
          buildRole({
            id: 'role-hr-mgr',
            code: 'hr:manager',
            name: '人事专员角色',
            module_code: 'hr',
          }),
        ],
        moduleSettings: [
          buildModuleSetting({
            id: 'set-hr-1',
            module: 'hr',
            key: 'HR_ORG_SYNC_ENABLED',
            label: '组织架构自动同步',
            value: 'true',
          }),
        ],
      }),
      ...createHrHandlers(recorder, {
        systemSettings: buildHrSystemSettings({
          FEISHU__HR__CREDENTIALS__APP_ID: 'cli_hr_test_001',
        }),
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'hr' })
    renderWithProviders(ui)

    expect(await screen.findByText('人事专员角色')).toBeInTheDocument()

    // 切换到「飞书 Bot 配置」页签（SystemSettingsClient -> GET /api/v1/hr/system-settings）
    await user.click(screen.getByRole('tab', { name: /飞书 Bot 配置/ }))
    expect(await screen.findByDisplayValue('cli_hr_test_001')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/system-settings')).toHaveLength(1)

    // 切换到「运行配置」页签（ModuleSettingsClient -> GET /api/v1/module-settings）
    await user.click(screen.getByRole('tab', { name: /运行配置/ }))
    expect(await screen.findByText('组织架构自动同步')).toBeInTheDocument()
    expect(
      recorder.byPath('/api/v1/module-settings').some((r) => r.searchParams.get('module') === 'hr'),
    ).toBe(true)
  })

  it('HrSettingsPage (/hr/settings)：无 hr:admin:read 权限时展示人事模块联系人降级页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: [],
        isSuperuser: false,
        moduleContacts: {
          module_code: 'hr',
          module_name: '人事管理',
          delegates: [
            {
              user_id: 'u-hr-del',
              name: '林人资',
            },
          ],
          owners: [],
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'hr' })
    renderWithProviders(ui)

    expect(await screen.findByText(/林人资/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/permission/module-contacts/hr')).toHaveLength(1)
  })
})
