'use client'

import Link from 'next/link'

interface BrandMarkProps {
  /** 是否在移动端也显示公司全称（登录页用 true，顶栏按空间自适应） */
  showCorpOnMobile?: boolean
  /** 登录页等非链接场景可关闭 Link 包装 */
  asLink?: boolean
  /** 尺寸变体：nav = 顶栏紧凑态，hero = 登录页品牌展示态 */
  size?: 'nav' | 'hero'
  /** 色彩变体：default = 跟随全站亮/暗模式，on-dark = 深蓝/深色品牌背景反白态 */
  variant?: 'default' | 'on-dark'
}

/**
 * 智合 · IntelliOne 极简红蓝几何徽标（矢量 SVG）
 *
 * 视觉意象：仅由两块纯色几何形构成（丽珠蓝 L 形基底 × 丽珠红核心节点），
 * 沿 45° 对角轴完全对称，兼具「丽珠 L」「聚合成一」「智核驱动」品牌识别度，
 * 在 26px 顶栏与 40px 登录页尺寸下均保持极致简洁与锐利。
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
  const blueFill = isOnDark ? '#4AA8FF' : 'var(--brand-primary)'
  const redFill = isOnDark ? '#FF5260' : 'var(--brand-crimson)'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* 丽珠蓝主体：对称圆角 L 形承托基底 */}
      <path
        d="M6.7 5.5H9.8A3.2 3.2 0 0 1 13 8.7V20.2A2.8 2.8 0 0 0 15.8 23H27.3A3.2 3.2 0 0 1 30.5 26.2V29.3A3.2 3.2 0 0 1 27.3 32.5H10.5A7 7 0 0 1 3.5 25.5V8.7A3.2 3.2 0 0 1 6.7 5.5Z"
        fill={blueFill}
      />

      {/* 丽珠红核心：右上圆角方块，与蓝色基底形成 4px 均等负空间呼应 */}
      <rect
        x="17"
        y="3.5"
        width="15.5"
        height="15.5"
        rx="4.8"
        fill={redFill}
      />
    </svg>
  )
}

/**
 * 智合 · IntelliOne 全站品牌识别组件
 *
 * 布局规范：
 * - 上方：智合极简红蓝徽标 + 「智合」中文主标 + 「IntelliOne」红蓝英文标识
 * - 正下方：「珠海保税区丽珠合成制药有限公司」公司全称
 */
export function BrandMark({
  showCorpOnMobile = false,
  asLink = true,
  size = 'nav',
  variant = 'default',
}: BrandMarkProps) {
  const isHero = size === 'hero'
  const isOnDark = variant === 'on-dark'

  const content = (
    <span className="inline-flex flex-col items-start justify-center select-none">
      {/* 上排：图标 + 智合 + IntelliOne */}
      <span className={`inline-flex items-center ${isHero ? 'gap-3' : 'gap-2.5'}`}>
        <IntelliOneLogoMark size={isHero ? 40 : 30} variant={variant} />
        <span className="inline-flex items-baseline gap-2 leading-none">
          <span
            className={`font-bold tracking-tight ${
              isHero ? 'text-[23px]' : 'text-[16px]'
            } ${isOnDark ? 'text-white' : 'text-[var(--text-primary)]'}`}
          >
            智合
          </span>
          <span
            className={`font-semibold tracking-[0.02em] ${
              isHero ? 'text-[15px]' : 'text-[12.5px]'
            }`}
          >
            <span className={isOnDark ? 'text-[#7FC2FA]' : 'text-[var(--brand-primary)]'}>
              Intelli
            </span>
            <span className={isOnDark ? 'text-[#FF7882]' : 'text-[var(--brand-crimson)]'}>
              One
            </span>
          </span>
        </span>
      </span>

      {/* 下排：公司全称位于 Logo 正下方 */}
      <span
        className={`whitespace-nowrap leading-none tracking-[0.01em] ${
          isHero
            ? 'mt-2 text-[12.5px] font-medium'
            : 'mt-[4px] text-[10px] font-medium'
        } ${
          isOnDark ? 'text-white/75' : 'text-[var(--text-tertiary)]'
        } ${showCorpOnMobile ? 'block' : 'hidden sm:block'}`}
      >
        珠海保税区丽珠合成制药有限公司
      </span>
    </span>
  )

  if (!asLink) {
    return <div className="inline-flex items-center shrink-0">{content}</div>
  }

  return (
    <Link
      href="/home"
      aria-label="智合 IntelliOne - 返回首页"
      className="inline-flex items-center shrink-0 rounded-[var(--radius-ctrl)] py-0.5 transition-opacity hover:opacity-85"
    >
      {content}
    </Link>
  )
}
