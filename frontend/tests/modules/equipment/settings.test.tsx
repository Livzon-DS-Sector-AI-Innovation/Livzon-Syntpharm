import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ModuleSettingsTabs from '@/components/module-settings/ModuleSettingsTabs'
import { getModuleSettings as getModuleSettingsDef } from '@/components/module-settings/settingsRegistry'
import { server } from '../../mocks/server'
import {
  buildGrant,
  buildModuleSetting,
  buildRole,
  createSharedAuthHandlers,
} from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('equipment/settings/page.tsx（设备模块配置）数据接线测试', () => {
  it('Render Entry：权限管理页签请求 module_code=equipment，切到运行配置加载 equipment 设置', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        roles: [buildRole({ code: 'equipment:engineer', name: '设备运维员', module_code: 'equipment' })],
        grants: [buildGrant({ role_code: 'equipment:engineer', role_name: '设备运维员', user_name: '陈设备' })],
        moduleSettings: [
          buildModuleSetting({
            id: 'set-eq-1',
            module: 'equipment',
            key: 'MAINTENANCE_PLAN_AUTO_ENABLED',
            label: '自动生成保养计划',
            value: 'false',
            value_type: 'bool',
          }),
        ],
      }),
    )

    const definition = getModuleSettingsDef('equipment')
    expect(definition).toBeDefined()

    renderWithProviders(
      <ModuleSettingsTabs
        definition={definition!}
        canManage
        currentUserId="user-energy-admin"
        isSystemAdmin
      />,
    )

    expect(await screen.findByText('陈设备')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('设备运维员').length).toBeGreaterThanOrEqual(2)
    })

    await waitFor(() => {
      const roleCalls = recorder.byPath('/api/v1/permission/roles')
      expect(roleCalls.length).toBeGreaterThanOrEqual(1)
      expect(roleCalls[0].searchParams.get('module_code')).toBe('equipment')
    })

    await user.click(screen.getByRole('tab', { name: '运行配置' }))
    expect(await screen.findByText('自动生成保养计划')).toBeInTheDocument()

    const settingsCalls = recorder.byPath('/api/v1/module-settings')
    expect(settingsCalls.length).toBeGreaterThanOrEqual(1)
    expect(settingsCalls[0].searchParams.get('module')).toBe('equipment')
  })
})
