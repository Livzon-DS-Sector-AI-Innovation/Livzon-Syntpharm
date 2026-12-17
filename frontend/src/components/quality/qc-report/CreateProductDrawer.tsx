'use client'

import { formatError } from '@/lib/errors'
import { useRef, useState } from 'react'
import {
  fetchQcImportCommit,
  fetchQcImportPreview,
  importQcBatchesClient,
  importQcStandard,
} from '@/lib/api/client/qc-report'
import { ImportPreviewSummary } from './ImportPreviewSummary'
import { ImportProgressModal } from './ImportProgressModal'
import type { ImportStage } from './ImportProgressModal'
import type { QcImportCommitResult, QcImportPreview } from '@/types/qc-report'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

type GroupPhase = 'idle' | 'parsing' | 'ready' | 'submitting' | 'done'

/** 一组「产品标准 + 检验结果」：产品标准、两个文件、解析结果、手动对应与提交状态。 */
interface ImportGroup {
  key: string
  code: string
  standardFile: File | null
  resultFile: File | null
  preview: QcImportPreview | null
  mapping: Record<string, string>
  // 冲突裁决：键 `列号|层`，值 docx / excel / none
  choices: Record<string, string>
  phase: GroupPhase
  error: string | null
  message: string
  rematching: boolean
  /** 标准已建成时记录，批次失败后只重试批次，不重复建标准 */
  standardId?: string
  summary?: string
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

let groupSeed = 0
function newGroup(code = ''): ImportGroup {
  groupSeed += 1
  return {
    key: `g-${Date.now()}-${groupSeed}`,
    code,
    standardFile: null,
    resultFile: null,
    preview: null,
    mapping: {},
    choices: {},
    phase: 'idle',
    error: null,
    message: '',
    rematching: false,
  }
}

function UploadBox({
  label,
  hint,
  accept,
  file,
  disabled,
  onPick,
}: {
  label: string
  hint: string
  accept: string
  file: File | null
  disabled?: boolean
  onPick: (file: File) => void
}) {
  const [dragging, setDragging] = useState(false)
  const extension = file ? (file.name.split('.').pop() ?? '').toUpperCase().slice(0, 4) : ''

  return (
    <div>
      <p className="mb-1.5 text-[12px] font-medium text-[var(--text-primary)]">{label}</p>
      <label
        onDragOver={(event) => {
          event.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (disabled) return
          const dropped = event.dataTransfer.files?.[0]
          if (dropped) onPick(dropped)
        }}
        className={`flex h-[96px] flex-col justify-center rounded-xl border border-dashed px-3 transition-colors ${
          disabled
            ? 'cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-surface)] opacity-70'
            : dragging
              ? 'cursor-pointer border-[var(--brand-primary)] bg-[#f6f4fd]'
              : file
                ? 'cursor-pointer border-[var(--border-default)] bg-white hover:border-[var(--text-disabled)]'
                : 'cursor-pointer border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--text-disabled)] hover:bg-[var(--bg-surface)]'
        }`}
      >
        <input
          type="file"
          accept={accept}
          disabled={disabled}
          className="sr-only"
          onChange={(event) => {
            const picked = event.target.files?.[0]
            if (picked) onPick(picked)
          }}
        />

        {file ? (
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-tint)] text-[10px] font-semibold text-[var(--brand-active)]">
              {extension}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11.5px] text-[var(--text-primary)]" title={file.name}>
                {file.name}
              </span>
              <span className="block text-[10.5px] text-[var(--text-tertiary)]">{formatSize(file.size)}</span>
            </span>
          </div>
        ) : (
          <>
            <span className="text-[11.5px] font-medium text-[var(--text-primary)]">点击或拖入文件</span>
            <span className="mt-0.5 text-[10.5px] text-[var(--text-tertiary)]">{hint}</span>
          </>
        )}
      </label>
    </div>
  )
}

