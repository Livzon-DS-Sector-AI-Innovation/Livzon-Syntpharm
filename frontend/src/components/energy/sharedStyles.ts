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
export const pillError   = statusPill('var(--sem-error)', 'var(--sem-error-bg)')
export const pillNeutral = statusPill('var(--sem-neutral)', 'var(--sem-neutral-bg)')
export const pillInfo    = statusPill('var(--sem-info)', 'var(--sem-info-bg)')
export const pillPurple  = statusPill('var(--brand-primary)', 'var(--brand-tint)')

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
export const linkDanger  = actionLink('var(--sem-error)')
export const linkPurple  = actionLink('var(--brand-primary)')
