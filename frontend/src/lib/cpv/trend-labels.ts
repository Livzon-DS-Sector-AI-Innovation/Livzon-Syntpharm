/**
 * 趋势图横轴的标签密度与点的视觉尺寸。
 *
 * 缩放后可见批次变少时，同样的像素宽度能容纳更多标签，
 * 这里按「每标签最小像素间距」计算，做到放大越深、批号越密。
 */

/**
 * 每个批号标签占用的横向像素预算（含间隙）。
 *
 * 7px 字号、75° 斜排时，一个完整批号横向只占约 12px，
 * 这里留 2px 空隙防粘连；绘图区 816px 宽时可放约 58 个标签。
 */
const LABEL_PIXEL_GAP = 14

/**
 * 在 [from, to] 的可见区间内，均匀取出一批需要标注的索引。
 *
 * @param from 可见区间起点（含）
 * @param to 可见区间终点（含）
 * @param plotWidth 绘图区像素宽
 * @returns 绝对下标集合，首尾一定包含
 */
export function visibleLabelIndexes(from: number, to: number, plotWidth: number): Set<number> {
  const total = to - from + 1
  if (total <= 0) return new Set()

  const budget = Math.max(2, Math.floor(plotWidth / LABEL_PIXEL_GAP))
  const count = Math.min(total, budget)
  const result = new Set<number>()

  if (count <= 1) {
    result.add(from)
    return result
  }
  for (let i = 0; i < count; i += 1) {
    result.add(from + Math.round((i * (total - 1)) / (count - 1)))
  }
  result.add(to)
  return result
}

/** 可见批次越少，点画得越大，放大后能看到更细的分布 */
export function dotRadius(visibleCount: number): number {
  if (visibleCount <= 20) return 5
  if (visibleCount <= 60) return 4.4
  return 3.6
}

/** 折线在缩放后保持 2px 左右，放大不会显得过粗 */
export function lineWidth(visibleCount: number): number {
  return visibleCount <= 60 ? 2.4 : 2.2
}

export const TREND_LABEL_FONT_SIZE = 9
