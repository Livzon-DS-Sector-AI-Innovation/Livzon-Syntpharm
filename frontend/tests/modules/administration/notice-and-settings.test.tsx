import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import NoticePage from '@/app/(dashboard)/administration/notice/page'
import ModuleSettingsPage from '@/components/module-settings/ModuleSettingsPage'
import { useRegulationStore } from '@/stores/regulation'
import { server } from '../../mocks/server'
import {
  buildRegulation,
  createAdministrationHandlers,
  mockAdministrationHttpError,
} from '../../mocks/handlers/administration'
import { buildGrant, buildRole, createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('administration/notice/page.tsx（公告通知 / 规章制度）数据接线测试', () => {
  beforeEach(() => {
    useRegulationStore.setState({
      regulations: [],
      loading: false,
      error: null,
      total: 0,
      keyword: '',
      page: 1,
      pageSize: 20,
    })
  })

  it('Render Entry：通过 NoticePage 渲染 RegulationClient，拉取规章列表并支持关键词查询', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createAdministrationHandlers(recorder, {
        regulations: [
          buildRegulation({
            id: 'reg-101',
            title: '行政公章使用管理规定',
            category: '行政',
            version: '2026版',
          }),
        ],
      }),
    )

    const ui = await NoticePage()
    renderWithProviders(ui)

    expect(await screen.findByText('行政公章使用管理规定')).toBeInTheDocument()
    expect(screen.getByText('2026版')).toBeInTheDocument()

    const initCalls = recorder.byPath('/api/v1/administration/regulations')
    expect(initCalls).toHaveLength(1)
    expect(initCalls[0].searchParams.get('page')).toBe('1')
    expect(initCalls[0].searchParams.get('page_size')).toBe('20')

    await user.type(screen.getByPlaceholderText('搜索制度名称或内容'), '公章')

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/administration/regulations')
      expect(calls.some((c) => c.searchParams.get('keyword') === '公章')).toBe(true)
    })
  })

  it('空态与 500 错误态安全渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(...createAdministrationHandlers(recorder, { regulations: [] }))

    const ui = await NoticePage()
    renderWithProviders(ui)
    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)

    useRegulationStore.setState({
      regulations: [],
      loading: false,
      error: null,
      total: 0,
      keyword: '',
      page: 1,
      pageSize: 20,
    })
    const errRecorder = createRequestRecorder()
    server.use(mockAdministrationHttpError('/api/v1/administration/regulations', 500, errRecorder))

    const errUi = await NoticePage()
    renderWithProviders(errUi)
    await waitFor(() => {
      expect(errRecorder.byPath('/api/v1/administration/regulations')).toHaveLength(1)
    })
    expect(screen.queryByText('行政公章使用管理规定')).not.toBeInTheDocument()
  })
})

describe('administration/settings/page.tsx（行政模块配置）数据接线测试', () => {
  it('服务端准入 + Render Entry：校验 administration:admin:read 后渲染权限管理并按 module_code=administration 拉取角色与授权', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: ['administration:admin:read'],
        isSuperuser: false,
        roles: [
          buildRole({
            id: 'role-admin-ops',
            code: 'administration:operator',
            name: '行政专员',
            module_code: 'administration',
          }),
        ],
        grants: [
          buildGrant({
            id: 'grant-admin-1',
            role_id: 'role-admin-ops',
            role_code: 'administration:operator',
            role_name: '行政专员',
            user_name: '林行政',
          }),
        ],
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'administration' })
    renderWithProviders(ui)

    expect(await screen.findByText('林行政', {}, { timeout: 5000 })).toBeInTheDocument()
    await waitFor(
      () => {
        expect(screen.getAllByText('行政专员').length).toBeGreaterThanOrEqual(2)
      },
      { timeout: 5000 },
    )

    expect(recorder.byPath('/api/v1/identity/me').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/permission/my-permissions').length).toBeGreaterThanOrEqual(1)

    const roleCalls = recorder.byPath('/api/v1/permission/roles')
    expect(roleCalls.length).toBeGreaterThanOrEqual(1)
    expect(roleCalls[0].searchParams.get('module_code')).toBe('administration')

    const grantCalls = recorder.byPath('/api/v1/permission/grants')
    expect(grantCalls.length).toBeGreaterThanOrEqual(1)
    expect(grantCalls[0].searchParams.get('module_code')).toBe('administration')
  })

  it('无权限分支拉取模块联系人并展示无权访问边界页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: [],
        isSuperuser: false,
        moduleContacts: {
          module_code: 'administration',
          module_name: '行政管理',
          delegates: [{ user_id: 'u-del-1', name: '骆经理' }],
          owners: [],
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'administration' })
    renderWithProviders(ui)

    expect(screen.getByText(/需要模块管理权限/)).toBeInTheDocument()
    expect(screen.getByText(/骆经理/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/permission/module-contacts/administration')).toHaveLength(1)
  })
})
