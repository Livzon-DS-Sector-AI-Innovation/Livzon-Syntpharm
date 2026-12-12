'use client'

import type { ReactNode } from 'react'
import { Tag } from 'antd'
import type { StatusTone } from '@/lib/status'

export type { StatusTone }

export interface StatusBadgeProps {
  tone?: StatusTone
  children: ReactNode
  /** 兼容旧签名：antd Tag 无圆点形态，保留参数避免调用方改动 */
  hideDot?: boolean
  /** 兼容旧签名：antd Tag 无呼吸态，保留参数避免调用方改动 */
  pulse?: boolean
  className?: string
}

const TONE_COLOR: Record<Exclude<StatusTone, 'brand'>, string | undefined> = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  info: 'processing',
  neutral: undefined,
}

/**
 * 品牌强调态：走 Design Token 的 `--brand-primary`（= antd `colorPrimary` = `#0E7490`）。
 *
 * 不用 antd 预设 `blue`：预设蓝是 antd 默认蓝域，与智合主色不同源（DESIGN §3.4「brand = 主色」）。
 * 也不能直接把 CSS 变量交给 `color` 走默认 filled 变体——antd 会对非预设色做
 * `FastColor` 派生（见 antd `tag/hooks/useColor`），CSS 变量无法解析。
 * 因此 brand 走 `variant="solid"`：antd 只把该值写进 `backgroundColor`（内联），
 * 文字色由 `colorTextLightSolid` 提供，白字于主色 5.36:1（DESIGN §3.3 已实测）。
 */
const BRAND_TONE_COLOR = 'var(--brand-primary)'

/**
 * 全站统一状态徽标（Ant Design Tag 原生形态）。
 */
export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: StatusBadgeProps) {
  if (tone === 'brand') {
    return (
      <Tag color={BRAND_TONE_COLOR} variant="solid" className={className}>
        {children}
      </Tag>
    )
  }

  return (
    <Tag color={TONE_COLOR[tone]} className={className}>
      {children}
    </Tag>
  )
}