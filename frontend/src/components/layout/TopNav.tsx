'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button, Divider, Dropdown, Grid, Layout, theme } from "antd"
import { useQueryClient } from "@tanstack/react-query"
import {
  IdcardOutlined,
  KeyOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
} from "@ant-design/icons"
import { logout } from "@/actions/auth"
import { UserAvatar } from "@/components/common/UserAvatar"
import type { ResolvedModule } from "@/lib/menu/resolve"
import { useSidebarStore } from "@/stores/sidebar"
import { BrandMark } from "./BrandMark"
import { ThemeSwitcher } from "./ThemeSwitcher"
import { TopNavNotifications } from "./TopNavNotifications"
import { TopNavSearch } from "./TopNavSearch"

interface TopNavProps {
  onMenuClick?: () => void
  /** 服务端下发的权限视图解析后的菜单树（由 AppShell 统一计算，供全局搜索使用） */
  menus: ResolvedModule[]
  /** 当前登录用户（服务端下发） */
  userName: string
  avatarUrl?: string | null
}

/**
 * 顶部导航栏（Ant Design Layout.Header 原生形态）。
 */
export function TopNav({ onMenuClick, menus, userName, avatarUrl }: TopNavProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { token } = theme.useToken()
  const [loggingOut, setLoggingOut] = useState(false)
  const { collapsed, toggle: toggleSidebar } = useSidebarStore()
  // antd 的 CSS-in-JS 无 @layer 注入，`.ant-btn{display:inline-flex}` 会盖掉
  // @layer utilities 里的显隐类；DESIGN.md 不允许强制覆盖样式，故用断点 + 内联样式
  // （内联样式优先级高于类选择器）控制导航按钮显隐。断点与 Sider 的 992px 一致。
  const screens = Grid.useBreakpoint()
  const isDesktop = screens.lg ?? true

  const handleLogout = async () => {
    setLoggingOut(true)
    queryClient.clear()
    try {
      await logout()
    } catch {
      // redirect() throws NEXT_REDIRECT, which Next.js handles internally
    } finally {
      // 非重定向异常（网络/服务端错误）时也要复位，避免退出按钮永久置灰
      setLoggingOut(false)
    }
  }

  return (
    <Layout.Header
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: 64,
        padding: 0,
        background: token.colorBgContainer,
        lineHeight: 'normal',
      }}
    >
      {/* 移动端：打开抽屉导航；≥992px（antd lg）隐藏 */}
      <Button
        type="text"
        style={{ width: 64, height: 64, display: isDesktop ? "none" : "inline-flex" }}
        icon={<MenuOutlined />}
        onClick={onMenuClick}
        aria-label="打开导航菜单"
      />

      {/* 桌面端顶栏无左侧按钮，需给品牌标留出与内容区协调的左边距；移动端已有菜单按钮的 8px 间距 */}
      <div className="shrink-0 pl-0 min-[992px]:pl-5">
        <BrandMark />
      </div>

      {/* 桌面端：折叠/展开固定侧栏；<992px 隐藏 */}
      <Button
        type="text"
        style={{ width: 64, height: 64, display: isDesktop ? "inline-flex" : "none" }}
        icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
        onClick={toggleSidebar}
        title={collapsed ? '展开侧边栏' : '收起侧边栏'}
        aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
      />

      <div className="ml-auto flex shrink-0 items-center gap-1 pr-4">
        <TopNavSearch menus={menus} layout="header" enableShortcut />
        <ThemeSwitcher placement="bottomRight" />
        <TopNavNotifications placement="bottomRight" />
        <Divider type="vertical" style={{ marginInline: 4 }} />
        <Dropdown
          menu={{
            items: [
              { key: 'profile', label: '个人信息', icon: <IdcardOutlined /> },
              { key: 'change-password', label: '修改密码', icon: <KeyOutlined /> },
              { type: 'divider' as const },
              { key: 'logout', label: '退出登录', icon: <LogoutOutlined />, danger: true },
            ],
            onClick: (info) => {
              if (info.key === 'profile') router.push('/profile')
              if (info.key === 'change-password') router.push('/change-password')
              if (info.key === 'logout') void handleLogout()
            },
          }}
          placement="bottomRight"
        >
          <Button type="text" loading={loggingOut} style={{ height: 40, paddingInline: 6 }}>
            <span className="flex items-center gap-2">
              <UserAvatar size={26} name={userName} src={avatarUrl} />
              <span className="hidden md:inline">{userName}</span>
            </span>
          </Button>
        </Dropdown>
      </div>
    </Layout.Header>
  )
}