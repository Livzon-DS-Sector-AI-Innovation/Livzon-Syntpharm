'use client'

import { useCallback, useState } from 'react'

interface ZoomWindow {
  /** 可见区间起点（points 数组下标） */
  start: number
  /** 可见区间长度 */
  visible: number
}

export interface TrendZoom {
  start: number
  visible: number
  end: number
  zoomLevel: number
  isZoomed: boolean
  /** 以 ratio（0~1，鼠标在绘图区的横向比例）为锚点缩放，factor > 1 放大 */
  zoomAt: (ratio: number, factor: number) => void
  /** 按比例平移，正数表示向后（右侧）移动 */
  panByRatio: (deltaRatio: number) => void
  reset: () => void
}

/**
 * 趋势图横轴缩放/平移窗口。
 *
 * 只维护「可见批次的区间」，纵轴 domain 与参考线保持全局计算，
 * 这样缩放时纵向不会跳动，批号密度由调用方按可见条数重新分配。
 */
export function useTrendZoom(total: number, minVisible = 8): TrendZoom {
  const [window, setWindow] = useState<ZoomWindow>({ start: 0, visible: total })

  // 切换考察项/参数导致点数变化时回到全览。
  // 用渲染期比较而不是 effect：避免提交阶段同步 setState 引发的级联渲染。
  const [lastTotal, setLastTotal] = useState(total)
  if (total !== lastTotal) {
    setLastTotal(total)
    setWindow({ start: 0, visible: total })
  }

  const clamp = useCallback(
    (next: ZoomWindow): ZoomWindow => {
      const visible = Math.max(Math.min(minVisible, total), Math.min(total, Math.round(next.visible)))
      const start = Math.max(0, Math.min(total - visible, Math.round(next.start)))
      return { start, visible }
    },
    [total, minVisible],
  )

  const zoomAt = useCallback(
    (ratio: number, factor: number) => {
      setWindow((prev) => {
        const nextVisible = Math.max(Math.min(minVisible, total), Math.min(total, prev.visible * factor))
        const anchor = prev.start + prev.visible * ratio
        return clamp({ start: anchor - nextVisible * ratio, visible: nextVisible })
      })
    },
    [clamp, total, minVisible],
  )

  const panByRatio = useCallback(
    (deltaRatio: number) => {
      setWindow((prev) => clamp({ start: prev.start + prev.visible * deltaRatio, visible: prev.visible }))
    },
    [clamp],
  )

  const reset = useCallback(() => setWindow({ start: 0, visible: total }), [total])

  return {
    start: window.start,
    visible: window.visible,
    end: Math.min(total - 1, window.start + window.visible - 1),
    zoomLevel: window.visible > 0 ? total / window.visible : 1,
    isZoomed: window.visible < total,
    zoomAt,
    panByRatio,
    reset,
  }
}
