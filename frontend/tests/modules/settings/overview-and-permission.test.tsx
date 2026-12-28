import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SettingsPage from '@/app/(dashboard)/settings/page'
import PermissionPage from '@/app/(dashboard)/settings/permission/page'
import { PERM } from '@/lib/permissions/codes'
import { server } from '../../mocks/server'
import { buildRole, createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('settings（概览 + 权限管理）数据接线测试', () => {
  it('RSC Entry：settings/page.tsx 按权限快照动态下发入口，无权限账号降级为无权提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: false,
        permissions: [PERM.userRead, PERM.auditRead],
      }),
    )

    const ui = await SettingsPage()
    renderWithProviders(ui)

    expect(screen.getByText('用户管理')).toBeInTheDocument()
    expect(screen.getByText('操作记录')).toBeInTheDocument()
    expect(screen.queryByText('系统运维')).not.toBeInTheDocument()
    expect(recorder.byPath('/api/v1/identity/me')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/permission/my-permissions')).toHaveLength(1)

    // 无权限用户：渲染 NoAccessResult
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: false,
        permissions: [],
      }),
    )
    const deniedUi = await SettingsPage()
    renderWithProviders(deniedUi)
    expect(
      screen.getByText(/当前账号没有可用的系统管理功能/),
    ).toBeInTheDocument()
  })

  it('RSC + Client Entry：settings/permission/page.tsx 通过守卫后拉取角色与权限树并渲染角色列表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: true,
        permissions: [PERM.roleRead, PERM.grantRead, PERM.permissionRead],
        roles: [buildRole({ id: 'role-qa', code: 'quality:reviewer', name: '质量审核专员', module_code: 'quality' })],
      }),
    )

    const ui = await PermissionPage({ searchParams: Promise.resolve({}) })
    renderWithProviders(ui)

    expect(await screen.findByText('质量审核专员')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/permission/roles').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/permission/tree').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('RSC Entry：settings/permission/page.tsx 无角色/授权权限时返回无权限结果', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: false,
        permissions: [PERM.userRead],
      }),
    )

    const ui = await PermissionPage({ searchParams: Promise.resolve({}) })
    renderWithProviders(ui)

    expect(screen.getByText(/访问权限管理需要/)).toBeInTheDocument()
  })
})
