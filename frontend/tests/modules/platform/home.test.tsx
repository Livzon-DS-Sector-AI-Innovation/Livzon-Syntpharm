import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { getCurrentUser } from '@/actions/auth'
import { HomeWorkspace } from '@/components/home'
import { fetchWorkbenchOverview } from '@/lib/api/server/workbench'
import { getPermissionView } from '@/lib/permissions/server'
import { server } from '../../mocks/server'
import { buildWorkbenchOverview, createPlatformHandlers } from '../../mocks/handlers/platform'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('home/page.tsx（首页工作台）数据接线测试', () => {
  it('Function Entry：服务端聚合获取用户信息、权限视图与工作台待办/流程并传参正确', async () => {
    const recorder = createRequestRecorder()
    server.use(...createSharedAuthHandlers(recorder), ...createPlatformHandlers(recorder))

    const [user, view, overview] = await Promise.all([
      getCurrentUser(),
      getPermissionView(),
      fetchWorkbenchOverview(8, 6),
    ])

    expect(user?.name).toBe('能源管理员')
    expect(view.isSuperuser).toBe(true)
    expect(overview?.todos?.total).toBe(2)
    expect(overview?.processes?.total).toBe(1)

    const wbCall = recorder.byPath('/api/v1/workbench/overview')[0]
    expect(wbCall.searchParams.get('todo_limit')).toBe('8')
    expect(wbCall.searchParams.get('process_limit')).toBe('6')
  })

  it('Function Entry：工作台接口 500 时安全降级为 null 供页面渲染降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(mockHttpError('/api/v1/workbench/overview', 500, { code: 500, message: '聚合失败' }, 'get', recorder))

    const overview = await fetchWorkbenchOverview()

    expect(overview).toBeNull()
    expect(recorder.byPath('/api/v1/workbench/overview')).toHaveLength(1)
  })

  it('Render Entry：HomeWorkspace 渲染待办条目、流程条目与整体取数失败降级态', async () => {
    const overview = buildWorkbenchOverview()

    const { rerender } = renderWithProviders(
      <HomeWorkspace
        userName="能源管理员"
        department="动力车间"
        position="能源主管"
        today="2026年12月22日 星期二"
        modules={[{ key: 'quality', label: '质量管理', icon: 'safety', path: '/quality' }]}
        overview={overview}
      />,
    )

    expect(screen.getByText(/能源管理员/)).toBeInTheDocument()
    expect(screen.getByText('DEV-2026-088 反应温度偏离审批')).toBeInTheDocument()
    expect(screen.getByText('PR-2026-019 实验室耗材申购')).toBeInTheDocument()

    // 降级态：overview=null 时不得显示 0 冒充无待办
    rerender(
      <HomeWorkspace
        userName="能源管理员"
        department="动力车间"
        position="能源主管"
        today="2026年12月22日 星期二"
        modules={[{ key: 'quality', label: '质量管理', icon: 'safety', path: '/quality' }]}
        overview={null}
      />,
    )

    expect(screen.getAllByText(/暂时不可用|数据暂不可用|不可用/).length).toBeGreaterThan(0)
  })
})
