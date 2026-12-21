'use client'

import { Button, Dropdown, Segmented } from 'antd'
import type { DropdownProps, MenuProps } from 'antd'
import { BulbFilled, BulbOutlined, DesktopOutlined } from '@ant-design/icons'
import { useThemeMode } from '@/stores/theme'
import type { ThemeMode } from '@/lib/theme-tokens'

const MODE_OPTIONS: Array<{ key: ThemeMode; label: string; icon: React.ReactNode }> = [
  { key: 'light', label: '浅色模式', icon: <BulbOutlined /> },
  { key: 'dark', label: '深色模式', icon: <BulbFilled /> },
  { key: 'system', label: '跟随系统', icon: <DesktopOutlined /> },
]

interface ThemeSwitcherProps {
  /** dropdown = 图标下拉菜单；segmented = 三态直切 */
  variant?: 'dropdown' | 'segmented'
  /** 兼容旧签名：antd 原生控件不区分底色场景 */
  tone?: 'default' | 'on-dark'
  /** 下拉弹出方向 */
  placement?: DropdownProps['placement']
}

/**
 * 全站三态外观切换器（浅色 / 深色 / 跟随系统）。
 */
export function ThemeSwitcher({
  variant = 'dropdown',
  placement = 'bottomRight',
}: ThemeSwitcherProps) {
  const { mode, isDark, setMode } = useThemeMode()

  if (variant === 'segmented') {
    return (
      <Segmented
        aria-label="外观模式"
        value={mode}
        onChange={(value) => setMode(value as ThemeMode)}
        options={MODE_OPTIONS.map((opt) => ({
          value: opt.key,
          label: opt.label,
          icon: opt.icon,
        }))}
      />
    )
  }

  const menuItems: MenuProps['items'] = MODE_OPTIONS.map((opt) => ({
    key: opt.key,
    icon: opt.icon,
    label: opt.label,
  }))

  const activeLabel = MODE_OPTIONS.find((o) => o.key === mode)?.label ?? '外观模式'

  return (
    <Dropdown
      trigger={['click']}
      placement={placement}
      menu={{
        items: menuItems,
        selectedKeys: [mode],
        onClick: ({ key }) => setMode(key as ThemeMode),
      }}
    >
      <Button
        type="text"
        aria-label={`切换外观模式（当前：${activeLabel}）`}
        title={`外观：${activeLabel}`}
        icon={isDark ? <BulbFilled /> : <BulbOutlined />}
      />
    </Dropdown>
  )
}