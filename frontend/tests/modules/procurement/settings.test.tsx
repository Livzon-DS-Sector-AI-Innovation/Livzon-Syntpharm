import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ModuleSettingsTabs from '@/components/module-settings/ModuleSettingsTabs'
import { getModuleSettings as getModuleSettingsDef } from '@/components/module-settings/settingsRegistry'
import { server } from '../../mocks/server'
import { buildGrant, buildRole, createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('procurement/settings/page.tsx（采购模块配置）数据接线测试', () => {
  it('Render Entry：拉取 module_code=procurement 岗位角色与授权并渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        roles: [buildRole({ code: 'procurement:buyer', name: '采购专员', module_code: 'procurement' })],
        grants: [
          buildGrant({
            role_code: 'procurement:buyer',
            role_name: '采购专员',
            user_name: '周采购',
          }),
        ],
      }),
    )

    const definition = getModuleSettingsDef('procurement')
    expect(definition).toBeDefined()

    renderWithProviders(
      <ModuleSettingsTabs
        definition={definition!}
        canManage
        currentUserId="user-energy-admin"
        isSystemAdmin
      />,
    )

    expect(await screen.findByText('周采购')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('采购专员').length).toBeGreaterThanOrEqual(2)
      const roleCalls = recorder.byPath('/api/v1/permission/roles')
      expect(roleCalls.length).toBeGreaterThanOrEqual(1)
      expect(roleCalls[0].searchParams.get('module_code')).toBe('procurement')
    })
  })
})
