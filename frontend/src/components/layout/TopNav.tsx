'use client'

import { useState } from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Button, Divider, Dropdown, Grid, Layout, theme } from "antd"
import { useQueryClient } from "@tanstack/react-query"
import {
  IdcardOutlined,
  KeyOutlined,
  LogoutOutlined,
  MenuOutlined,
} from "@ant-design/icons"
import { logout } from "@/actions/auth"
import { UserAvatar } from "@/components/common/UserAvatar"
import type { ResolvedModule } from "@/lib/menu/resolve"
import { BrandMark } from "./BrandMark"
import { ThemeSwitcher } from "./ThemeSwitcher"
import { TopNavNotifications } from "./TopNavNotifications"
import { TopNavSearch } from "./TopNavSearch"

/**
 * 一期只保证浅色（frontend/DESIGN.md §11）：顶栏不暴露主题切换入口。
 * 三态基建（stores/theme、防闪脚本、AntdCssVarBridge）全部保留，
 * 二期满足深色准入条件后把这里改回 true 即可恢复入口，不需要改组件。
 */
const SHOW_THEME_SWITCHER = false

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
        // 顶栏与下方区域之间用浅灰细线区分（不加重阴影）
        borderBottom: `1px solid ${token.colorBorderSecondary}`,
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

      {/*
        顶栏品牌区（frontend/DESIGN.md §8.0）：左端为丽珠官方 logo 原样 + 公司名一行，右侧 1px 分隔后接智合标识。
        移动端（<992px）只保留丽珠 logo，避免与汉堡按钮、搜索、用户信息抢宽度。
      */}
      <div className="flex shrink-0 items-center gap-3 pl-0 min-[992px]:pl-5">
        {/* 官方 logo 纵向居中占左侧；纵向 flex 默认 stretch 会把图片拉宽，故 self-center + object-contain 保持原始比例 */}
        <Image
          src="/brand/livzon-logo-official-crop.png"
          alt="丽珠医药 LIVZON"
          width={190}
          height={90}
          priority
          className="h-7 w-auto self-center object-contain min-[992px]:h-8"
        />
        <span aria-hidden className="hidden h-6 w-px bg-[var(--border-default)] min-[992px]:block" />
        {/* 右侧两行：上为智合标识，下为公司名 */}
        <div className="hidden min-[992px]:flex flex-col justify-center gap-0.5">
          <BrandMark size="compact" />
          <span className="hidden whitespace-nowrap text-xs text-[var(--text-secondary)] min-[1200px]:block">
            珠海保税区丽珠合成制药有限公司
          </span>
        </div>
      </div>

      {/* 桌面端折叠/展开入口已移至侧栏右缘的悬浮把手（Sidebar），顶栏只保留移动端汉堡按钮 */}

      <div className="ml-auto flex shrink-0 items-center gap-1 pr-4">
        <TopNavSearch menus={menus} layout="header" enableShortcut />
        {SHOW_THEME_SWITCHER && <ThemeSwitcher placement="bottomRight" />}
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