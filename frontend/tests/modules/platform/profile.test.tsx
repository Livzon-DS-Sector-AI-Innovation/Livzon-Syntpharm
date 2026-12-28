import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { getCurrentUser } from '@/actions/auth'
import { ProfileClient } from '@/components/profile'
import { getPermissionsSnapshot } from '@/lib/permissions/server'
import { server } from '../../mocks/server'
import { buildUser, createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('profile/page.tsx（个人信息）数据接线测试', () => {
  it('Function Entry：服务端拉取当前用户与权限快照并正确解包', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        user: buildUser({ name: '张质检', username: 'zhang_qa', department: 'QA部', position: 'QA经理' }),
        permissions: ['quality:deviation:read', 'quality:deviation:approve'],
        isSuperuser: false,
      }),
    )

    const [user, snapshot] = await Promise.all([getCurrentUser(), getPermissionsSnapshot()])

    expect(user?.name).toBe('张质检')
    expect(user?.department).toBe('QA部')
    expect(snapshot?.isSuperuser).toBe(false)
    expect(snapshot?.permissions).toEqual(['quality:deviation:read', 'quality:deviation:approve'])
    expect(recorder.byPath('/api/v1/identity/me')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/permission/my-permissions')).toHaveLength(1)
  })

  it('Render Entry：ProfileClient 准确渲染用户资料与权限角色标签', () => {
    renderWithProviders(
      <ProfileClient
        user={{
          name: '张质检',
          username: 'zhang_qa',
          employeeNo: 'EMP-0088',
          department: 'QA部',
          position: 'QA经理',
          email: 'zhang@example.com',
          mobile: '13800138000',
          authSource: 'local',
          avatarUrl: null,
          status: 'active',
          mustChangePassword: false,
        }}
        isSuperuser={false}
        permissionCount={2}
      />,
    )

    expect(screen.getAllByText('张质检').length).toBeGreaterThan(0)
    expect(screen.getByText('EMP-0088')).toBeInTheDocument()
    expect(screen.getByText('QA部')).toBeInTheDocument()
    expect(screen.getByText('QA经理')).toBeInTheDocument()
    expect(screen.getAllByText('普通账号').length).toBeGreaterThanOrEqual(1)
  })
})
