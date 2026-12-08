'use client'

import { Dropdown } from 'antd'
import type { MenuProps } from 'antd'
import { CheckOutlined } from '@ant-design/icons'
import { useThemeMode } from '@/stores/theme'
import type { ThemeMode } from '@/lib/theme-tokens'

function SunIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  )
}

function MoonIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  )
}

function SystemIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  )
}

const MODE_OPTIONS: Array<{ key: ThemeMode; label: string; icon: React.ReactNode }> = [
  { key: 'light', label: '浅色模式', icon: <SunIcon className="w-[15px] h-[15px]" /> },
  { key: 'dark', label: '深色模式', icon: <MoonIcon className="w-[15px] h-[15px]" /> },
  { key: 'system', label: '跟随系统', icon: <SystemIcon className="w-[15px] h-[15px]" /> },
]

interface ThemeSwitcherProps {
  /** dropdown = 顶栏图标下拉菜单；segmented = 三态直切胶囊（适合登录页或设置页） */
  variant?: 'dropdown' | 'segmented'
  /** 色彩场景：default = 浅/暗常规表面；on-dark = 深蓝品牌顶栏反白态 */
  tone?: 'default' | 'on-dark'
}

/**
 * 全站三态外观切换器（浅色 / 深色 / 跟随系统）
 */
export function ThemeSwitcher({ variant = 'dropdown', tone = 'default' }: ThemeSwitcherProps) {
  const { mode, isDark, setMode } = useThemeMode()

  if (variant === 'segmented') {
    return (
      <div
        role="radiogroup"
        aria-label="外观模式"
        className="inline-flex items-center gap-0.5 rounded-[var(--radius-ctrl)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5"
      >
        {MODE_OPTIONS.map((opt) => {
          const active = mode === opt.key
          return (
            <button
              key={opt.key}
              type="button"
              role="radio"
              aria-checked={active}
              title={opt.label}
              onClick={() => setMode(opt.key)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2 text-[12px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--bg-surface)] text-[var(--brand-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {opt.icon}
              <span className="hidden sm:inline">{opt.label.replace('模式', '')}</span>
            </button>
          )
        })}
      </div>
    )
  }

  const menuItems: MenuProps['items'] = MODE_OPTIONS.map((opt) => ({
    key: opt.key,
    label: (
      <span className="flex min-w-[116px] items-center justify-between gap-3 py-0.5">
        <span className="inline-flex items-center gap-2 text-[13px]">
          <span className={mode === opt.key ? 'text-[var(--brand-primary)]' : 'text-[var(--text-secondary)]'}>
            {opt.icon}
          </span>
          <span className={mode === opt.key ? 'font-medium text-[var(--brand-primary)]' : 'text-[var(--text-primary)]'}>
            {opt.label}
          </span>
        </span>
        {mode === opt.key && <CheckOutlined className="text-[11px] text-[var(--brand-primary)]" />}
      </span>
    ),
  }))

  const activeLabel = MODE_OPTIONS.find((o) => o.key === mode)?.label ?? '外观模式'

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      menu={{
        items: menuItems,
        selectedKeys: [mode],
        onClick: ({ key }) => setMode(key as ThemeMode),
      }}
    >
      <button
        type="button"
        aria-label={`切换外观模式（当前：${activeLabel}）`}
        title={`外观：${activeLabel}`}
        className={`flex h-8 w-8 items-center justify-center rounded-[var(--radius-ctrl)] transition-colors cursor-pointer ${
          tone === 'on-dark'
            ? 'text-white/80 hover:bg-white/12 hover:text-white'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        {mode === 'system' ? (
          isDark ? <MoonIcon className="w-[16px] h-[16px]" /> : <SunIcon className="w-[16px] h-[16px]" />
        ) : isDark ? (
          <MoonIcon className="w-[16px] h-[16px]" />
        ) : (
          <SunIcon className="w-[16px] h-[16px]" />
        )}
      </button>
    </Dropdown>
  )
}
