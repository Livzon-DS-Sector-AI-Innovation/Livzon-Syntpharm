'use client'

import { useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Dropdown } from "antd"
import { useQueryClient } from "@tanstack/react-query"
import {
  LogoutOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  MenuFoldOutlined,
  KeyOutlined,
  HomeOutlined,
  IdcardOutlined,
} from "@ant-design/icons"
import { UserAvatar } from "@/components/common/UserAvatar"
import { ModuleIcon } from "@/components/Icons"
import { logout } from "@/actions/auth"
import type { ResolvedModule } from "@/lib/menu/resolve"
import { useSidebarStore } from "@/stores/sidebar"
import { BrandMark } from "./BrandMark"
import { MenuLockLabel } from "./MenuLockLabel"
import { TopNavSearch } from "./TopNavSearch"
import { TopNavNotifications } from "./TopNavNotifications"
import { TopNavModuleTabs } from "./TopNavModuleTabs"
import { ThemeSwitcher } from "./ThemeSwitcher"

interface TopNavProps {
  onMenuClick?: () => void
  /** 服务端下发的权限视图解析后的菜单树（由 AppShell 统一计算） */
  menus: ResolvedModule[]
  /** 当前登录用户（服务端下发） */
  userName: string
  avatarUrl?: string | null
}

export function TopNav({ onMenuClick, menus, userName, avatarUrl }: TopNavProps) {
  const pathname = usePathname()
  const router = useRouter()
  const queryClient = useQueryClient()
  const activeModule = pathname.split("/")[1] || "production"
  const [loggingOut, setLoggingOut] = useState(false)
  const { collapsed, toggle: toggleSidebar } = useSidebarStore()

  const handleLogout = async () => {
    setLoggingOut(true)
    queryClient.clear()
    try {
      await logout()
    } catch {
      // redirect() throws NEXT_REDIRECT, which Next.js handles internally
    }
  }

  return (
    <header className="relative z-30 shrink-0 bg-[var(--bg-surface)] shadow-[0_1px_0_var(--border-default)]">
      {/* 顶栏顶部 2px 丽珠蓝→丽珠红纤细品牌标识线 */}
      <div className="io-topbar-brand-ribbon" aria-hidden="true" />
      <div className="flex h-16 items-center px-4 md:px-5">
        {/* 移动端抽屉触发按钮 */}
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="打开导航菜单"
          className="mr-2 flex h-8 w-8 items-center justify-center rounded-[var(--radius-ctrl)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] md:hidden cursor-pointer"
        >
          <MenuOutlined style={{ fontSize: 16 }} />
        </button>

        {/* 智合 IntelliOne 极简红蓝品牌标识（下方含公司全称） */}
        <div className="mr-3 shrink-0 md:mr-5">
          <BrandMark />
        </div>

        {/* 移动端：当前模块下拉切换 */}
        <Dropdown
          trigger={["click"]}
          placement="bottomLeft"
          menu={{
            items: [
              {
                key: "home",
                label: <Link href="/home">首页</Link>,
                icon: <HomeOutlined className="w-4 h-4" />,
              },
              ...menus.map((mod) => ({
                key: mod.key,
                label: (
                  <Link href={mod.path} className={mod.noAccess ? "opacity-55" : undefined}>
                    {mod.noAccess ? <MenuLockLabel label={mod.label} /> : mod.label}
                  </Link>
                ),
                icon: <ModuleIcon name={mod.icon} className="w-4 h-4" />,
              })),
            ],
            selectedKeys: [activeModule],
          }}
        >
          <button
            type="button"
            className="ml-1 mr-auto flex h-8 items-center gap-1 rounded-[var(--radius-ctrl)] bg-[var(--brand-tint)] px-2.5 text-[13px] font-semibold text-[var(--brand-primary)] md:hidden"
          >
            <span className="max-w-[110px] truncate">
              {menus.find((m) => m.key === activeModule)?.label || "首页"}
            </span>
            <span className="text-[10px]">▾</span>
          </button>
        </Dropdown>

        {/* 桌面端模块平铺 Tab + 「更多」自适应收口 */}
        <TopNavModuleTabs menus={menus} activeModule={activeModule} />

        {/* 右侧工具区：侧栏折叠 + 搜索 + 外观三态切换 + 待办 + 用户 */}
        <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-3">
          <button
            type="button"
            onClick={toggleSidebar}
            className="hidden h-8 w-8 items-center justify-center rounded-[var(--radius-ctrl)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] md:flex cursor-pointer"
            title={collapsed ? "展开侧边栏" : "收起侧边栏"}
            aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
          >
            {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          </button>

          <TopNavSearch menus={menus} />

          <ThemeSwitcher />

          <TopNavNotifications />

          <span
            aria-hidden="true"
            className="mx-1.5 hidden h-4 w-px bg-[var(--border-default)] sm:inline-block"
          />

          <Dropdown
            menu={{
              items: [
                {
                  key: 'profile',
                  label: '个人信息',
                  icon: <IdcardOutlined />,
                },
                {
                  key: 'change-password',
                  label: '修改密码',
                  icon: <KeyOutlined />,
                },
                { type: 'divider' as const },
                {
                  key: 'logout',
                  label: '退出登录',
                  icon: <LogoutOutlined />,
                  danger: true,
                },
              ],
              onClick: (info) => {
                if (info.key === 'profile') router.push('/profile')
                if (info.key === 'change-password') router.push('/change-password')
                if (info.key === 'logout') handleLogout()
              },
            }}
            placement="bottomRight"
          >
            <button
              type="button"
              className="flex h-8 items-center gap-2 rounded-[var(--radius-ctrl)] px-1.5 transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
              disabled={loggingOut}
            >
              <UserAvatar size={26} name={userName} src={avatarUrl} />
              <span className="hidden text-[13px] font-medium text-[var(--text-primary)] md:inline">
                {userName}
              </span>
            </button>
          </Dropdown>
        </div>
      </div>
    </header>
  )
}
