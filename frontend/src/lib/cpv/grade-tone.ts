/**
 * 过程能力评级的统一配色与阈值。
 *
 * 详情页速览与 CQA 分析页共用，避免两处色值漂移。
 */

export interface GradeTone {
  /** 能力条渐变 */
  bar: string
  /** 数值文字色 */
  text: string
  /** 徽章背景 */
  badgeBg: string
  /** 徽章文字色 */
  badgeText: string
}

export const GRADE_TONE: Record<string, GradeTone> = {
  优: {
    bar: 'linear-gradient(90deg,var(--ok-600),var(--ok-600))',
    text: 'var(--ok-600)',
    badgeBg: 'var(--ok-50)',
    badgeText: 'var(--ok-600)',
  },
  良: {
    bar: 'linear-gradient(90deg,var(--brand-hover),var(--brand-primary))',
    text: 'var(--brand-primary)',
    badgeBg: 'var(--brand-tint)',
    badgeText: 'var(--brand-primary)',
  },
  一般: {
    bar: 'linear-gradient(90deg,var(--warn-600),var(--warn-600))',
    text: 'var(--warn-600)',
    badgeBg: 'var(--sem-warning-bg)',
    badgeText: 'var(--warn-600)',
  },
  需改进: {
    bar: 'linear-gradient(90deg,var(--warn-600),var(--warn-600))',
    text: 'var(--warn-600)',
    badgeBg: 'var(--sem-warning-bg)',
    badgeText: 'var(--warn-600)',
  },
  不足: {
    bar: 'linear-gradient(90deg,var(--red),var(--red))',
    text: 'var(--red)',
    badgeBg: 'var(--red-bg)',
    badgeText: 'var(--red)',
  },
  不评级: {
    bar: 'transparent',
    text: 'var(--text-tertiary)',
    badgeBg: 'var(--border-subtle)',
    badgeText: 'var(--text-tertiary)',
  },
}

/** 能力条按 Cpk / 2.0 换算，超 2.0 满格 */
export const CPK_FULL_SCALE = 2.0

export function cpkBarWidth(cpk: number | null): string {
  if (cpk === null || Number.isNaN(cpk)) return '2%'
  const ratio = Math.min(Math.max(cpk / CPK_FULL_SCALE, 0.02), 1)
  return `${(ratio * 100).toFixed(1)}%`
}

export function toneOf(grade: string | null | undefined): GradeTone {
  return GRADE_TONE[grade ?? '不评级'] ?? GRADE_TONE['不评级']
}
