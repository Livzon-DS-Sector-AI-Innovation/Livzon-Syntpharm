'use client'

import { useEffect, useState } from 'react'
import { fetchProductDeleteImpact } from '@/lib/api/client/qc-report'
import type { QcProductDeleteImpact } from '@/types/qc-report'

interface Props {
  productId: string
  name: string
  onClose: () => void
  onConfirm: () => Promise<void>
}

/**
 * 删除品种前的确认框：先把影响面算清楚再让人点确认。
 * 影响面取不到时不允许盲删。
 */
export function QcProductDeleteDialog({ productId, name, onClose, onConfirm }: Props) {
  const [impact, setImpact] = useState<QcProductDeleteImpact | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const data = await fetchProductDeleteImpact(productId)
        if (alive) setImpact(data)
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : '无法获取影响范围，请稍后重试')
      }
    })()
    return () => {
      alive = false
    }
  }, [productId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const canDelete = impact !== null && impact.can_delete && !busy

  async function confirm() {
    if (!canDelete) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-[var(--text-primary)]/30"
        aria-hidden
        onClick={() => {
          if (!busy) onClose()
        }}
      />
      <section
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-[460px] rounded-xl bg-white px-5 py-5 shadow-[0_16px_40px_rgba(26,26,26,0.18)]"
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[15px] font-bold text-[var(--text-primary)]">删除品种 {name}</h3>
            <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)]">删除前请确认以下影响</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] disabled:cursor-not-allowed"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="mt-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3 text-[12.5px] leading-relaxed">
          {impact === null && !error && (
            <p className="text-[var(--text-secondary)]">正在统计影响范围…</p>
          )}
          {impact !== null && (
            <div className="space-y-1.5">
              <Row
                label="检验标准"
                value={
                  impact.standard_codes.length > 0
                    ? `${impact.standard_codes.length} 个（${impact.standard_codes.join('、')}）`
                    : '无'
                }
              />
              <Row label="检验批次" value={`${impact.batch_count} 个`} />
              <Row label="纳入 CQA" value={`${impact.cqa_item_count} 项`} />
              <Row
                label="CPV 已建档"
                value={
                  impact.bound_cpv_names.length > 0
                    ? `${impact.bound_cpv_names.length} 个（${impact.bound_cpv_names.join('、')}）`
                    : '无'
                }
              />
            </div>
          )}
          {error && <p className="text-[var(--red)]">{error}</p>}
        </div>

        {impact !== null && impact.warnings.length > 0 && (
          <div className="mt-2 rounded-lg border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3.5 py-2.5">
            <p className="text-[11.5px] font-semibold text-[var(--warn-600)]">删除后：</p>
            <ul className="mt-1 space-y-0.5">
              {impact.warnings.map((item) => (
                <li key={item} className="text-[11.5px] leading-relaxed text-[var(--warn-600)]">
                  · {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="cursor-pointer rounded-lg border border-[var(--border-default)] bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--text-secondary)] disabled:cursor-not-allowed"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={!canDelete}
            className="cursor-pointer rounded-lg bg-[var(--red)] px-3.5 py-1.5 text-[12.5px] font-bold !text-white disabled:cursor-not-allowed disabled:bg-gray-300"
          >
            {busy ? '删除中…' : '确认删除'}
          </button>
        </div>
      </section>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <span className="w-[72px] flex-none text-[var(--text-tertiary)]">{label}</span>
      <span className="min-w-0 flex-1 break-words text-[var(--text-primary)]">{value}</span>
    </div>
  )
}
