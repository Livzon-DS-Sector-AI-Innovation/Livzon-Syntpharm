'use client'

import { formatError } from '@/lib/errors'
import { useRef, useState } from 'react'
import { importQcBatchesAction } from '@/actions/qc-report'
import type { QcBatchImportResult } from '@/types/qc-report'
import { QC_LEVEL_STYLE } from '@/types/qc-report'

interface Props {
  open: boolean
  productId: string
  /** 当前页签的标准：导入的批次落到该标准下 */
  standardId?: string
  onClose: () => void
  onCreated: () => void
}

const LEVEL_LABEL: Record<string, string> = {
  oos: '超法定',
  internal: '超内控',
  trend: '超趋势',
  normal: '正常',
  skip: '仅记录',
  pending: '待检',
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function QcBatchEntryModal({ open, productId, standardId, onClose, onCreated }: Props) {
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'append' | 'update'>('append')
  const [result, setResult] = useState<QcBatchImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  if (!open) return null

  function pick(next: File | null) {
    if (!next) return
    if (!next.name.toLowerCase().endsWith('.xlsx')) {
      setError('请上传 .xlsx 格式的检验结果表')
      return
    }
    setFile(next)
    setError(null)
    setResult(null)
  }

  async function submit() {
    if (!file || busy) return
    setBusy(true)
    setError(null)
    try {
      const data = await importQcBatchesAction(productId, file, mode, standardId)
      setResult(data)
      onCreated()
    } catch (err: unknown) {
      setError(formatError(err, '导入失败'))
    } finally {
      setBusy(false)
    }
  }

  function close() {
    setFile(null)
    setResult(null)
    setError(null)
    setDragging(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="关闭" onClick={close} className="absolute inset-0 bg-[#1a1a1a]/25" />

      <section className="relative w-full max-w-[560px] overflow-hidden rounded-2xl bg-white shadow-[0_28px_70px_rgba(23,26,40,0.28)]">
        <header className="flex items-start justify-between border-b border-[var(--border-default)] bg-[linear-gradient(135deg,var(--brand-tint-hover),var(--brand-tint))] px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2.5 text-[16px] font-extrabold tracking-[-0.01em] text-[var(--text-primary)]">
              <span className="inline-block h-4 w-1 rounded-[2px] bg-[linear-gradient(180deg,var(--brand-primary),var(--brand-hover))]" />
              新增检验批次
            </h3>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              上传检验结果表，一次写入多批；列按顺序对应该品种的检验项目
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            className="h-8 w-8 rounded-lg border border-[var(--border-default)] bg-white text-[13px] text-[var(--text-secondary)] transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
            aria-label="关闭"
          >
            ✕
          </button>
        </header>

        <div className="px-5 py-4">
          {result ? (
            <div className="rounded-xl border border-[var(--sem-success-bd)] bg-[var(--ok-50)] px-4 py-3.5">
              <p className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ok-600)]">
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                新增 {result.created_count} 批检验数据
              </p>

              {(() => {
                const filled = (result as { date_filled_count?: number }).date_filled_count ?? 0
                if (filled <= 0) return null
                return (
                  <p className="mt-1.5 text-[12px] text-[var(--text-primary)]">
                    为 {filled} 批已存在批次补记了生产日期（检验值不变）
                  </p>
                )
              })()}

              {result.skipped_count > 0 && (
                <p className="mt-1.5 text-[12px] text-[var(--text-secondary)]">
                  跳过 {result.skipped_count} 批（批号已存在：
                  {result.skipped_batch_nos.slice(0, 5).join('、')}
                  {result.skipped_batch_nos.length > 5 ? ' 等' : ''}）
                </p>
              )}

              {Object.keys(result.level_counts).length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Object.entries(result.level_counts).map(([level, count]) => {
                    const tone = QC_LEVEL_STYLE[level as keyof typeof QC_LEVEL_STYLE]
                    return (
                      <span
                        key={level}
                        className="qc-pill"
                        style={{
                          color: tone?.text ?? 'var(--text-secondary)',
                          backgroundColor: tone?.bg ?? 'var(--border-subtle)',
                          borderColor: tone?.border ?? 'var(--border-default)',
                        }}
                      >
                        <span className="sq" style={{ backgroundColor: tone?.dot ?? '#C4C9D1' }} />
                        {LEVEL_LABEL[level] ?? level} <span className="qc-num">{count}</span>
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-[10.5px] font-bold tracking-[0.08em] text-[var(--text-tertiary)]">导入方式</span>
                {(
                  [
                    { value: 'append', label: '追加（跳过已存在）', hint: '已存在批次只补生产日期' },
                    { value: 'update', label: '更新（覆盖已存在）', hint: '用新表的检验值、判定、日期覆盖' },
                  ] as const
                ).map((option) => {
                  const active = mode === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setMode(option.value)}
                      title={option.hint}
                      className="h-[30px] cursor-pointer rounded-lg border bg-white px-3 text-[12px] font-semibold transition-colors"
                      style={{
                        color: active ? 'var(--brand-primary)' : 'var(--text-secondary)',
                        borderColor: active ? 'var(--brand-primary)' : 'var(--border-default)',
                      }}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>

              <label
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragging(false)
                  pick(event.dataTransfer.files?.[0] ?? null)
                }}
                className={`flex h-[132px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 transition-colors ${
                  dragging
                    ? 'border-[var(--brand-primary)] bg-[#F6F4FD]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--text-disabled)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx"
                  className="sr-only"
                  onChange={(event) => pick(event.target.files?.[0] ?? null)}
                />
                {file ? (
                  <>
                    <div className="flex w-full items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-tint)] text-[11px] font-semibold text-[var(--brand-active)]">
                        XLSX
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] text-[var(--text-primary)]" title={file.name}>
                          {file.name}
                        </span>
                        <span className="block text-[11px] text-[var(--text-tertiary)]">{formatSize(file.size)}</span>
                      </span>
                      <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-[var(--ok-600)]" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    <span className="mt-3 text-[11px] text-[var(--brand-primary)]">重新选择</span>
                  </>
                ) : (
                  <>
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F0EEEC]">
                      <svg viewBox="0 0 16 16" className="h-4 w-4 text-[#5D5B54]" fill="none" stroke="currentColor" strokeWidth="1.4">
                        <path
                          d="M8 2.5v7M5 6l3-3.5L11 6M2.5 11.5v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    <span className="mt-2 text-[12px] font-medium text-[var(--text-primary)]">点击或拖入文件</span>
                    <span className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">.xlsx · 格式与初次导入的结果表相同</span>
                  </>
                )}
              </label>

              <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                A 列批号，第 7 行起为检验数据；批号重复的批次会自动跳过，列数或表头与系统项目对不上时会拒绝导入。
              </p>

              {error && (
                <p className="mt-3 rounded-lg border border-[var(--red-border)] bg-[var(--red-bg)] px-3 py-2 text-[12px] text-[var(--red)]">
                  {error}
                </p>
              )}
            </>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-3">
          <p className="text-[11px] text-[var(--text-tertiary)]">
            {result
              ? '统计卡与表格已刷新'
              : file
                ? '将按列顺序写入，批号重复自动跳过'
                : '请选择一个 .xlsx 文件'}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={close} className="qc-btn qc-btn-sm">
              {result ? '完成' : '取消'}
            </button>
            {!result && (
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!file || busy}
                className="qc-btn qc-btn-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? '正在写入…' : '开始导入'}
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  )
}
