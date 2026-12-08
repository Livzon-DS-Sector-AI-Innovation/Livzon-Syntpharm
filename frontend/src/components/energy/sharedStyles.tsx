import type { CSSProperties } from 'react'

export function statusPill(bg: string, fg: string): CSSProperties {
  return {
    display: 'inline-block',
    padding: '0 8px',
    borderRadius: 5,
    background: bg,
    color: fg,
    fontSize: 12,
    fontWeight: 500,
    lineHeight: '22px',
  }
}

export const pillSuccess: CSSProperties = statusPill('var(--sem-success-bg)', 'var(--sem-success)')
export const pillWarning: CSSProperties = statusPill('var(--sem-warning-bg)', 'var(--sem-warning)')
export const pillError: CSSProperties = statusPill('var(--sem-error-bg)', 'var(--sem-error)')
export const pillNeutral: CSSProperties = statusPill('var(--sem-neutral-bg)', 'var(--sem-neutral)')
export const pillPurple: CSSProperties = statusPill('var(--brand-tint)', 'var(--brand-primary)')
export const pillInfo: CSSProperties = statusPill('var(--sem-info-bg)', 'var(--sem-info)')

export const actionLink: CSSProperties = {
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 500,
  userSelect: 'none',
}
export const linkPrimary: CSSProperties = { ...actionLink, color: 'var(--brand-primary)' }
export const linkDanger: CSSProperties = { ...actionLink, color: 'var(--sem-error)' }
export const linkPurple: CSSProperties = { ...actionLink, color: 'var(--brand-primary)' }