export function CreateProductDrawer({ open, onClose, onCreated }: Props) {
  const [name, setName] = useState('')
  const [abbr, setAbbr] = useState('')
  const [groups, setGroups] = useState<ImportGroup[]>([newGroup()])
  /** 品种只在第 1 组提交后创建，后续组往这个品种下追加标准 */
  const [productId, setProductId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<{
    open: boolean
    stage: ImportStage
    percent: number
    message?: string
    result: QcImportCommitResult | null
    error: string | null
  }>({ open: false, stage: 'uploading', percent: 0, result: null, error: null })
  const nameTouched = useRef(false)
  // 每组的重匹配防抖定时器必须独立，否则改 A 组的对应会重算 B 组
  const rematchTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  function resetForm() {
    setName('')
    setAbbr('')
    setGroups([newGroup()])
    setProductId(null)
    setError(null)
    setProgress({ open: false, stage: 'uploading', percent: 0, result: null, error: null })
    rematchTimers.current.forEach((timer) => clearTimeout(timer))
    rematchTimers.current.clear()
    nameTouched.current = false
  }

  function handleClose() {
    resetForm()
    onClose()
  }

  function patchGroup(key: string, patch: Partial<ImportGroup>) {
    setGroups((prev) => prev.map((group) => (group.key === key ? { ...group, ...patch } : group)))
  }

  function addGroup() {
    setGroups((prev) => [...prev, newGroup()])
  }

  function removeGroup(key: string) {
    setGroups((prev) => (prev.length <= 1 ? prev : prev.filter((group) => group.key !== key)))
  }

  /** 组内两个文件齐了就立刻解析 —— 由选文件的动作触发，不放在 effect 里。 */
  async function runPreviewFiles(key: string, standard: File | null, result: File | null) {
    if (!standard || !result) return
    patchGroup(key, { phase: 'parsing', error: null, message: '' })
    try {
      const data = await fetchQcImportPreview(standard, result, undefined, (event) => {
        if (event.message) patchGroup(key, { message: event.message })
      })
      patchGroup(key, { preview: data, mapping: {}, choices: {}, phase: 'ready', message: '' })
      // 品种名称只在第一次解析且用户没手填时从文件名带出
      if (!nameTouched.current && data.product_name_suggestion) {
        setName(data.product_name_suggestion)
      }
    } catch (err: unknown) {
      patchGroup(key, { error: formatError(err, '解析失败'), phase: 'idle', message: '' })
    }
  }

  /** 人工指定对应关系后重新核对（300ms 防抖，按组隔离）。 */
  function handleMappingChange(key: string, itemName: string, columnLetter: string) {
    const group = groups.find((item) => item.key === key)
    if (!group) return
    const next = { ...group.mapping }
    if (columnLetter) next[itemName] = columnLetter
    else delete next[itemName]
    patchGroup(key, { mapping: next })
    if (!group.standardFile || !group.resultFile) return

    const timer = rematchTimers.current.get(key)
    if (timer) clearTimeout(timer)
    const nextTimer = setTimeout(() => {
      patchGroup(key, { rematching: true })
      fetchQcImportPreview(group.standardFile!, group.resultFile!, { mapping: next }, (event) => {
        if (event.message) patchGroup(key, { message: event.message })
      })
        .then((data) => {
          // 只替换预览数据，绝不清理 choices：
          // 用新冲突列表过滤旧选择会把用户选过的项静默删掉，提交时再被默认值顶替
          patchGroup(key, { preview: data })
        })
        .catch((err: unknown) => {
          patchGroup(key, { error: formatError(err, '重新核对失败') })
        })
        .finally(() => {
          patchGroup(key, { rematching: false, message: '' })
          rematchTimers.current.delete(key)
        })
    }, 300)
    rematchTimers.current.set(key, nextTimer)
  }

  function unresolvedConflictsOf(group: ImportGroup) {
    return (
      group.preview?.conflicts.filter(
        (conflict) =>
          conflict.severity === 'numeric' && !group.choices[`${conflict.column_index}|${conflict.layer}`],
      ) ?? []
    )
  }

  function canSubmit(group: ImportGroup, index: number) {
    if (group.phase !== 'ready') return false
    if (!group.code.trim()) return false
    if (!group.standardFile || !group.resultFile) return false
    // 品种还没创建时，只允许第 1 组提交
    if (!productId && index !== 0) return false
    if (unresolvedConflictsOf(group).length > 0) return false
    return true
  }

  async function submitGroup(key: string) {
    const index = groups.findIndex((item) => item.key === key)
    const group = groups[index]
    if (!group || !canSubmit(group, index)) return

    const unresolved = unresolvedConflictsOf(group)
    if (unresolved.length > 0) {
      patchGroup(key, {
        error: `还有 ${unresolved.length} 处标准没确认：${unresolved
          .slice(0, 4)
          .map((item) => `${item.column_letter}·${item.layer_label}`)
          .join('、')}`,
      })
      return
    }

    // 第一组：建品种 + 该标准 + 批次（走带进度的 SSE 通道）
    if (!productId) {
      if (!name.trim() || abbr.trim().length < 2) {
        setError('请先填写品种名称与品名缩写（缩写至少 2 位）')
        return
      }
      setError(null)
      patchGroup(key, { phase: 'submitting', error: null })
      setProgress({ open: true, stage: 'uploading', percent: 0, result: null, error: null })
      try {
        const result = await fetchQcImportCommit(
          {
            standardFile: group.standardFile!,
            resultFile: group.resultFile!,
            name: name.trim(),
            abbr: abbr.trim().toUpperCase(),
            // 本台账只管理成品，分类固定
            category: 'finished' as const,
            qualityStandard: group.code.trim(),
            manualMapping: group.mapping,
            resolutions: { ...group.choices },
          },
          (event) =>
            setProgress((prev) => ({
              ...prev,
              stage: event.stage,
              percent: event.percent,
              message: event.message,
            })),
        )
        setProgress({ open: true, stage: 'done', percent: 100, result, error: null })
        setProductId(result.product_id)
        patchGroup(key, {
          phase: 'done',
          summary: `已创建标准 ${group.code.trim()}：${result.item_count} 项限值、${result.batch_count} 个批次`,
        })
        onCreated()
      } catch (err: unknown) {
        const message = formatError(err, '导入失败')
        setProgress({ open: true, stage: 'error', percent: 100, result: null, error: message })
        patchGroup(key, { phase: 'ready', error: message })
      }
      return
    }

    // 后续组：先追加标准，再单独导入该标准下的批次
    patchGroup(key, { phase: 'submitting', error: null })
    let standardId = group.standardId
    let matchedSummary = ''
    try {
      if (!standardId) {
        const created = await importQcStandard(productId, {
          file: group.standardFile!,
          code: group.code.trim(),
          name: group.code.trim(),
          manualMappings: group.mapping,
        })
        standardId = created.standard.id
        matchedSummary = `${created.matched_count} 项限值${
          created.unmatched_items.length > 0 ? `（${created.unmatched_items.length} 项未匹配）` : ''
        }`
        patchGroup(key, { standardId })
      }

      const imported = await importQcBatchesClient(productId, group.resultFile!, 'append', standardId)
      patchGroup(key, {
        phase: 'done',
        summary: `已创建标准 ${group.code.trim()}：${matchedSummary || '标准已存在'}、${
          (imported.created_count ?? 0) + (imported.updated_count ?? 0)
        } 个批次`,
        error: null,
      })
      onCreated()
    } catch (err: unknown) {
      const message = formatError(err, '提交失败')
      patchGroup(key, {
        phase: 'ready',
        error: standardId
          ? `标准已创建，但批次导入失败：${message}。可直接点「重试导入批次」`
          : message,
      })
    }
  }

  if (!open) return null

  // 提交后抽屉让位，只保留进度弹窗（仅第 1 组使用）
  if (progress.open) {
    return (
      <ImportProgressModal
        open
        stage={progress.stage}
        percent={progress.percent}
        message={progress.message}
        result={progress.result}
        error={progress.error}
        onClose={() => setProgress((prev) => ({ ...prev, open: false }))}
        onAutoClose={() => {
          setProgress((prev) => ({ ...prev, open: false }))
          // 只剩一组时沿用原来的「完成即关闭」；还有其它组要提交就留在抽屉里
          if (groups.length <= 1) {
            resetForm()
            onClose()
          }
        }}
      />
    )
  }

  const doneCount = groups.filter((group) => group.phase === 'done').length

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="关闭"
        onClick={handleClose}
        className="absolute inset-0 bg-[var(--text-primary)]/25"
      />
      <section className="relative flex h-full w-full max-w-[900px] flex-col bg-white shadow-[-8px_0_24px_rgba(26,26,26,0.08)]">
        <header className="flex items-start justify-between border-b border-[var(--border-default)] bg-[linear-gradient(135deg,var(--brand-tint-hover),var(--brand-tint))] px-6 py-5">
          <div>
            <h2 className="flex items-center gap-2.5 text-[17px] font-extrabold tracking-[-0.01em] text-[var(--text-primary)]">
              <span className="inline-block h-4 w-1 rounded-[2px] bg-[linear-gradient(180deg,var(--brand-primary),#7C72F0)]" />
              新增品种
            </h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              一个品种可同时上传多个标准与结果表，各自解析、各自提交
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-md p-1 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <section className="space-y-3">
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">① 品种信息</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="qc-name" className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                  品种名称
                </label>
                <input
                  id="qc-name"
                  value={name}
                  disabled={Boolean(productId)}
                  onChange={(event) => {
                    nameTouched.current = true
                    setName(event.target.value)
                  }}
                  placeholder="上传后从文件名带出，可修改"
                  className="h-8 w-full rounded-md border border-[var(--border-default)] px-2.5 text-[13px] text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-disabled)] focus:border-[var(--brand-primary)] disabled:bg-[var(--bg-surface)] disabled:text-[var(--text-tertiary)]"
                />
              </div>
              <div>
                <label htmlFor="qc-abbr" className="mb-1 block text-[12px] font-medium text-[var(--text-primary)]">
                  品名缩写 <span className="text-[#e03131]">*</span>
                </label>
                <input
                  id="qc-abbr"
                  value={abbr}
                  disabled={Boolean(productId)}
                  onChange={(event) => setAbbr(event.target.value.toUpperCase())}
                  maxLength={16}
                  placeholder="如 QS"
                  className="h-8 w-full rounded-md border border-[var(--border-default)] px-2.5 font-mono text-[13px] uppercase text-[var(--text-primary)] outline-none transition-colors placeholder:font-sans placeholder:normal-case placeholder:text-[var(--text-disabled)] focus:border-[var(--brand-primary)] disabled:bg-[var(--bg-surface)] disabled:text-[var(--text-tertiary)]"
                />
              </div>
            </div>
            {productId && (
              <p className="rounded-lg border border-[var(--sem-success-bd)] bg-[var(--ok-50)] px-3 py-1.5 text-[11.5px] text-[var(--ok-600)]">
                品种已创建，可继续添加其他标准（已提交 {doneCount} 组）
              </p>
            )}
          </section>

          <section className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">② 标准与检验结果</p>
              <span className="text-[11.5px] text-[var(--text-tertiary)]">
                {groups.length} 组 · 已提交 {doneCount} 组
              </span>
            </div>

            {groups.map((group, index) => {
              const locked = group.phase === 'done'
              const busy = group.phase === 'parsing' || group.phase === 'submitting'
              return (
                <div
                  key={group.key}
                  className={`rounded-xl border p-3.5 ${
                    locked ? 'border-[var(--sem-success-bd)] bg-[var(--bg-surface)]' : 'border-[var(--border-default)] bg-white'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] font-bold text-[var(--text-primary)]">第 {index + 1} 组</span>
                      {locked && (
                        <span className="rounded bg-[var(--ok-50)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--ok-600)]">
                          已完成
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label htmlFor={`code-${group.key}`} className="text-[11.5px] text-[var(--text-secondary)]">
                        产品标准
                      </label>
                      <input
                        id={`code-${group.key}`}
                        value={group.code}
                        disabled={locked}
                        onChange={(event) => patchGroup(group.key, { code: event.target.value })}
                        placeholder="ChP / USP / EP"
                        className="h-7 w-[130px] rounded-md border border-[var(--border-default)] px-2 text-[12px] font-semibold text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] disabled:bg-[var(--bg-surface)] disabled:text-[var(--text-tertiary)]"
                      />
                      {groups.length > 1 && !locked && (
                        <button
                          type="button"
                          onClick={() => removeGroup(group.key)}
                          disabled={busy}
                          className="ml-1 h-7 cursor-pointer rounded-md border border-[var(--border-default)] px-2 text-[11.5px] text-[var(--text-tertiary)] hover:border-[var(--red)] hover:text-[var(--red)] disabled:cursor-not-allowed"
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <UploadBox
                      label="标准表（.docx）"
                      hint="项目与三层标准"
                      accept=".docx"
                      file={group.standardFile}
                      disabled={locked || busy}
                      onPick={(picked) => {
                        patchGroup(group.key, { standardFile: picked, preview: null, phase: 'idle' })
                        void runPreviewFiles(group.key, picked, group.resultFile)
                      }}
                    />
                    <UploadBox
                      label="检验结果表（.xlsx）"
                      hint="批号与历史检验数据"
                      accept=".xlsx"
                      file={group.resultFile}
                      disabled={locked || busy}
                      onPick={(picked) => {
                        patchGroup(group.key, {
                          resultFile: picked,
                          preview: null,
                          phase: 'idle',
                        })
                        void runPreviewFiles(group.key, group.standardFile, picked)
                      }}
                    />
                  </div>

                  {group.phase === 'parsing' && (
                    <p className="mt-2 text-[11.5px] text-[var(--text-secondary)]">
                      {group.message || '正在解析两个文件…'}
                    </p>
                  )}

                  {group.preview && !locked && (
                    <div className="mt-3">
                      <ImportPreviewSummary
                        preview={group.preview}
                        choices={group.choices}
                        onChoose={(choiceKey, value) =>
                          patchGroup(group.key, {
                            choices: { ...group.choices, [choiceKey]: value },
                          })
                        }
                        mapping={group.mapping}
                        onMappingChange={(itemName, columnLetter) =>
                          handleMappingChange(group.key, itemName, columnLetter)
                        }
                        rematching={group.rematching}
                      />
                    </div>
                  )}

                  {group.summary && (
                    <p className="mt-2 text-[11.5px] text-[var(--ok-600)]">{group.summary}</p>
                  )}

                  {group.error && (
                    <p className="mt-2 rounded-lg border border-[var(--red-bg)] bg-[var(--red-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--red)]">
                      {group.error}
                    </p>
                  )}

                  <div className="mt-3 flex items-center justify-between">
                    <p className="text-[11px] text-[var(--text-tertiary)]">
                      {!productId && index > 0
                        ? '请先提交第 1 组以创建品种'
                        : group.phase === 'done'
                          ? ''
                          : '两个文件齐了会自动解析，未匹配项可在上面手动指定'}
                    </p>
                    <button
                      type="button"
                      disabled={!canSubmit(group, index) || group.rematching}
                      onClick={() => void submitGroup(group.key)}
                      className="h-7 rounded-md bg-[var(--brand-primary)] px-3 text-[12px] font-semibold text-white transition-colors hover:bg-[var(--brand-active)] disabled:cursor-not-allowed disabled:bg-[var(--text-disabled)]"
                    >
                      {group.phase === 'submitting'
                        ? '提交中…'
                        : group.standardId && group.phase !== 'done'
                          ? '重试导入批次'
                          : '提交本组'}
                    </button>
                  </div>
                </div>
              )
            })}

            <button
              type="button"
              onClick={addGroup}
              className="w-full cursor-pointer rounded-xl border border-dashed border-[var(--brand-border-tint)] bg-white py-2.5 text-[12.5px] font-semibold text-[var(--brand-primary)] hover:bg-[var(--bg-surface)]"
            >
              ＋ 新增标准 / 结果表
            </button>
          </section>

          {error && (
            <p className="rounded-lg border border-[var(--red-bg)] bg-[var(--red-bg)] px-3 py-2 text-[12px] text-[var(--red)]">
              {error}
            </p>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-[var(--border-subtle)] px-6 py-3">
          <p className="text-[12px] text-[var(--text-tertiary)]">
            每个标准各自带自己的批次，提交后可在质检台账切换标准查看
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="h-8 rounded-md border border-[var(--border-default)] px-3 text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)]"
            >
              取消
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}
