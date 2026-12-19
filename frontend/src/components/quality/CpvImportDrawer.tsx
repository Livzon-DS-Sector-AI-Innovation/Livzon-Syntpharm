'use client'

import { Drawer } from 'antd'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useState, useRef } from "react"
import { previewCpvImport, confirmCpvImport } from "@/actions/quality-cpv"
import { CpvImportColumn, CpvImportPreview } from "@/types/quality-cpv"

interface CpvImportDrawerProps {
  isOpen: boolean
  onClose: () => void
  productId: string
  productName: string
  dataType: "CPP" | "CQA"
  onSuccess: () => void
}

const modeLabels: Record<"create" | "overwrite", { label: string; desc: string }> = {
  create: { label: "追加导入", desc: "仅导入新批次，已存在的批号将被跳过" },
  overwrite: { label: "覆盖导入", desc: "清空该产品当前类型的历史批次后重新导入" },
}

export function CpvImportDrawer({ isOpen, onClose, productId, productName, dataType, onSuccess }: CpvImportDrawerProps) {
  const [importMode, setImportMode] = useState<"create" | "overwrite">("create")
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<CpvImportPreview | null>(null)
  const [columns, setColumns] = useState<CpvImportColumn[]>([])
  const [previewing, setPreviewing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [skipErrors, setSkipErrors] = useState(false)
  const [errorMsg, setErrorMsg] = useState<unknown>(null)
  const [successMsg, setSuccessMsg] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)

  function resetState() {
    setFile(null)
    setPreview(null)
    setPreviewing(false)
    setImporting(false)
    setSkipErrors(false)
    setErrorMsg(null)
    setSuccessMsg("")
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  function handleClose() {
    resetState()
    onClose()
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0]
    if (!selected) return
    if (!selected.name.endsWith(".xlsx") && !selected.name.endsWith(".xls")) {
      setErrorMsg("请上传 Excel 文件（.xlsx 或 .xls）")
      return
    }
    setErrorMsg(null)
    setFile(selected)
    setPreview(null)
  }

  async function handlePreview() {
    if (!file) { setErrorMsg("请先选择文件"); return }
    setPreviewing(true)
    setErrorMsg(null)
    try {
      const result = await previewCpvImport(file, productId, dataType, importMode)
      setPreview(result)
      setColumns(result.columns ?? [])
    } catch (err: unknown) {
      setErrorMsg(err)
    } finally {
      setPreviewing(false)
    }
  }

  async function handleConfirm() {
    if (!file) { setErrorMsg("请先选择文件"); return }
    setImporting(true)
    setErrorMsg(null)
    try {
      const task = await confirmCpvImport(
        file,
        productId,
        dataType,
        importMode,
        file.name,
        skipErrors,
        columns.length ? JSON.stringify(columns) : undefined
      )
      setSuccessMsg(`导入成功：${task.success_rows} 行成功，${task.failed_rows} 行失败`)
      setTimeout(() => {
        handleClose()
        onSuccess()
      }, 1500)
    } catch (err: unknown) {
      setErrorMsg(err)
    } finally {
      setImporting(false)
    }
  }

  function patchColumn(index: number, values: Partial<CpvImportColumn>) {
    setColumns((prev) => prev.map((column, i) => (i === index ? { ...column, ...values } : column)))
  }

  return (
    <Drawer
      open={isOpen}
      onClose={handleClose}
      placement="right"
      width={880}
      closable={false}
      styles={{ body: { padding: 0 } }}
    >
      <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-default)]">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">上传 Excel</h2>
            <button onClick={handleClose} className="text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] text-xl leading-none">&times;</button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {/* Info */}
            <div className="bg-[var(--bg-surface)] rounded-lg p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">产品</span>
                <span className="font-medium text-[var(--text-primary)]">{productName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">数据类型</span>
                <span className={`px-2 py-0.5 text-xs rounded-full font-semibold ${dataType === "CPP" ? "bg-[var(--sem-info-bg)] text-[var(--sem-info)]" : "bg-[var(--ok-50)] text-[var(--ok-600)]"}`}>{dataType}</span>
              </div>
            </div>

            {/* Import Mode */}
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">导入模式</label>
              <div className="space-y-2">
                {(Object.keys(modeLabels) as Array<keyof typeof modeLabels>).map((mode) => (
                  <label key={mode} className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${importMode === mode ? "border-[var(--brand-primary)] bg-[var(--brand-tint)]" : "border-[var(--border-default)] hover:border-[var(--border-default)]"}`}>
                    <input
                      type="radio"
                      name="importMode"
                      value={mode}
                      checked={importMode === mode}
                      onChange={() => { setImportMode(mode); setPreview(null) }}
                      className="mt-0.5 accent-[var(--brand-primary)]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">{modeLabels[mode].label}</div>
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5">{modeLabels[mode].desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* File Selector */}
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">选择文件</label>
              <div className="border-2 border-dashed border-[var(--border-default)] rounded-lg p-6 text-center hover:border-[var(--brand-primary)] transition-colors">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleFileChange}
                  className="hidden"
                  id="cpv-file-input"
                />
                <label htmlFor="cpv-file-input" className="cursor-pointer">
                  <div className="text-3xl mb-2">📄</div>
                  <div className="text-sm text-[var(--text-secondary)]">
                    {file ? file.name : "点击选择 Excel 文件"}
                  </div>
                </label>
              </div>
            </div>

            {/* Error Message */}
            {errorMsg ? <ErrorAlert error={errorMsg} /> : null}

            {/* Success Message */}
            {successMsg && (
              <div className="bg-[var(--ok-50)] border border-[var(--sem-success-bd)] text-[var(--ok-600)] text-sm rounded-lg p-3">
                {successMsg}
              </div>
            )}

            {/* Simplified Preview Results */}
            {preview && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">导入预览</h3>
                <div className="bg-[var(--bg-surface)] rounded-lg p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">产品名称</span>
                    <span className="font-medium text-[var(--text-primary)]">{productName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">数据类型</span>
                    <span className="font-medium text-[var(--text-primary)]">{dataType}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">导入模式</span>
                    <span className="font-medium text-[var(--text-primary)]">{modeLabels[importMode].label}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">文件名</span>
                    <span className="font-medium text-[var(--text-primary)] truncate ml-4">{file?.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">可导入行数</span>
                    <span className="font-bold text-[var(--ok-600)]">{preview.valid_rows}</span>
                  </div>
                  {preview.error_rows.length > 0 && (
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">错误行数</span>
                      <span className="font-bold text-[var(--red)]">{preview.error_rows.length}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">将新建 / 复用参数</span>
                    <span className="font-bold text-[var(--text-primary)]">
                      {preview.will_create_count} / {preview.will_reuse_count}
                    </span>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-[var(--text-primary)]">列映射</h4>
                  <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                    系统已自动识别下表各列，无需修改、直接确认即可导入；如需修正可改名、改单位或取消勾选。
                  </p>
                </div>
                <div className="max-h-[48vh] min-h-[280px] overflow-auto rounded-lg border border-[var(--border-default)]">
                  <table className="w-full min-w-[820px] text-[12.5px]">
                    <thead className="sticky top-0 z-10 bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">启用</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">原表头</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">参数名</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">单位</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">动作</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">限值</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">样本值</th>
                      </tr>
                    </thead>
                    <tbody>
                      {columns.map((column, index) => {
                        const isMeasure = column.kind === 'measure'
                        const actionLabel =
                          column.action === 'create'
                            ? '新建'
                            : column.action === 'reuse'
                              ? '复用'
                              : column.action === 'limit'
                                ? '限值列'
                                : column.action === 'batch'
                                  ? '批号'
                                  : column.action === 'date'
                                    ? '日期'
                                    : '忽略'
                        return (
                          <tr key={column.column_index} className={column.enabled ? '' : 'opacity-40'}>
                            <td className="px-2 py-1 text-center">
                              <input
                                type="checkbox"
                                checked={column.enabled}
                                disabled={!isMeasure}
                                onChange={(event) => patchColumn(index, { enabled: event.target.checked })}
                                className="accent-[var(--brand-primary)]"
                              />
                            </td>
                            <td className="min-w-[160px] break-words px-3 py-2 text-center" title={column.raw_header}>
                              {column.raw_header}
                            </td>
                            <td className="px-3 py-2 text-center">
                              {isMeasure ? (
                                <input
                                  value={column.param_name ?? ''}
                                  onChange={(event) => patchColumn(index, { param_name: event.target.value })}
                                  className="h-8 w-[120px] rounded border border-[var(--border-default)] px-1.5 text-center"
                                />
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-3 py-2 text-center">
                              {isMeasure ? (
                                <input
                                  value={column.unit ?? ''}
                                  onChange={(event) => patchColumn(index, { unit: event.target.value })}
                                  className="h-8 w-[72px] rounded border border-[var(--border-default)] px-1.5 text-center"
                                />
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-center">{actionLabel}</td>
                            <td className="min-w-[110px] whitespace-nowrap px-3 py-2 text-center text-[var(--text-secondary)]">
                              {isMeasure ? `${column.lower_limit ?? '—'} ~ ${column.upper_limit ?? '—'}` : '—'}
                            </td>
                            <td
                              className="max-w-[240px] break-words px-3 py-2 text-center text-[var(--text-secondary)]"
                              title={column.sample_values.join(' / ')}
                            >
                              {column.sample_values.slice(0, 3).join(' / ') || '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {preview.unmatched_columns.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-lg p-3">
                    未匹配的列：{preview.unmatched_columns.join("、")}
                  </div>
                )}

                {preview.error_rows.length > 0 && (
                  <div className="bg-[var(--red-bg)] border border-[var(--red-border)] text-[var(--red)] text-sm rounded-lg p-3 space-y-1">
                    <div>以下行存在错误，修正后可重新预览：</div>
                    {preview.error_rows.slice(0, 5).map((row) => (
                      <div key={row.row_number}>
                        第 {row.row_number} 行：{row.error_message}
                      </div>
                    ))}
                    {preview.error_rows.length > 5 && <div>……共 {preview.error_rows.length} 行有误</div>}
                    <label className="flex items-center gap-2 pt-1 text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={skipErrors}
                        onChange={(e) => setSkipErrors(e.target.checked)}
                        className="accent-[var(--red)]"
                      />
                      跳过错误行，仅导入可用的 {preview.valid_rows} 行
                    </label>
                  </div>
                )}

                {importMode === "overwrite" && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-800 text-sm rounded-lg p-3">
                    ⚠️ 覆盖导入会清空当前产品当前数据类型下的历史数据，再导入本文件，请谨慎确认。
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-[var(--border-default)] flex gap-3">
            <button
              onClick={handleClose}
              className="px-4 py-2 border border-[var(--border-default)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--bg-hover)] text-sm font-medium"
              disabled={importing}
            >
              取消
            </button>
            <button
              onClick={handlePreview}
              disabled={!file || previewing || importing}
              className="flex-1 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-bold !text-white hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              style={{ color: 'var(--brand-on-primary)' }}
            >
              {previewing ? "预览中..." : "预览数据"}
            </button>
            {preview && preview.valid_rows > 0 && (
              <button
                onClick={handleConfirm}
                disabled={importing}
                className={`flex-1 rounded-lg px-4 py-2 text-sm font-bold !text-white disabled:cursor-not-allowed disabled:opacity-50 ${
                  importMode === "overwrite" ? "bg-[var(--red)] hover:bg-[var(--red)]" : "bg-[var(--ok-600)] hover:bg-[var(--ok-600)]"
                }`}
                style={{ color: 'var(--brand-on-primary)' }}
              >
                {importing ? "导入中..." : "确认导入"}
              </button>
            )}
          </div>
        </div>
    </Drawer>
  )
}
