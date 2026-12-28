import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import LabelVerificationPage from '@/app/(dashboard)/production/label-verification/page'
import ModuleSettingsPage from '@/components/module-settings/ModuleSettingsPage'
import { fetchLabelVerificationsServer } from '@/actions/quality'
import { server } from '../../mocks/server'
import {
  buildLabelVerification,
  buildLabelVerificationStatistics,
  createProductionHandlers,
} from '../../mocks/handlers/production'
import { buildModuleSetting, buildRole } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('production/label-verification/page.tsx（标签复核）数据接线测试', () => {
  it('Function Entry + RSC/Client Render Entry：服务端首屏取数 + 客户端复核列表与统计双路接线', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        labelVerifications: [
          buildLabelVerification({
            id: 'lv-100',
            batch_number: 'LV20261201',
            product_name: '头孢吡肟',
            result_summary: '8项核对全部一致',
          }),
        ],
        labelStatistics: buildLabelVerificationStatistics({
          total: 25,
          all_match: 23,
          has_difference: 2,
          match_rate: 92.0,
        }),
      }),
    )

    // Function Entry：验证服务端 Server Action 走 /api/v1/quality/label-verifications
    const serverRes = await fetchLabelVerificationsServer({ page: 1, page_size: 20 })
    expect(serverRes.code).toBe(200)
    expect(serverRes.data).toHaveLength(1)
    const serverCall = recorder.byPath('/api/v1/quality/label-verifications')[0]
    expect(serverCall.searchParams.get('page')).toBe('1')
    expect(serverCall.searchParams.get('page_size')).toBe('20')
    recorder.clear()

    // RSC + Client Render Entry
    const ui = await LabelVerificationPage()
    renderWithProviders(ui)

    expect(await screen.findByText('LV20261201')).toBeInTheDocument()
    expect(screen.getByText('头孢吡肟')).toBeInTheDocument()

    // 校验服务端和客户端请求均正确命中
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/label-verifications').length).toBeGreaterThanOrEqual(2)
      expect(recorder.byPath('/api/v1/quality/label-verifications/statistics')).toHaveLength(1)
    })
  })

  it('无复核记录时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder, { labelVerifications: [] }))

    const ui = await LabelVerificationPage()
    renderWithProviders(ui)

    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
  })
})

describe('production/settings/page.tsx（生产管理模块配置）数据接线测试', () => {
  it('具备管理权限时渲染权限管理角色列表，并可切换运行参数页签拉取模块配置', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        auth: {
          permissions: ['production:admin:read', 'platform:module-setting:manage'],
          roles: [
            buildRole({
              id: 'role-prod-admin',
              code: 'production:manager',
              name: '生产主管角色',
              module_code: 'production',
            }),
          ],
          moduleSettings: [
            buildModuleSetting({
              id: 'setting-prod-1',
              module: 'production',
              key: 'PRODUCTION_BALANCE_THRESHOLD',
              label: '物料平衡最低合格率',
              value: '95',
            }),
          ],
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'production' })
    renderWithProviders(ui)

    expect(await screen.findByText('生产主管角色', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/identity/me')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/permission/roles').length).toBeGreaterThanOrEqual(1)

    // 切换到运行配置页签，验证按 module=production 请求模块设置
    const runtimeTab = await screen.findByRole('tab', { name: /运行配置/ })
    await user.click(runtimeTab)

    expect(await screen.findByText('物料平衡最低合格率', {}, { timeout: 5000 })).toBeInTheDocument()
    const settingCalls = recorder.byPath('/api/v1/module-settings')
    expect(settingCalls.some((c) => c.searchParams.get('module') === 'production')).toBe(true)
  })

  it('缺少管理权限时拉取 production 模块联系人并渲染无权限提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        auth: {
          permissions: [],
          isSuperuser: false,
          moduleContacts: {
            module_code: 'production',
            module_name: '生产管理',
            delegates: [{ user_id: 'u-prod-1', name: '李生产主管' }],
            owners: [],
          },
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'production' })
    renderWithProviders(ui)

    expect(screen.getByText(/需要模块管理权限/)).toBeInTheDocument()
    expect(screen.getByText(/李生产主管/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/permission/module-contacts/production')).toHaveLength(1)
  })
})
