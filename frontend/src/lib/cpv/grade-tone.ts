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
    bar: 'linear-gradient(90deg,#2FA56B,#4CB783)',
    text: '#1E8E5A',
    badgeBg: '#E9F7EF',
    badgeText: '#1E8E5A',
  },
  良: {
    bar: 'linear-gradient(90deg,#7C72F0,#4F46C9)',
    text: '#4F46C9',
    badgeBg: '#F0EFFC',
    badgeText: '#4F46C9',
  },
  一般: {
    bar: 'linear-gradient(90deg,#E0C04A,#C9A227)',
    text: '#9A7B0A',
    badgeBg: '#FBF6DE',
    badgeText: '#9A7B0A',
  },
  需改进: {
    bar: 'linear-gradient(90deg,#F09A3E,#D97A0B)',
    text: '#D97A0B',
    badgeBg: '#FDF3E7',
    badgeText: '#D97A0B',
  },
  不足: {
    bar: 'linear-gradient(90deg,#F06A5E,#D64545)',
    text: '#D64545',
    badgeBg: '#FDECEA',
    badgeText: '#D64545',
  },
  不评级: {
    bar: 'transparent',
    text: '#9CA3AF',
    badgeBg: '#F3F4F6',
    badgeText: '#9CA3AF',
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
