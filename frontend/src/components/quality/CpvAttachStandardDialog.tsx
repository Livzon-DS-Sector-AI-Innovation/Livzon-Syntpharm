'use client'

import { queryKeys } from '@/lib/query/keys'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useState } from 'react'
import { Modal } from 'antd'
import { useQuery } from '@tanstack/react-query'
import {
  attachCpvStandardServer,
  fetchQcProductItemsServer,
  fetchQcStandardsServer,
  searchQcProductsServer,
} from '@/actions/quality-cpv'
import type { QcProductItemOption } from '@/types/quality-cpv'

interface CpvAttachStandardDialogProps {
  isOpen: boolean
  productId: string
  /** 为空表示原质检品种已删：首次关联时先选品种 */
  qcProductId: string | null
  /** 已关联的标准代码，用于从可选列表里排除 */
  attachedCodes: string[]
  onClose: () => void
  onDone: () => void
}

const BRAND = 'var(--brand-primary)'

/**
 * 给已有品种关联其他质量标准。
 *
 * 新建品种时只绑一个标准；其余标准在这里追加，
 * 并可为该标准单独勾选纳入 CQA 的检验项目（标准级隔离）。
 */
export function CpvAttachStandardDialog({
  isOpen,
  productId,
  qcProductId,
  attachedCodes,
  onClose,
  onDone,
}: CpvAttachStandardDialogProps) {
  const [standards, setStandards] = useState<{ id: string; code: string; name: string }[]>([])
  const [loadingStandards, setLoadingStandards] = useState(false)
  const [pickedId, setPickedId] = useState('')
  const [items, setItems] = useState<QcProductItemOption[]>([])
  const [loadingItems, setLoadingItems] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [loaded, setLoaded] = useState(false)
  // 指针为空时先选品种；选中后与 qcProductId 等价
  const [activeQcProductId, setActiveQcProductId] = useState(qcProductId ?? '')
  // 可选质量检验品种交给 React Query：打开弹窗且原指针为空时自动拉取，不再用 effect + setState
  const qcOptionsQuery = useQuery({
    queryKey: queryKeys.cpvAttachProductOptions,
    queryFn: async () => {
      const rows = await searchQcProductsServer()
      return rows.map((row) => ({ id: row.id, name: row.name }))
    },
    enabled: isOpen && !qcProductId,
    staleTime: 0,
  })
  const qcOptions = qcOptionsQuery.data ?? []
  const loadingOptions = qcOptionsQuery.isPending && isOpen && !qcProductId

  async function loadStandards() {
    if (!activeQcProductId) {
      setError('请先选择质量检验品种')
      return
    }
    setLoadingStandards(true)
    setError(null)
    try {
      const rows = await fetchQcStandardsServer(activeQcProductId)
      // 已关联的代码排除，避免重复添加
      setStandards(rows.filter((row) => !attachedCodes.includes(row.code)))
    } catch (err) {
      console.error(err)
      setError('可选标准加载失败，请稍后重试')
    } finally {
      setLoadingStandards(false)
      setLoaded(true)
    }
  }

  async function pick(standardId: string) {
    setPickedId(standardId)
    setLoadingItems(true)
    setError(null)
    try {
      const rows = await fetchQcProductItemsServer(activeQcProductId, standardId)
      const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order)
      setItems(sorted)
      // 只回显该标准已勾过的项目；从未配置就保持全空，由用户自己逐项选择
      setSelected(sorted.filter((item) => item.is_cqa).map((item) => item.id))
    } catch (err) {
      console.error(err)
      setError('该标准的检验项目加载失败')
    } finally {
      setLoadingItems(false)
    }
  }

  async function submit() {
    if (!pickedId) return
    setSaving(true)
    setError(null)
    try {
      await attachCpvStandardServer(productId, {
        standard_id: pickedId,
        cqa_item_ids: selected,
        // 指针为空时后端要靠它把品种写回
        qc_product_id: activeQcProductId || undefined,
      })
      setPickedId('')
      setItems([])
      setSelected([])
      setLoaded(false)
      setStandards([])
      onDone()
      onClose()
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  if (!isOpen) return null

  return (
    <Modal
      open={isOpen}
      onCancel={onClose}
      footer={null}
      closable={false}
      centered
      width={560}
      maskClosable={!saving}
      keyboard={!saving}
      styles={{ body: { padding: 0 } }}
    >
      <div className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[15px] font-extrabold text-[var(--text-primary)]">关联质量标准</h3>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              为这个品种追加标准，并单独配置该标准下纳入 CQA 的检验项目；已有标准不受影响。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        {!qcProductId && (
          <div className="mt-4 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[11.5px] font-semibold text-[var(--warn-600)]">
              原绑定的质量检验品种已删除，请重新选择
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <select
                value={activeQcProductId}
                onChange={(event) => {
                  setActiveQcProductId(event.target.value)
                  setStandards([])
                  setPickedId('')
                  setItems([])
                  setSelected([])
                  setLoaded(false)
                }}
                onFocus={() => {
                  if (qcOptions.length === 0 && !loadingOptions) void qcOptionsQuery.refetch()
                }}
                className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-default)] bg-white px-2 text-[12.5px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              >
                <option value="">
                  {loadingOptions ? '加载中…' : '选择质量检验品种'}
                </option>
                {qcOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {!loaded && (
          <button
            type="button"
            onClick={() => void loadStandards()}
            disabled={loadingStandards}
            className="mt-4 w-full cursor-pointer rounded-lg border border-dashed border-[var(--brand-border-tint)] py-2.5 text-[12.5px] font-semibold text-[var(--brand-primary)] disabled:cursor-not-allowed"
            style={{ color: BRAND }}
          >
            {loadingStandards ? '加载中…' : '查看可关联的标准'}
          </button>
        )}

        {loaded && standards.length === 0 && (
          <p className="mt-4 rounded-lg border border-dashed border-[var(--border-default)] px-3 py-6 text-center text-[12px] text-[var(--text-tertiary)]">
            该检验品种下的标准都已关联。如需新的标准，请先在质量检验台账里新增。
          </p>
        )}

        {standards.length > 0 && (
          <div className="mt-4">
            <p className="mb-1.5 text-[11.5px] text-[var(--text-secondary)]">选择要关联的标准</p>
            <div className="grid max-h-[168px] grid-cols-3 gap-2 overflow-y-auto pr-0.5">
              {standards.map((standard) => {
                const active = standard.id === pickedId
                return (
                  <button
                    key={standard.id}
                    type="button"
                    onClick={() => void pick(standard.id)}
                    title={standard.name}
                    className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border px-2 py-2 ${
                      active
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-tint)]'
                        : 'border-[var(--border-default)] bg-white hover:border-[var(--brand-border-tint)]'
                    }`}
                  >
                    <span
                      className={`w-full truncate text-center text-[12.5px] font-bold ${
                        active ? 'text-[var(--brand-primary)]' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {standard.code}
                    </span>
                    <span className="w-full truncate text-center text-[10.5px] text-[var(--text-tertiary)]">
                      {standard.name && standard.name !== standard.code ? standard.name : '\u00a0'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {pickedId && (
          <>
            <div className="mt-3 flex items-center justify-between text-[11.5px] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">选择该标准下纳入 CQA 的项目</span>
              <span className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelected(items.map((item) => item.id))}
                  className="cursor-pointer rounded border border-[var(--border-default)] px-2 py-0.5 text-[10.5px] font-semibold hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                >
                  全选
                </button>
                <button
                  type="button"
                  onClick={() => setSelected([])}
                  className="cursor-pointer rounded border border-[var(--border-default)] px-2 py-0.5 text-[10.5px] font-semibold hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                >
                  清空
                </button>
              </span>
            </div>

            <div className="mt-2 max-h-[260px] overflow-y-auto rounded-xl border border-[var(--border-default)]">
              {loadingItems ? (
                <p className="px-3 py-6 text-center text-[11.5px] text-[var(--text-tertiary)]">正在加载项目…</p>
              ) : items.length === 0 ? (
                <p className="px-3 py-6 text-center text-[11.5px] text-[var(--text-tertiary)]">
                  该标准下没有检验项目
                </p>
              ) : (
                items.map((item) => {
                  const checked = selected.includes(item.id)
                  return (
                    <label
                      key={item.id}
                      className={`grid cursor-pointer grid-cols-[16px_1fr_auto] items-center gap-2.5 border-b border-[var(--border-subtle)] px-3 py-2 last:border-b-0 hover:bg-[var(--bg-surface)] ${
                        checked ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) =>
                          setSelected((prev) =>
                            event.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id),
                          )
                        }
                        className="accent-[var(--brand-primary)]"
                      />
                      <span className="min-w-0 flex-1 break-words text-[12.5px]">{item.item_name}</span>
                      {item.cqa_group && item.cqa_group !== item.item_name && (
                        <span className="flex-none rounded bg-[var(--brand-tint)] px-1.5 py-0.5 text-[9.5px] text-[var(--brand-primary)]">
                          {item.cqa_group}
                        </span>
                      )}
                    </label>
                  )
                })
              )}
            </div>

            <div className="mt-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2 text-[11.5px] text-[var(--text-secondary)]">
              已选 <b style={{ color: BRAND }}>{selected.length}</b> 项
            </div>
          </>
        )}

        {error ?? qcOptionsQuery.error ? <ErrorAlert error={error ?? qcOptionsQuery.error} className="mt-2" /> : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-[var(--border-default)] px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!pickedId || saving}
            className="cursor-pointer rounded-lg px-3.5 py-1.5 text-[12.5px] font-bold !text-white disabled:cursor-not-allowed disabled:bg-gray-300"
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))', color: 'var(--brand-on-primary)' }}
          >
            {saving ? '关联中…' : '关联并保存 CQA'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
