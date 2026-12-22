import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getCurrentUser } from '@/actions/auth'
import { getModuleSettings as getModuleSettingsAction } from '@/actions/module-settings'
import ModuleSettingsTabs from '@/components/module-settings/ModuleSettingsTabs'
import { getModuleSettings as getModuleSettingsDef } from '@/components/module-settings/settingsRegistry'
import { getPermissionView, hasPermission } from '@/lib/permissions/server'
import { ADMIN_ENTRY_PERM } from '@/lib/permissions/codes'
import { server } from '../../mocks/server'
import {
  buildGrant,
  buildModuleSetting,
  buildRole,
  createSharedAuthHandlers,
} from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('energy/settings/page.tsx（能源模块配置）数据接线测试', () => {
  it('Function Entry：服务端权限守卫与运行时配置读取均正确发起请求并解包', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: [ADMIN_ENTRY_PERM.energyAdmin],
        isSuperuser: false,
        moduleSettings: [
          buildModuleSetting({
            module: 'energy',
            key: 'ENERGY_DAILY_SYNC_HOUR',
            label: '每日同步小时数',
            value: '17',
          }),
        ],
      }),
    )

    const user = await getCurrentUser()
    expect(user?.username).toBe('energy_admin')
    expect(recorder.byPath('/api/v1/identity/me')).toHaveLength(1)

    const [view, allowed, settings] = await Promise.all([
      getPermissionView(),
      hasPermission(ADMIN_ENTRY_PERM.energyAdmin),
      getModuleSettingsAction('energy'),
    ])

    expect(allowed).toBe(true)
    expect(view.granted).toContain(ADMIN_ENTRY_PERM.energyAdmin)
    expect(settings).toHaveLength(1)
    expect(settings[0].key).toBe('ENERGY_DAILY_SYNC_HOUR')

    expect(recorder.byPath('/api/v1/permission/my-permissions').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/system/menus/config')).toHaveLength(1)

    const settingsCalls = recorder.byPath('/api/v1/module-settings')
    expect(settingsCalls).toHaveLength(1)
    expect(settingsCalls[0].searchParams.get('module')).toBe('energy')
  })

  it('Render Entry：ModuleSettingsTabs 首屏渲染能源权限数据，切到运行配置后加载能源参数', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        roles: [buildRole({ code: 'energy:operator', name: '能源巡检员', module_code: 'energy' })],
        grants: [
          buildGrant({
            role_code: 'energy:operator',
            role_name: '能源巡检员',
            user_name: '李工程师',
          }),
        ],
        moduleSettings: [
          buildModuleSetting({
            module: 'energy',
            key: 'ENERGY_AUTO_COLLECT_ENABLED',
            label: '自动采集开关',
            value: 'false',
            value_type: 'bool',
          }),
        ],
      }),
    )

    const definition = getModuleSettingsDef('energy')
    expect(definition).toBeDefined()

    renderWithProviders(
      <ModuleSettingsTabs
        definition={definition!}
        canManage
        currentUserId="user-energy-admin"
        isSystemAdmin
      />,
    )

    // 权限管理页签：断言接口带 module_code=energy 且同时渲染岗位角色与授权人员
    expect(await screen.findByText('李工程师')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('能源巡检员').length).toBeGreaterThanOrEqual(2)
    })

    await waitFor(() => {
      const roleCalls = recorder.byPath('/api/v1/permission/roles')
      expect(roleCalls.length).toBeGreaterThanOrEqual(1)
      expect(roleCalls[0].searchParams.get('module_code')).toBe('energy')
    })

    // 切换到「运行配置」页签
    await user.click(screen.getByRole('tab', { name: '运行配置' }))

    expect(await screen.findByText('自动采集开关')).toBeInTheDocument()

    const settingsCalls = recorder.byPath('/api/v1/module-settings')
    expect(settingsCalls.length).toBeGreaterThanOrEqual(1)
    expect(settingsCalls[0].searchParams.get('module')).toBe('energy')
  })
})
