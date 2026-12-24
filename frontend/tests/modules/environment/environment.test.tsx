import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ModuleSettingsTabs from '@/components/module-settings/ModuleSettingsTabs'
import { getModuleSettings as getModuleSettingsDef } from '@/components/module-settings/settingsRegistry'
import { fetchModuleInfo } from '@/lib/api/server/environment'
import { loadPageData } from '@/lib/api/server/page-data'
import { server } from '../../mocks/server'
import { createEnvironmentHandlers } from '../../mocks/handlers/platform'
import { buildRole, createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('environment 模块（page.tsx + settings/page.tsx）数据接线测试', () => {
  it('Function Entry：environment/page.tsx 通过 loadPageData 请求 /api/v1/environment 并返回模块信息', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnvironmentHandlers(recorder, {
        code: 'environment',
        name: '环保管理',
        description: '三废排放与环保监测台账',
      }),
    )

    const result = await loadPageData(() => fetchModuleInfo())

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data).toMatchObject({
        code: 'environment',
        name: '环保管理',
        description: '三废排放与环保监测台账',
      })
    }
    expect(recorder.byPath('/api/v1/environment')).toHaveLength(1)
  })

  it('Function Entry：/api/v1/environment 返回 403 时 loadPageData 归类为权限不足边界', async () => {
    const recorder = createRequestRecorder()
    server.use(mockHttpError('/api/v1/environment/', 403, { code: 403, message: '无权访问' }, 'get', recorder))

    const result = await loadPageData(() => fetchModuleInfo())

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('forbidden')
    }
  })

  it('Render Entry：environment/settings 请求 module_code=environment 权限角色并渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        roles: [buildRole({ code: 'environment:viewer', name: '环保查看员', module_code: 'environment' })],
      }),
    )

    const definition = getModuleSettingsDef('environment')
    expect(definition).toBeDefined()

    renderWithProviders(
      <ModuleSettingsTabs
        definition={definition!}
        canManage
        currentUserId="user-energy-admin"
        isSystemAdmin
      />,
    )

    expect(await screen.findByText('环保查看员')).toBeInTheDocument()
    await waitFor(() => {
      const roleCalls = recorder.byPath('/api/v1/permission/roles')
      expect(roleCalls.length).toBeGreaterThanOrEqual(1)
      expect(roleCalls[0].searchParams.get('module_code')).toBe('environment')
    })
  })
})
