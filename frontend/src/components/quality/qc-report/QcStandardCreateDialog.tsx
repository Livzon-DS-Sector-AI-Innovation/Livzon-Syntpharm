'use client'

import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useEffect, useRef, useState } from 'react'
import { Modal } from 'antd'
import { importStandardBundle, previewStandardBundle } from '@/lib/api/client/qc-report'
import type { QcStandardBundlePreview } from '@/types/qc-report'

interface QcStandardCreateDialogProps {
  productId: string
  /** 该品种已有的标准缩写，用于提示会覆盖哪一个 */
  existingCodes: string[]
  onClose: () => void
  onCreated: (result: {
    standardId: string
    code: string
    matchedCount: number
    unmatchedItems: string[]
  }) => void
}

const FIELD =
  'h-9 w-full rounded-lg border border-[var(--border-default)] px-2.5 text-[13px] text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-disabled)] focus:border-[var(--brand-primary)]'

const FILE_BOX =
  'flex h-9 cursor-pointer items-center gap-2 truncate rounded-lg border border-dashed border-[var(--brand-border-tint)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]'

/**
 * 新建 / 更新质量标准：标准表与结果表成套上传。
 *
 * ① 填缩写、名称，选标准表与结果表
 * ② 解析预览：项目数、列对齐、缺列、三层限值冲突，逐项裁定后才可提交
 * ③ 提交后标准拥有自己独立的一套项目，不与其他标准混用
 */
