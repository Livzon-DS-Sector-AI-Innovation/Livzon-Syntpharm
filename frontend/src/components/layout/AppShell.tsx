'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Drawer, FloatButton, Grid, Layout, theme } from "antd"
import { useQueryClient } from "@tanstack/react-query"
import { usePathname } from "next/navigation"
import { TopNav } from "./TopNav"
import { PageViewTracker } from "./PageViewTracker"
import { AppErrorBoundary } from "@/components/common/AppErrorBoundary"
import { Sidebar } from "./Sidebar"
import { AppBreadcrumb } from "./AppBreadcrumb"
import { BreadcrumbProvider } from '@/lib/menu/breadcrumb-context'
import { resolveMenus } from "@/lib/menu/resolve"
import type { PermissionView } from "@/lib/permissions/modules"
import type { User } from "@/types/user"
import { useSidebarStore } from "@/stores/sidebar"

interface AppShellProps {
  children: React.ReactNode
  /** 服务端解析的权限视图（可见模块 / 权限码），下发给顶部导航与侧边栏 */
  permissionView: PermissionView
  /** 当前登录用户 id：切换账号后与客户端查询缓存比对，不一致就清空 */
  userId: string
  /** 当前登录用户展示信息（服务端下发，避免首屏「未登录」闪动） */
  userName: string
  avatarUrl?: string | null
  /** 菜单 key → 外部系统地址：命中时侧栏点击改为新标签页打开，未配置时为空对象 */
  externalLinks?: Record<string, string>
}

export function AppShell({
  children,
  permissionView,
  userId,
  userName,
  avatarUrl,
  externalLinks = {},
}: AppShellProps) {
  const { collapsed } = useSidebarStore()
  const { token } = theme.useToken()
  const queryClient = useQueryClient()
  const pathname = usePathname()
  const mainRef = useRef<HTMLElement>(null)
  const prevPathRef = useRef<string | null>(null)
  const screens = Grid.useBreakpoint()
  // 与 Sider / 顶栏按钮的 992px 媒体查询保持一致
  const isDesktop = screens.lg ?? true

  // 抽屉开合由「请求 + 当时路径」派生：路径一变即自动失效，
  // 避免在 effect 里同步 setState（React Compiler 的 set-state-in-effect 规则）。
  const [drawerRequest, setDrawerRequest] = useState<{ open: boolean; path: string }>({
    open: false,
    path: pathname,
  })
  const isDrawerOpen = drawerRequest.open && drawerRequest.path === pathname && !isDesktop
  const openDrawer = () => setDrawerRequest({ open: true, path: pathname })
  const closeDrawer = () => setDrawerRequest({ open: false, path: pathname })

  // 菜单树只解析一次：TopNav（全局搜索）与 Sidebar（桌面 + 移动抽屉）共用同一份结果
  const resolvedMenus = useMemo(
    () => resolveMenus(permissionView.menuConfig, new Set(permissionView.granted), permissionView.isSuperuser),
    [permissionView],
  )

  // 切换账号（换 cookie 后服务端渲染出新 user.id）时清空客户端 React Query 缓存
  useEffect(() => {
    const cached = queryClient.getQueryData<User | null>(["current-user"])
    if (cached && cached.id !== userId) {
      queryClient.clear()
    }
  }, [userId, queryClient])

  // 内容区是真实滚动容器；未挂载时退回 document.body，避免 BackTop 监听 window 却读不到滚动位置
  const getScrollTarget = useCallback(
    () => mainRef.current ?? document.body,
    [],
  )

  // 路由切换时回到内容区顶部
  useEffect(() => {
    const prev = prevPathRef.current
    prevPathRef.current = pathname
    if (prev === null || prev === pathname) return
    mainRef.current?.scrollTo({ top: 0 })
  }, [pathname])

  return (
    <>
      <PageViewTracker />
      <Layout style={{ height: "100dvh", overflow: "hidden" }}>
        <TopNav
          menus={resolvedMenus}
          userName={userName}
          avatarUrl={avatarUrl}
          onMenuClick={openDrawer}
        />

        <Layout style={{ minHeight: 0 }}>
          {/* 桌面侧栏：lg(≥992px) 显示，宽度取 antd 默认 200 / 折叠 80 */}
          <Layout.Sider
            width={200}
            collapsedWidth={80}
            collapsed={collapsed}
            trigger={null}
            theme="light"
            className="hidden min-[992px]:block"
            // 侧栏与内容区之间用浅灰细线区分（移动端为抽屉，不参与该分隔）；
            // overflow 放开 + zIndex 抬升，让折叠把手能越出侧栏右缘浮在内容区之上
            style={{
              overflow: "visible",
              zIndex: 1,
              background: "var(--bg-sidebar)",
              borderInlineEnd: `1px solid ${token.colorBorderSecondary}`,
            }}
          >
            <Sidebar
              permissionView={permissionView}
              menus={resolvedMenus}
              externalLinks={externalLinks}
              collapsible
            />
          </Layout.Sider>

          {/* 移动端抽屉侧边栏 */}
          <Drawer
            placement="left"
            open={isDrawerOpen}
            onClose={closeDrawer}
            closable={false}
            styles={{ body: { padding: 0 } }}
            width={200}
          >
            <Sidebar
              permissionView={permissionView}
              menus={resolvedMenus}
              externalLinks={externalLinks}
              forceExpanded
              onClose={closeDrawer}
              onNavigate={closeDrawer}
            />
          </Drawer>

          <Layout.Content
            ref={mainRef as never}
            style={{
              minWidth: 0,
              overflowY: "auto",
              background: token.colorBgLayout,
              position: "relative",
            }}
          >
            <BreadcrumbProvider>
              <div style={{ padding: 24 }}>
                <AppBreadcrumb menus={resolvedMenus} />
                {/* 内容区局部兜底：组件渲染崩溃时保留侧边导航，并给统一中文错误页 + 重试 */}
                <AppErrorBoundary resetKey={pathname}>{children}</AppErrorBoundary>
              </div>
            </BreadcrumbProvider>
            <FloatButton.BackTop target={getScrollTarget} visibilityHeight={360} />
          </Layout.Content>
        </Layout>
      </Layout>
    </>
  )
}