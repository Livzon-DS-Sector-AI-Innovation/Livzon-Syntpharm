'use client'

import Link from 'next/link'

interface BrandMarkProps {
  /** 登录页等非链接场景可关闭 Link 包装 */
  asLink?: boolean
  /** 尺寸变体：compact = 顶栏与丽珠 logo 并排的小尺寸，nav = 默认导航态，hero = 品牌展示态 */
  size?: 'compact' | 'nav' | 'hero'
  /** 色彩变体：default = 跟随全站亮/暗模式，on-dark = 深色品牌背景反白态 */
  variant?: 'default' | 'on-dark'
}

/**
 * 智合 · IntelliOne 品牌徽标（矢量 SVG）。
 *
 * 配色取 DESIGN.md 品牌层：主色 `--brand-primary` + 深压层 `--brand-deep`，
 * 不再使用旧 logo 蓝红字面值；深色底走 `--brand-tint` 反白。
 */
export function IntelliOneLogoMark({
  size = 28,
  variant = 'default',
  className = '',
}: {
  size?: number
  variant?: 'default' | 'on-dark'
  className?: string
}) {
  const isOnDark = variant === 'on-dark'
  const primaryFill = isOnDark ? 'var(--brand-tint)' : 'var(--brand-primary)'
  const deepFill = isOnDark ? 'var(--brand-primary)' : 'var(--brand-deep)'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M6.7 5.5H9.8A3.2 3.2 0 0 1 13 8.7V20.2A2.8 2.8 0 0 0 15.8 23H27.3A3.2 3.2 0 0 1 30.5 26.2V29.3A3.2 3.2 0 0 1 27.3 32.5H10.5A7 7 0 0 1 3.5 25.5V8.7A3.2 3.2 0 0 1 6.7 5.5Z"
        fill={primaryFill}
        className="io-logo-blue"
      />
      <rect x="17" y="3.5" width="15.5" height="15.5" rx="4.8" fill={deepFill} className="io-logo-red" />
    </svg>
  )
}

/**
 * 智合 · IntelliOne 全站品牌识别组件。
 * 只保留「智合 IntelliOne」标识，不再拼接公司全称。
 */
export function BrandMark({ asLink = true, size = 'nav', variant = 'default' }: BrandMarkProps) {
  const isHero = size === 'hero'
  const isCompact = size === 'compact'
  const isOnDark = variant === 'on-dark'

  const content = (
    <span className={`inline-flex select-none items-center ${isCompact ? 'gap-1.5' : 'gap-2'}`}>
      <IntelliOneLogoMark size={isHero ? 40 : isCompact ? 22 : 30} variant={variant} />
      <span className={`inline-flex items-baseline ${isCompact ? 'gap-1.5' : 'gap-2'} leading-none`}>
        <span
          className={`font-bold tracking-tight ${
            isHero ? 'text-2xl' : isCompact ? 'text-sm' : 'text-base'
          } ${isOnDark ? 'text-white' : 'text-[var(--text-primary)]'}`}
        >
          智合
        </span>
        <span
          className={`font-semibold tracking-wide ${isHero ? 'text-base' : 'text-xs'} ${
            isOnDark ? 'text-white/75' : 'text-[var(--text-secondary)]'
          }`}
        >
          IntelliOne
        </span>
      </span>
    </span>
  )

  if (!asLink) {
    return <div className="inline-flex shrink-0 items-center">{content}</div>
  }

  return (
    <Link
      href="/home"
      aria-label="智合 IntelliOne - 返回首页"
      className="io-brand-link inline-flex shrink-0 items-center transition-opacity hover:opacity-90"
    >
      {content}
    </Link>
  )
}