export function QcStandardCreateDialog({
  productId,
  existingCodes,
  onClose,
  onCreated,
}: QcStandardCreateDialogProps) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [standardFile, setStandardFile] = useState<File | null>(null)
  const [resultFile, setResultFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<QcStandardBundlePreview | null>(null)
  // 冲突裁定：键 `列号|层`，值 docx / excel
  const [resolutions, setResolutions] = useState<Record<string, string>>({})
  // 人工确认的对应：结果表列字母 → 标准表项目名
  const [manualMappings, setManualMappings] = useState<Record<string, string>>({})
  // 标为不导入的列（列字母）
  const [ignoredColumns, setIgnoredColumns] = useState<string[]>([])
  // 手填的三层标准：列字母 → {legal, internal, sigma}
  const [manualLimits, setManualLimits] = useState<
    Record<string, { legal_text: string; internal_text: string; sigma_text: string }>
  >({})
  const [busy, setBusy] = useState(false)
  const [parsing, setParsing] = useState(false)
  // 已自动对应的项目默认折叠，减少干扰
  const [attachedOpen, setAttachedOpen] = useState(false)
  // 请求序号：只让最后一次预览结果落到界面
  const requestSeq = useRef(0)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const codeTrim = code.trim()
  const nameTrim = name.trim()
  const missing: string[] = []
  if (!codeTrim) missing.push('标准缩写')
  if (!nameTrim) missing.push('标准名称')
  if (!standardFile) missing.push('标准表')
  if (!resultFile) missing.push('结果表')

  const willOverwrite = existingCodes.includes(codeTrim) && codeTrim !== ''
  const canPreview = missing.length === 0 && !busy && !parsing

  const unresolvedConflicts =
    preview?.conflicts.filter(
      (conflict) => conflict.severity === 'numeric' && !resolutions[`${conflict.column_index}|${conflict.layer}`],
    ) ?? []
  // 本地实时计算，避免「已经处理完但仍提示还有 N 列」的滞后
  const localPending =
    preview?.mappings.filter(
      (row) =>
        !ignoredColumns.includes(row.column_letter) &&
        !row.standard_item_name &&
        !manualLimits[row.column_letter],
    ).length ?? 0
  const localIgnored = preview?.mappings.filter((row) => ignoredColumns.includes(row.column_letter)).length ?? 0
  const localManualLimit = preview?.mappings.filter((row) => Boolean(manualLimits[row.column_letter])).length ?? 0

  const standardNames = preview?.mappings[0]?.candidates ?? []
  const carriedNames = new Set(
    (preview?.mappings ?? [])
      .filter((row) => !ignoredColumns.includes(row.column_letter))
      .map((row) => row.standard_item_name)
      .filter((name): name is string => Boolean(name)),
  )
  const localMissing = standardNames.filter((name) => !carriedNames.has(name))

  // ── 项目视角：与「新建品种」一致，按标准表项目逐条确认落在哪一列 ──
  const standardItemNames: string[] = preview?.mappings[0]?.candidates ?? []
  /** 后端回包里的「项目 → 列」（一个项目可能有多列）*/
  const lettersByNameFromPreview = new Map<string, string[]>()
  for (const row of preview?.mappings ?? []) {
    if (row.standard_item_name && !ignoredColumns.includes(row.column_letter)) {
      const list = lettersByNameFromPreview.get(row.standard_item_name) ?? []
      list.push(row.column_letter)
      lettersByNameFromPreview.set(row.standard_item_name, list)
    }
  }
  /** 某项目当前对应的全部列：人工选择优先，避免请求在途时下拉跳回旧值 */
  const lettersOf = (name: string): string[] => {
    const fromManual = Object.entries(manualMappings)
      .filter(([, mapped]) => mapped === name)
      .map(([letter]) => letter)
    if (fromManual.length > 0) return fromManual
    return lettersByNameFromPreview.get(name) ?? []
  }
  /** 已被任一项目占用的列（用于追加下拉去重） */
  const occupiedLetters = (excludeName: string): Set<string> => {
    const used = new Set<string>()
    for (const [letter, name] of Object.entries(manualMappings)) {
      if (name !== excludeName) used.add(letter)
    }
    for (const [name, letters] of lettersByNameFromPreview) {
      if (name === excludeName) continue
      for (const letter of letters) used.add(letter)
    }
    return used
  }
  const columnLabel = (letter: string): string => {
    const row = preview?.mappings.find((item) => item.column_letter === letter)
    return row ? `${letter} · ${row.column_name}` : letter
  }
  /** 待确认：系统没配上的项目；已配好：其余项目 */
  const pendingNames = standardItemNames.filter((name) => lettersOf(name).length === 0)
  const attachedNames = standardItemNames.filter((name) => lettersOf(name).length > 0)

  const canConfirm =
    Boolean(preview) && localPending === 0 && localMissing.length === 0 && unresolvedConflicts.length === 0 && !busy

  async function runPreview(
    nextMappings: Record<string, string> = manualMappings,
    nextResolutions: Record<string, string> = resolutions,
    nextIgnored: string[] = ignoredColumns,
    nextLimits: Record<string, { legal_text: string; internal_text: string; sigma_text: string }> = manualLimits,
  ) {
    // 只拦「缺文件」和「正在提交」：解析中仍允许再次发请求，
    // 由 requestSeq 丢弃过期响应，避免用户连续操作时被静默忽略
    if (!standardFile || !resultFile || busy) return
    const seq = ++requestSeq.current
    setParsing(true)
    setError(null)
    try {
      const data = await previewStandardBundle(productId, {
        standardFile,
        resultFile,
        code: codeTrim,
        // 直接交「列字母 → 项目名」，后端自动识别方向并聚合同名项目（支持一项目多列）
        mappings: nextMappings,
        ignoredColumns: nextIgnored,
        manualLimits: nextLimits,
        resolutions: nextResolutions,
      })
      // 后发先至保护：已经有更新的请求时，丢弃这次结果
      if (seq !== requestSeq.current) return
      setPreview(data)
    } catch (err) {
      if (seq !== requestSeq.current) return
      console.error(err)
      setError(err)
      setPreview(null)
    } finally {
      if (seq === requestSeq.current) setParsing(false)
    }
  }

  /**
   * 单列处理入口：忽略 / 手动录入标准 / 指定项目 都走这里。
   *
   * 三个状态先算好再一次性提交，避免「先发正确请求、又被旧状态请求覆盖」。
   */
  async function applyMappingChange(letter: string, value: string) {
    const nextIgnored =
      value === '__ignore__'
        ? ignoredColumns.includes(letter)
          ? ignoredColumns
          : [...ignoredColumns, letter]
        : ignoredColumns.filter((item) => item !== letter)

    const nextLimits = { ...manualLimits }
    if (value === '__manual_limit__') {
      nextLimits[letter] = nextLimits[letter] ?? { legal_text: '', internal_text: '', sigma_text: '' }
    } else {
      delete nextLimits[letter]
    }

    const nextMappings = { ...manualMappings }
    if (value && !value.startsWith('__')) nextMappings[letter] = value
    else delete nextMappings[letter]

    setIgnoredColumns(nextIgnored)
    setManualLimits(nextLimits)
    setManualMappings(nextMappings)
    await runPreview(nextMappings, resolutions, nextIgnored, nextLimits)
  }

  /** 裁定后重新核算，保留已选，不清空用户选择 */
  function chooseResolution(conflictKey: string, source: 'docx' | 'excel') {
    const next = { ...resolutions, [conflictKey]: source }
    setResolutions(next)
    void runPreview(manualMappings, next)
  }

  async function confirm() {
    if (!standardFile || !resultFile || !canConfirm) return
    setBusy(true)
    setError(null)
    try {
      const result = await importStandardBundle(productId, {
        standardFile,
        resultFile,
        code: codeTrim,
        name: nameTrim,
        overwrite: willOverwrite,
        // 同上：同一项目可对多列，不能再反转成对象键（会丢列）
        mappings: manualMappings,
        ignoredColumns,
        manualLimits,
        resolutions,
      })
      onCreated({
        standardId: result.standard.id,
        code: result.standard.code,
        matchedCount: result.matched_count,
        unmatchedItems: [],
      })
      onClose()
    } catch (err) {
      console.error(err)
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      closable={false}
      centered
      width={880}
      maskClosable={!busy && !parsing}
      keyboard={!busy}
      styles={{ body: { padding: 0 } }}
    >
      <div className="max-h-[76vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[15px] font-extrabold text-[var(--text-primary)]">
              {willOverwrite ? `更新标准 ${codeTrim}` : '新建质量标准'}
            </h3>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              {preview
                ? '下面是标准表与结果表的比对结果，确认无误后才会写入台账。'
                : '标准表与结果表成套上传，先比对再创建。'}
            </p>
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

        {preview === null ? (
          <>
            <div className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="qc-std-code" className="mb-1 block text-[12px] font-semibold text-[var(--text-primary)]">
                  标准缩写 <span className="text-[var(--red)]">*</span>
                </label>
                <input
                  id="qc-std-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="如 ChP / USP / EP"
                  className={FIELD}
                  maxLength={32}
                />
              </div>

              <div>
                <label htmlFor="qc-std-name" className="mb-1 block text-[12px] font-semibold text-[var(--text-primary)]">
                  标准名称 <span className="text-[var(--red)]">*</span>
                </label>
                <input
                  id="qc-std-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="如 中国药典 / 美国药典"
                  className={FIELD}
                  maxLength={128}
                />
              </div>

              <div>
                <span className="mb-1 block text-[12px] font-semibold text-[var(--text-primary)]">
                  标准表 <span className="text-[var(--red)]">*</span>
                </span>
                <label className={FILE_BOX}>
                  <input
                    type="file"
                    accept=".docx"
                    className="hidden"
                    onChange={(event) => {
                      setStandardFile(event.target.files?.[0] ?? null)
                      setPreview(null)
                      setError(null)
                    }}
                  />
                  <span className="truncate">
                    {standardFile
                      ? `${standardFile.name}（${Math.max(1, Math.round(standardFile.size / 1024))} KB）`
                      : '选择 .docx 标准表'}
                  </span>
                </label>
              </div>

              <div>
                <span className="mb-1 block text-[12px] font-semibold text-[var(--text-primary)]">
                  检验结果表 <span className="text-[var(--red)]">*</span>
                </span>
                <label className={FILE_BOX}>
                  <input
                    type="file"
                    accept=".xlsx"
                    className="hidden"
                    onChange={(event) => {
                      setResultFile(event.target.files?.[0] ?? null)
                      setPreview(null)
                      setError(null)
                    }}
                  />
                  <span className="truncate">
                    {resultFile
                      ? `${resultFile.name}（${Math.max(1, Math.round(resultFile.size / 1024))} KB）`
                      : '选择 .xlsx 结果表'}
                  </span>
                </label>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                  两表必须成套上传：系统先比对项目与列，缺列或限值不一致时会先让你确认。
                </p>
              </div>
            </div>

            {willOverwrite && (
              <p className="mt-3 text-[11.5px] text-[var(--warn-600)]">
                该品种下已有标准「{codeTrim}」，继续会覆盖它的项目与限值
              </p>
            )}
            {error ? <ErrorAlert error={error} className="mt-3" /> : null}
            {missing.length > 0 && (
              <p className="mt-3 text-[11.5px] text-[var(--text-tertiary)]">还缺：{missing.join('、')}</p>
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
                onClick={() => void runPreview({}, {})}
                disabled={!canPreview}
                className="cursor-pointer rounded-lg px-3.5 py-1.5 text-[12.5px] font-bold !text-white disabled:cursor-not-allowed disabled:bg-gray-300"
                style={{
                  background: canPreview ? 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))' : undefined,
                  color: 'var(--brand-on-primary)',
                }}
              >
                {parsing ? '比对中…' : '解析比对'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mt-4 space-y-3">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] text-[var(--text-secondary)]">
                  <span>
                    标准表 <b className="text-[var(--text-primary)]">{preview.docx_item_count}</b> 项
                  </span>
                  <span>
                    结果表 <b className="text-[var(--text-primary)]">{preview.xlsx_column_count}</b> 列 ·{' '}
                    <b className="text-[var(--text-primary)]">{preview.batch_count}</b> 批
                  </span>
                  <span>
                    自动配对 <b className="text-[var(--ok-600)]">{preview.auto_count}</b> 列
                  </span>
                  {preview.history_hits > 0 && (
                    <span>
                      沿用历史对应 <b className="text-[var(--brand-primary)]">{preview.history_hits}</b> 列
                    </span>
                  )}
                  {localIgnored > 0 && (
                    <span>
                      已忽略 <b className="text-[var(--text-tertiary)]">{localIgnored}</b> 列
                    </span>
                  )}
                  {localManualLimit > 0 && (
                    <span>
                      手填标准 <b className="text-[var(--brand-active)]">{localManualLimit}</b> 项
                    </span>
                  )}
                  {localPending > 0 && (
                    <span>
                      待确认 <b className="text-[var(--warn-600)]">{localPending}</b> 列
                    </span>
                  )}
                </div>
              </div>

              {standardItemNames.length > 0 && (
                <div className="rounded-xl border border-[var(--brand-tint)] bg-[var(--bg-surface)] px-3 py-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] font-semibold text-[var(--text-primary)]">标准表项目核对</p>
                    <span
                      className={`text-[11px] font-semibold ${
                        pendingNames.length > 0 ? 'text-[var(--warn-600)]' : 'text-[var(--ok-600)]'
                      }`}
                    >
                      {pendingNames.length > 0
                        ? `待你确认 ${pendingNames.length} 项`
                        : '全部项目均已对应'}
                    </span>
                  </div>

                  {pendingNames.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {pendingNames.map((name) => (
                        <div
                          key={name}
                          className="flex items-center gap-2 rounded-md border-l-2 border-[var(--warn-600)] bg-white px-2 py-1"
                        >
                          <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--text-primary)]" title={name}>
                            {name}
                          </span>
                          <span className="flex-none text-[11px] text-[var(--text-tertiary)]">→</span>
                          <select
                            value=""
                            onChange={(event) => {
                              const letter = event.target.value
                              if (!letter) return
                              const nextMappings = { ...manualMappings }
                              for (const [key, mapped] of Object.entries(nextMappings)) {
                                if (mapped === name) delete nextMappings[key]
                              }
                              nextMappings[letter] = name
                              const nextIgnored = ignoredColumns.filter((item) => item !== letter)
                              const nextLimits = { ...manualLimits }
                              delete nextLimits[letter]
                              setManualMappings(nextMappings)
                              setIgnoredColumns(nextIgnored)
                              setManualLimits(nextLimits)
                              void runPreview(nextMappings, resolutions, nextIgnored, nextLimits)
                            }}
                            className="h-7 w-[190px] flex-none rounded-md border border-[var(--border-default)] bg-white px-1.5 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                          >
                            <option value="">选择对应列</option>
                            {(preview?.mappings ?? [])
                              .filter(
                                (row) =>
                                  !ignoredColumns.includes(row.column_letter) &&
                                  !occupiedLetters(name).has(row.column_letter),
                              )
                              .map((row) => (
                                <option key={row.column_letter} value={row.column_letter}>
                                  {columnLabel(row.column_letter)}
                                </option>
                              ))}
                          </select>
                          <span className="w-[46px] flex-none text-right text-[10.5px] font-semibold text-[var(--warn-600)]">
                            未对应
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {attachedNames.length > 0 && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => setAttachedOpen((prev) => !prev)}
                        className="flex cursor-pointer items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--brand-primary)]"
                      >
                        <span
                          className="inline-block transition-transform"
                          style={{ transform: attachedOpen ? 'rotate(90deg)' : undefined }}
                        >
                          ▸
                        </span>
                        已自动对应 {attachedNames.length} 项
                        <span className="text-[var(--text-tertiary)]">
                          （{attachedOpen ? '点击收起' : '点击展开查看/修改'}）
                        </span>
                      </button>

                      {attachedOpen && (
                        <div className="mt-1 space-y-1">
                          {attachedNames.map((name) => {
                            const letters = lettersOf(name)
                            const occupied = occupiedLetters(name)
                            const candidates = (preview?.mappings ?? []).filter(
                              (row) =>
                                !ignoredColumns.includes(row.column_letter) &&
                                !occupied.has(row.column_letter),
                            )
                            return (
                              <div key={name} className="rounded-md bg-white px-2 py-1">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--text-primary)]"
                                    title={name}
                                  >
                                    {name}
                                  </span>
                                  <span className="flex-none text-[11px] text-[var(--text-tertiary)]">→</span>
                                  <div className="flex max-w-[52%] flex-wrap justify-end gap-1">
                                    {letters.map((letter) => (
                                      <span
                                        key={letter}
                                        className="inline-flex items-center gap-1 rounded bg-[var(--brand-tint)] px-1.5 py-0.5 text-[10.5px] text-[var(--brand-primary)]"
                                      >
                                        {columnLabel(letter)}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const nextMappings = { ...manualMappings }
                                            delete nextMappings[letter]
                                            setManualMappings(nextMappings)
                                            void runPreview(
                                              nextMappings,
                                              resolutions,
                                              ignoredColumns,
                                              manualLimits,
                                            )
                                          }}
                                          className="cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--red)]"
                                          aria-label={`移除 ${letter} 列对应`}
                                        >
                                          ×
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                  <select
                                    value=""
                                    disabled={candidates.length === 0}
                                    onChange={(event) => {
                                      const letter = event.target.value
                                      if (!letter) return
                                      const nextMappings = { ...manualMappings, [letter]: name }
                                      const nextIgnored = ignoredColumns.filter((item) => item !== letter)
                                      const nextLimits = { ...manualLimits }
                                      delete nextLimits[letter]
                                      setManualMappings(nextMappings)
                                      setIgnoredColumns(nextIgnored)
                                      setManualLimits(nextLimits)
                                      void runPreview(nextMappings, resolutions, nextIgnored, nextLimits)
                                    }}
                                    className="h-6 w-[92px] flex-none cursor-pointer rounded border border-dashed border-[var(--brand-border-tint)] bg-white px-1 text-[10.5px] text-[var(--brand-primary)] disabled:cursor-not-allowed disabled:border-[var(--border-default)] disabled:text-[var(--text-tertiary)]"
                                  >
                                    <option value="">＋ 再指一列</option>
                                    {candidates.map((row) => (
                                      <option key={row.column_letter} value={row.column_letter}>
                                        {columnLabel(row.column_letter)}
                                      </option>
                                    ))}
                                  </select>
                                  <span className="w-[58px] flex-none text-right text-[10.5px] font-semibold text-[var(--ok-600)]">
                                    已对应 {letters.length} 列
                                  </span>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <p className="text-[12px] font-semibold text-[var(--text-primary)]">
                  标准表项目 ↔ 结果表列（可逐条修改）
                </p>
                <div className="mt-1.5 max-h-[300px] overflow-x-hidden overflow-y-auto rounded-lg border border-[var(--border-default)] bg-white">
                  {preview.mappings.map((row) => {
                    const isIgnored = ignoredColumns.includes(row.column_letter)
                    const limit = manualLimits[row.column_letter]
                    const isManualLimit = row.source === 'manual_limit'
                    const badge = isIgnored
                      ? { text: '已忽略', cls: 'bg-[var(--border-subtle)] text-[var(--text-tertiary)]' }
                      : isManualLimit || limit
                        ? { text: '手填标准', cls: 'bg-[var(--brand-tint)] text-[var(--brand-active)]' }
                        : row.source === 'history'
                          ? { text: '历史对应', cls: 'bg-[var(--ok-50)] text-[var(--ok-600)]' }
                          : row.source === 'exact'
                            ? { text: '名称匹配', cls: 'bg-[var(--ok-50)] text-[var(--ok-600)]' }
                            : row.source === 'contain'
                              ? { text: '包含匹配', cls: 'bg-[var(--sem-warning-bg)] text-[var(--warn-600)]' }
                              : row.source === 'manual'
                                ? { text: '手工指定', cls: 'bg-[var(--brand-tint)] text-[var(--brand-active)]' }
                                : { text: '未匹配', cls: 'bg-[var(--red-bg)] text-[var(--red)]' }
                    return (
                      <div
                        key={row.column_letter}
                        className="border-b border-[var(--border-subtle)] px-3 py-1.5 last:border-b-0"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="w-[150px] shrink-0 truncate text-[11.5px] text-[var(--text-secondary)]"
                            title={row.column_name}
                          >
                            {row.column_letter} · {row.column_name}
                          </span>
                          <span className="shrink-0 text-[var(--text-disabled)]">→</span>
                          <select
                            value={
                              isIgnored
                                ? '__ignore__'
                                : limit
                                  ? '__manual_limit__'
                                  : (row.standard_item_name ?? '')
                            }
                            onChange={(event) => {
                              void applyMappingChange(row.column_letter, event.target.value)
                            }}
                            className="h-7 min-w-0 flex-1 rounded-md border border-[var(--border-default)] px-1.5 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                          >
                            <option value="">（未指定）</option>
                            <option value="__manual_limit__">手动录入标准</option>
                            <option value="__ignore__">不导入这一列（忽略）</option>
                            {(row.candidates ?? []).map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${badge.cls}`}
                          >
                            {badge.text}
                          </span>
                        </div>

                        {!isIgnored && limit && (
                          <div className="mt-1.5 flex flex-nowrap items-center gap-1.5 pl-[162px]">
                            <span className="shrink-0 text-[11px] text-[var(--text-tertiary)]">
                              三层标准
                              {row.unit ? `（单位 ${row.unit}）` : '（单位请与结果表一致）'}
                            </span>
                            {[
                              ['legal_text', '法定'],
                              ['internal_text', '内控'],
                              ['sigma_text', '3σ'],
                            ].map(([key, label]) => (
                              <input
                                key={key}
                                value={limit?.[key as 'legal_text' | 'internal_text' | 'sigma_text'] ?? ''}
                                onChange={(event) => {
                                  const value = event.target.value
                                  setManualLimits((prev) => ({
                                    ...prev,
                                    [row.column_letter]: {
                                      legal_text: prev[row.column_letter]?.legal_text ?? '',
                                      internal_text: prev[row.column_letter]?.internal_text ?? '',
                                      sigma_text: prev[row.column_letter]?.sigma_text ?? '',
                                      [key]: value,
                                    },
                                  }))
                                }}
                                placeholder={label}
                                className="h-7 w-[92px] shrink-0 rounded-md border border-[var(--border-default)] px-1.5 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                              />
                            ))}
                            <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--text-tertiary)]">
                              无该层填 /；全空则只记录不判级
                            </span>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                  标「包含匹配」的是按名称子串配对，可能撞到相邻项目，请逐条核对；接收人、收样日期等非检验列可直接选「不导入这一列」。
                </p>
                {preview.mappings.some((row) => row.warning) && (
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--warn-600)]">
                    标「包含匹配」的是按名称子串配对，可能撞到相邻项目（如「溶液颜色」撞「溶液颜色-比较」），请逐条核对。
                  </p>
                )}
              </div>

              {localMissing.length > 0 && (
                <div className="rounded-lg border border-[var(--red-border)] bg-[var(--red-bg)] px-3 py-2">
                  <p className="text-[11.5px] font-semibold text-[var(--red)]">
                    标准表有 {localMissing.length} 项在结果表里找不到列，请核对后重新上传，或把某一列指给它们：
                  </p>
                  <p className="mt-1 break-words text-[11.5px] leading-relaxed text-[var(--red)]">
                    {localMissing.join('、')}
                  </p>
                </div>
              )}

              {preview.conflicts.length > 0 && (
                <div>
                  <p className="text-[12px] font-semibold text-[var(--text-primary)]">
                    标准表与结果表有 {preview.conflicts.length} 处限值不一致，请选择以哪一份为准：
                  </p>
                  <div className="mt-1.5 max-h-[220px] overflow-y-auto rounded-lg border border-[var(--border-default)] bg-white">
                    {preview.conflicts.map((conflict) => {
                      const key = `${conflict.column_index}|${conflict.layer}`
                      const chosen = resolutions[key]
                      const mustChoose = conflict.severity === 'numeric'
                      return (
                        <div
                          key={key}
                          className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2 last:border-b-0"
                        >
                          <span className="min-w-0 flex-1 break-words text-[11.5px] text-[var(--text-secondary)]">
                            {conflict.item_name} · {conflict.layer_label}
                            <span className="block text-[11px] text-[var(--text-tertiary)]">
                              标准表：{conflict.docx_text || '—'} ｜ 结果表：{conflict.excel_text || '—'}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => chooseResolution(key, 'docx')}
                            className={`h-7 flex-none cursor-pointer rounded-md border px-2 text-[11.5px] ${
                              chosen === 'docx'
                                ? 'border-[var(--ok-600)] bg-[var(--ok-50)] font-semibold text-[var(--ok-600)]'
                                : 'border-[var(--border-default)] text-[var(--text-secondary)]'
                            }`}
                          >
                            用标准表
                          </button>
                          <button
                            type="button"
                            onClick={() => chooseResolution(key, 'excel')}
                            className={`h-7 flex-none cursor-pointer rounded-md border px-2 text-[11.5px] ${
                              chosen === 'excel'
                                ? 'border-[var(--ok-600)] bg-[var(--ok-50)] font-semibold text-[var(--ok-600)]'
                                : 'border-[var(--border-default)] text-[var(--text-secondary)]'
                            }`}
                          >
                            用结果表
                          </button>
                          {!chosen && mustChoose && (
                            <span className="text-[10.5px] text-[var(--warn-600)]">必选</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {preview.blocked_reasons.filter((reason) => !reason.startsWith('还有')).length > 0 && (
                <div className="rounded-lg border border-[var(--red-border)] bg-[var(--red-bg)] px-3 py-2">
                  {preview.blocked_reasons
                    .filter((reason) => !reason.startsWith('还有'))
                    .map((reason) => (
                      <p key={reason} className="text-[11.5px] leading-relaxed text-[var(--red)]">
                        {reason}
                      </p>
                    ))}
                </div>
              )}

              {error ? <ErrorAlert error={error} /> : null}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPreview(null)
                  setResolutions({})
                  setManualMappings({})
                  setIgnoredColumns([])
                  setManualLimits({})
                }}
                disabled={busy}
                className="cursor-pointer rounded-lg border border-[var(--border-default)] bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--text-secondary)] disabled:cursor-not-allowed"
              >
                返回修改
              </button>
              <button
                type="button"
                onClick={() => void confirm()}
                disabled={!canConfirm}
                className="cursor-pointer rounded-lg px-3.5 py-1.5 text-[12.5px] font-bold !text-white disabled:cursor-not-allowed disabled:bg-gray-300"
                style={{
                  background: canConfirm ? 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))' : undefined,
                  color: 'var(--brand-on-primary)',
                }}
              >
                {busy
                  ? '创建中…'
                  : unresolvedConflicts.length > 0
                    ? `还有 ${unresolvedConflicts.length} 处未裁定`
                    : localPending > 0
                      ? `还有 ${localPending} 列未处理`
                      : localMissing.length > 0
                        ? '标准表有项目缺列'
                        : '确认创建'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
