'use client'

import { queryKeys } from '@/lib/query/keys'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { deleteQcStandardAction } from '@/actions/qc-report'
import { fetchStandardDeleteImpact } from '@/lib/api/client/qc-report'
import { formatError } from '@/lib/errors'

interface QcStandardDeleteDialogProps {
  standardId: string
  code: string
  onClose: () => void
  onDeleted: (result: { code: string; detached: number }) => void
}

/**
 * 删除标准前的确认弹窗。
 *
 * 先取影响面（限值数、CQA 数、批次、在用品种），把连带影响说清楚；
 * 有批次或属于唯一标准时不允许删除，只看原因。
 */
export function QcStandardDeleteDialog({ standardId, code, onClose, onDeleted }: QcStandardDeleteDialogProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const impactQuery = useQuery({
    queryKey: queryKeys.qcStandardDeleteImpact(standardId),
    queryFn: () => fetchStandardDeleteImpact(standardId),
    staleTime: 0,
    retry: false,
  })
  const impact = impactQuery.data
  const loading = impactQuery.isPending
  const loadError = impactQuery.isError ? formatError(impactQuery.error, '暂时无法获取影响范围，请稍后重试') : null

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const canDelete = Boolean(impact?.can_delete) && !busy
  const boundCount = impact?.bound_product_count ?? 0
  const hasCqaRelation = (impact?.cqa_item_count ?? 0) > 0 || boundCount > 0

  async function confirm() {
    if (!canDelete) return
    setBusy(true)
    setError(null)
    try {
      await deleteQcStandardAction(standardId)
      onDeleted({ code, detached: boundCount })
      onClose()
    } catch (err) {
      console.error(err)
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <div className="w-[min(520px,96vw)] rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[15px] font-extrabold text-[var(--text-primary)]">删除标准 {code}</h3>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">删除前请确认以下影响</p>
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

        <div className="mt-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
          {loading ? (
            <p className="text-[11.5px] text-[var(--text-tertiary)]">正在统计影响范围…</p>
          ) : loadError ? (
            <p className="text-[11.5px] text-[var(--red)]">{loadError}</p>
          ) : impact ? (
            <div className="space-y-1.5">
              <Row label="限值" value={`${impact.limit_count} 项`} />
              <Row label="纳入 CQA" value={`${impact.cqa_item_count} 项`} />
              <Row label="关联批次" value={`${impact.batch_count} 个`} />
              <div className="flex items-start gap-2 text-[12.5px]">
                <span className="w-[72px] flex-none text-[var(--text-tertiary)]">正在使用</span>
                <span className="min-w-0 flex-1 break-words text-[var(--text-primary)]">
                  {boundCount > 0
                    ? `${boundCount} 个品种${
                        impact.bound_product_names.length > 0
                          ? `（${impact.bound_product_names.join('、')}${boundCount > impact.bound_product_names.length ? ' 等' : ''}）`
                          : ''
                      }`
                    : '暂无'}
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {hasCqaRelation && (
          <div className="mt-3 rounded-lg border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--warn-600)]">
            删除后，该标准关联 CQA 模块下有关配置会一并移除
          </div>
        )}

        {(impact?.batch_count ?? 0) > 0 && (
          <div className="mt-2 rounded-lg border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--warn-600)]">
            该标准下在库批次会一并删除
          </div>
        )}

        {impact && !impact.can_delete && impact.blocked_reasons.length > 0 && (
          <div className="mt-3 rounded-lg border border-[var(--red-border)] bg-[var(--red-bg)] px-3 py-2">
            {impact.blocked_reasons.map((reason) => (
              <p key={reason} className="text-[11.5px] leading-relaxed text-[var(--red)]">
                {reason}
              </p>
            ))}
          </div>
        )}

        {error ? <ErrorAlert error={error} className="mt-3" /> : null}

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
            className={`rounded-lg px-3.5 py-1.5 text-[12.5px] font-bold !text-white ${
              canDelete ? 'cursor-pointer' : 'cursor-not-allowed bg-gray-300'
            }`}
            style={canDelete ? { background: 'linear-gradient(135deg,var(--red),var(--red))', color: 'var(--brand-on-primary)' } : undefined}
          >
            {busy ? '删除中…' : '确认删除'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 text-[12.5px]">
      <span className="w-[72px] flex-none text-[var(--text-tertiary)]">{label}</span>
      <span className="text-[var(--text-primary)]">{value}</span>
    </div>
  )
}
