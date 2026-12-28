import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SettingsUsersPage from '@/app/(dashboard)/settings/users/page'
import SettingsMenusPage from '@/app/(dashboard)/settings/menus/page'
import { PERM } from '@/lib/permissions/codes'
import { server } from '../../mocks/server'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { buildUserManagementItem, createSettingsHandlers } from '../../mocks/handlers/settings'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('settings（用户管理 + 菜单管理）数据接线测试', () => {
  it('RSC + Client Entry：settings/users/page.tsx 鉴权通过后拉取用户列表并渲染账号行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: true,
        permissions: [PERM.userRead, PERM.userManage],
      }),
      ...createSettingsHandlers(recorder, {
        users: [
          buildUserManagementItem({
            id: 'u-1',
            name: '陈质量',
            username: 'chen_qa',
            department: '质量保证部',
          }),
        ],
      }),
    )

    const ui = await SettingsUsersPage()
    renderWithProviders(ui)

    expect(await screen.findByText('陈质量')).toBeInTheDocument()
    expect(screen.getByText('质量保证部')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/identity/users').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('RSC + Client Entry：settings/users/page.tsx 用户列表 500 时展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: true,
        permissions: [PERM.userRead],
      }),
      ...createSettingsHandlers(recorder),
    )
    server.use(
      mockHttpError('/api/v1/identity/users', 500, { code: 500, message: '用户库异常' }, 'get', recorder),
    )

    const ui = await SettingsUsersPage()
    renderWithProviders(ui)

    expect(await screen.findByRole('button', { name: /重\s*试/ })).toBeInTheDocument()
  })

  it('RSC + Client Entry：settings/menus/page.tsx 请求菜单配置与权限目录并渲染菜单管理表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: true,
        permissions: [PERM.opsRead, PERM.opsManage],
      }),
      ...createSettingsHandlers(recorder),
    )

    const ui = await SettingsMenusPage()
    renderWithProviders(ui)

    expect(await screen.findByText('菜单管理')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/system/menus/config').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/permission/permissions').length).toBeGreaterThanOrEqual(1)
    })
  })
})
