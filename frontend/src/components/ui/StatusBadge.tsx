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

const TONE_COLOR: Record<StatusTone, string | undefined> = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  info: 'processing',
  brand: 'blue',
  neutral: undefined,
}

/**
 * 全站统一状态徽标（Ant Design Tag 原生形态）。
 */
export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: StatusBadgeProps) {
  return (
    <Tag color={TONE_COLOR[tone]} className={className}>
      {children}
    </Tag>
  )
}