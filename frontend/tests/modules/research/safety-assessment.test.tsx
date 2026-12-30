import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SafetyAssessmentPage from '@/app/(dashboard)/research/safety-assessment/page'
import SafetyAssessmentProjectPage from '@/app/(dashboard)/research/safety-assessment/projects/[id]/page'
import SafetyAssessmentReactionPage from '@/app/(dashboard)/research/safety-assessment/reactions/[id]/page'
import SafetyAssessmentRegulatoryPage from '@/app/(dashboard)/research/safety-assessment/regulatory/page'
import ModuleSettingsPage from '@/components/module-settings/ModuleSettingsPage'
import { server } from '../../mocks/server'
import { createResearchHandlers } from '../../mocks/handlers/research'
import { setTestNavigation } from '../../setup'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

const SA_PERMS = [
  'research:safety-assessment:read',
  'research:safety-assessment:create',
  'research:safety-assessment:update',
  'research:safety-assessment:delete',
  'research:project:create',
  'research:deliverable-template:read',
]

describe('research/safety-assessment/page.tsx（反应安全评估总览）数据接线测试', () => {
  it('Function Entry + Render Entry：服务端首屏取总览并渲染项目卡片与统计', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        auth: { permissions: SA_PERMS, isSuperuser: false },
      }),
    )

    const ui = await SafetyAssessmentPage()
    renderWithProviders(ui)

    expect(await screen.findByText('奥美拉唑肠溶原料药')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '反应安全评估' })).toBeInTheDocument()
    expect(screen.getByText('低风险')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/safety-assessment/overview')).toHaveLength(1)
  })
})

describe('research/safety-assessment/projects/[id]/page.tsx（项目详情）数据接线测试', () => {
  it('Function Entry + Render Entry：并行取项目信息与反应列表并渲染页面标题、步骤', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        auth: { permissions: SA_PERMS, isSuperuser: false },
      }),
    )

    const ui = await SafetyAssessmentProjectPage({ params: Promise.resolve({ id: 'rd-proj-1' }) })
    renderWithProviders(ui)

    expect(await screen.findByText('缩合反应')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '头孢呋辛酯原料药' })).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/rd-projects/rd-proj-1')).toHaveLength(1)
    expect(
      recorder.byPath('/api/v1/research/safety-assessment/projects/rd-proj-1/reactions'),
    ).toHaveLength(1)
  })
})

describe('research/safety-assessment/reactions/[id]/page.tsx（反应工作台）数据接线测试', () => {
  it('Function Entry + Render Entry：首屏并行取反应详情、评级、SDS、法规、综合评级并渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        auth: { permissions: SA_PERMS, isSuperuser: false },
      }),
    )
    const reactionId = '11111111-1111-4111-8111-111111111111'

    const ui = await SafetyAssessmentReactionPage({ params: Promise.resolve({ id: reactionId }) })
    renderWithProviders(ui)

    expect(
      await screen.findByRole('heading', { level: 1, name: '第 1 步 · 缩合反应' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/共 1 条物料/)).toBeInTheDocument()

    expect(recorder.byPath(`/api/v1/research/safety-assessment/reactions/${reactionId}`)).toHaveLength(1)
    expect(
      recorder.byPath(`/api/v1/research/safety-assessment/reactions/${reactionId}/thermal/grading`),
    ).toHaveLength(1)
    expect(
      recorder.byPath(`/api/v1/research/safety-assessment/reactions/${reactionId}/sds`),
    ).toHaveLength(1)
    expect(
      recorder.byPath(`/api/v1/research/safety-assessment/reactions/${reactionId}/regulatory-hits`),
    ).toHaveLength(1)
    expect(
      recorder.byPath(`/api/v1/research/safety-assessment/reactions/${reactionId}/overall-rating`),
    ).toHaveLength(1)
    expect(recorder.byPath('/api/v1/research/safety-assessment/regulatory/lists')).toHaveLength(1)
  })
})

describe('research/safety-assessment/regulatory/page.tsx（法规清单查询）数据接线测试', () => {
  it('Function Entry + Render Entry：服务端取清单与项目，客户端按清单分页取条目并渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        auth: {
          permissions: [...SA_PERMS, 'research:sa-regulatory-list:read'],
          isSuperuser: false,
        },
      }),
    )

    const ui = await SafetyAssessmentRegulatoryPage()
    renderWithProviders(ui)

    expect(await screen.findByRole('heading', { level: 1, name: '法规清单查询' })).toBeInTheDocument()
    expect(await screen.findByText('丙酮')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/research/safety-assessment/regulatory/lists')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/research/safety-assessment/overview')).toHaveLength(1)
    expect(
      recorder.byPath('/api/v1/research/safety-assessment/regulatory/lists/sa-list-1/hits'),
    ).toHaveLength(1)
  })
})

describe('research/settings 法规清单页签 数据接线测试', () => {
  it('Render Entry：切到 sa-regulatory 页签加载法规清单并渲染管理卡片', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ search: '?tab=sa-regulatory' })
    server.use(
      ...createResearchHandlers(recorder, {
        auth: {
          permissions: ['research:admin:read', 'research:sa-regulatory-list:read', 'research:sa-regulatory-list:create'],
          isSuperuser: false,
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'research' })
    renderWithProviders(ui)

    expect(await screen.findByText('法规清单管理')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/research/safety-assessment/regulatory/lists').length).toBeGreaterThanOrEqual(1)
    })
  })
})
