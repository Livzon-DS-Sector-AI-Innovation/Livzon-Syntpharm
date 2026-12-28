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

describe('warehouse/settings/page.tsx（仓储模块配置）数据接线测试', () => {
  it('Render Entry：首屏拉取 module_code=warehouse 权限角色与授权，切到运行配置加载 warehouse 参数', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        roles: [buildRole({ code: 'warehouse:keeper', name: '仓储库管员', module_code: 'warehouse' })],
        grants: [
          buildGrant({
            role_code: 'warehouse:keeper',
            role_name: '仓储库管员',
            user_name: '孙库管',
          }),
        ],
        moduleSettings: [
          buildModuleSetting({
            id: 'set-wh-1',
            module: 'warehouse',
            key: 'WAREHOUSE_INBOUND_SYNC_ENABLED',
            label: '入库台账自动同步',
            value: 'true',
            value_type: 'bool',
          }),
        ],
      }),
    )

    const definition = getModuleSettingsDef('warehouse')
    expect(definition).toBeDefined()

    renderWithProviders(
      <ModuleSettingsTabs
        definition={definition!}
        canManage
        currentUserId="user-energy-admin"
        isSystemAdmin
      />,
    )

    expect(await screen.findByText('孙库管')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('仓储库管员').length).toBeGreaterThanOrEqual(2)
      const roleCalls = recorder.byPath('/api/v1/permission/roles')
      expect(roleCalls.length).toBeGreaterThanOrEqual(1)
      expect(roleCalls[0].searchParams.get('module_code')).toBe('warehouse')
    })

    await user.click(screen.getByRole('tab', { name: '运行配置' }))
    expect(await screen.findByText('入库台账自动同步')).toBeInTheDocument()

    const settingsCalls = recorder.byPath('/api/v1/module-settings')
    expect(settingsCalls.length).toBeGreaterThanOrEqual(1)
    expect(settingsCalls[0].searchParams.get('module')).toBe('warehouse')
  })
})
