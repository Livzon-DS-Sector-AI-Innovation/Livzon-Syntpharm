'use client'

import { useEffect, useRef } from 'react'

export interface AnimatedNumberProps {
  /** 目标数值 */
  value: number
  /** 动画时长（毫秒），默认 380ms 保持干练不拖沓 */
  duration?: number
  /** 保留小数位数（默认自动跟随传入值精度） */
  decimals?: number
  /** 是否开启千分位分隔 */
  useGrouping?: boolean
  className?: string
}

function inferDecimals(val: number): number {
  if (!Number.isFinite(val) || Number.isInteger(val)) return 0
  const str = String(val)
  const dot = str.indexOf('.')
  if (dot < 0) return 0
  return Math.min(str.length - dot - 1, 4)
}

function formatNumber(val: number, decimals: number, useGrouping: boolean): string {
  if (!Number.isFinite(val)) return '0'
  if (decimals === 0) {
    const rounded = Math.round(val)
    return useGrouping ? rounded.toLocaleString('zh-CN') : String(rounded)
  }
  return useGrouping
    ? val.toLocaleString('zh-CN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : val.toFixed(decimals)
}

/**
 * 轻量 60fps 数字平滑过渡组件：
 * - 首屏 SSR 直接输出目标终值，零水合闪烁
 * - 客户端直接通过 rAF 更新节点文本，避免逐帧 React 重渲染，完全兼容 React Compiler
 * - 自动尊重系统 prefers-reduced-motion 无障碍设置
 */
export function AnimatedNumber({
  value,
  duration = 380,
  decimals,
  useGrouping = false,
  className = '',
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement>(null)
  const prevValueRef = useRef<number | null>(null)

  const resolvedDecimals = decimals ?? inferDecimals(value)
  const finalFormatted = formatNumber(value, resolvedDecimals, useGrouping)

  useEffect(() => {
    const el = spanRef.current
    if (!el) return

    const prev = prevValueRef.current
    prevValueRef.current = value

    if (!Number.isFinite(value)) {
      el.textContent = finalFormatted
      return
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    // 首帧不做补间：SSR 已输出终值，回退到 25% 再涨上去反而制造闪烁
    const from = prev === null ? value : prev
    if (reducedMotion || duration <= 0 || from === value) {
      el.textContent = finalFormatted
      return
    }

    let rafId = 0
    const startTime = performance.now()

    const tick = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1)
      // ease-out cubic：起步利落、收尾柔和
      const eased = 1 - Math.pow(1 - progress, 3)
      const current = from + (value - from) * eased
      el.textContent =
        progress >= 1
          ? finalFormatted
          : formatNumber(current, resolvedDecimals, useGrouping)
      if (progress < 1) {
        rafId = requestAnimationFrame(tick)
      }
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [value, duration, resolvedDecimals, useGrouping, finalFormatted])

  return (
    <span
      ref={spanRef}
      aria-label={finalFormatted}
      className={`tabular-nums ${className}`}
    >
      {finalFormatted}
    </span>
  )
}
