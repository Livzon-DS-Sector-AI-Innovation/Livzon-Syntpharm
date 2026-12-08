import type React from 'react'

export const statusPill = (color: string, bg: string): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '2px 9px',
  borderRadius: 5,
  fontSize: 12,
  fontWeight: 500,
  lineHeight: '20px',
  color,
  background: bg,
})

export const pillSuccess = statusPill('var(--sem-success)', 'var(--sem-success-bg)')
export const pillWarning = statusPill('var(--sem-warning)', 'var(--sem-warning-bg)')
export const pillError = statusPill('var(--sem-error)', 'var(--sem-error-bg)')
export const pillNeutral = statusPill('var(--sem-neutral)', 'var(--sem-neutral-bg)')
export const pillInfo = statusPill('var(--sem-info)', 'var(--sem-info-bg)')
export const pillPurple = statusPill('var(--brand-primary)', 'var(--brand-tint)')
export const pillDefault = statusPill('var(--text-tertiary)', 'var(--bg-subtle)')

export const actionLink = (color: string): React.CSSProperties => ({
  color,
  fontSize: 13,
  fontWeight: 500,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  background: 'transparent',
  border: 'none',
  padding: 0,
  lineHeight: '22px',
})

export const linkPrimary = actionLink('var(--brand-primary)')
export const linkDanger = actionLink('var(--sem-error)')
export const linkSuccess = actionLink('var(--sem-success)')
export const linkMuted = actionLink('var(--text-secondary)')
export const linkPurple = actionLink('var(--brand-primary)')
export const linkWarning = actionLink('var(--sem-warning)')

export const pillTab = (active: boolean): React.CSSProperties => ({
  padding: '4px 14px',
  fontSize: 13,
  fontWeight: 500,
  lineHeight: '22px',
  color: active ? '#ffffff' : 'var(--text-secondary)',
  background: active ? 'var(--brand-primary)' : 'transparent',
  border: active ? '1px solid var(--brand-primary)' : '1px solid var(--border-control)',
  borderRadius: 9999,
  cursor: 'pointer',
  fontFamily: 'inherit',
})

export const tableCard: React.CSSProperties = {
  background: 'var(--bg-surface)',
  borderRadius: 12,
  border: '1px solid var(--border-default)',
  padding: '4px 20px 20px',
  boxShadow: 'var(--shadow-panel)',
}

export const monoFont: React.CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 13,
  color: 'var(--text-secondary)',
  letterSpacing: -0.2,
}

/** 安全模块双模式设计令牌（全模块 32 页共享） */
export const T = {
  primary: 'var(--brand-primary)',
  ink: 'var(--text-primary)',
  charcoal: 'var(--text-primary)',
  slate: 'var(--text-secondary)',
  steel: 'var(--text-secondary)',
  muted: 'var(--text-tertiary)',
  canvas: 'var(--bg-surface)',
  surface: 'var(--bg-subtle)',
  hairline: 'var(--border-default)',
  hairlineSoft: 'var(--border-subtle)',
  cardTintLavender: 'var(--brand-tint)',
  error: 'var(--sem-error)',
  warning: 'var(--sem-warning)',
  success: 'var(--sem-success)',
  peach: 'var(--sem-warning-bg)',
  rose: 'var(--sem-error-bg)',
  mint: 'var(--sem-success-bg)',
  lavender: 'var(--brand-tint)',
  sky: 'var(--sem-info-bg)',
  yellow: 'var(--sem-warning-bg)',
  yellowBold: 'var(--sem-warning-bg)',
  gray: 'var(--bg-subtle)',
} as const
