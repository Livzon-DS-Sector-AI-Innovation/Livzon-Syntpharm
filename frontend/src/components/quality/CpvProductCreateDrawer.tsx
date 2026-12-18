'use client'

import { queryKeys } from '@/lib/query/keys'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createCpvProduct, fetchQcProductItemsServer, searchQcProductsServer } from '@/actions/quality-cpv'
import type { CpvQcProductCandidate, QcProductItemOption } from '@/types/quality-cpv'

interface CpvProductCreateDrawerProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

const BRAND = 'var(--brand-primary)'

/** 一组配置：一个标准 + 该标准下勾选的检验项目 */
interface StandardBlock {
  key: string
  code: string
  itemIds: string[]
  items: QcProductItemOption[]
  loading: boolean
  error: string
}

/** 考察项归组以后端下发的 cqa_group 为准，前端不再自行推断，避免两处口径分叉 */
function groupNameOf(item: QcProductItemOption): string {
  return item.cqa_group || item.item_name
}

function blockGroupCount(block: StandardBlock): number {
  const groups = new Set<string>()
  for (const id of block.itemIds) {
    const item = block.items.find((entry) => entry.id === id)
    if (item) groups.add(groupNameOf(item))
  }
  return groups.size
}

export function CpvProductCreateDrawer({ isOpen, onClose, onSuccess }: CpvProductCreateDrawerProps) {
  const [keyword, setKeyword] = useState('')
  const [picked, setPicked] = useState<CpvQcProductCandidate | null>(null)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<unknown>(null)
  // 多组「标准 + 考察项」；新建时至少一组，可追加其他标准
  const [blocks, setBlocks] = useState<StandardBlock[]>([])

  const standardIdOf = (code: string): string | null =>
    picked?.standards.find((standard) => standard.code === code)?.id ?? null

  /** 拉某个标准下的检验项目；已配置过 CQA 就回显，否则默认全选 */
  async function loadBlockItems(key: string, qcProductId: string, standardId: string | null) {
    setBlocks((prev) => prev.map((b) => (b.key === key ? { ...b, loading: true, error: '' } : b)))
    try {
      const rows = await fetchQcProductItemsServer(qcProductId, standardId)
      const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order)
      // 只回显该标准已勾过的项目；从未配置就保持全空，由用户自己勾选
      const marked = sorted.filter((item) => item.is_cqa)
      setBlocks((prev) =>
        prev.map((b) =>
          b.key === key
            ? {
                ...b,
                items: sorted,
                itemIds: marked.map((item) => item.id),
                loading: false,
                error: '',
              }
            : b,
        ),
      )
    } catch (err) {
      console.error(err)
      setBlocks((prev) =>
        prev.map((b) =>
          b.key === key ? { ...b, loading: false, error: '检验项目加载失败，可先创建品种、稍后再配置' } : b,
        ),
      )
    }
  }

  function addBlock(code?: string) {
    if (!picked) return
    const used = new Set(blocks.map((b) => b.code))
    const nextCode = code ?? picked.std_codes.find((entry) => !used.has(entry)) ?? ''
    const key = `blk-${Date.now()}-${blocks.length}`
    setBlocks((prev) => [...prev, { key, code: nextCode, itemIds: [], items: [], loading: true, error: '' }])
    void loadBlockItems(key, picked.id, standardIdOf(nextCode))
  }

  function removeBlock(key: string) {
    setBlocks((prev) => prev.filter((b) => b.key !== key))
  }

  function changeBlockStd(key: string, code: string) {
    if (!picked) return
    // 换标准先清空该项目集合，避免把上一个标准的项目带过去
    setBlocks((prev) =>
      prev.map((b) => (b.key === key ? { ...b, code, itemIds: [], items: [], loading: true, error: '' } : b)),
    )
    void loadBlockItems(key, picked.id, standardIdOf(code))
  }

  function toggleBlockItem(key: string, itemId: string, checked: boolean) {
    setBlocks((prev) =>
      prev.map((b) =>
        b.key === key
          ? { ...b, itemIds: checked ? [...b.itemIds, itemId] : b.itemIds.filter((id) => id !== itemId) }
          : b,
      ),
    )
  }

  function setBlockItems(key: string, ids: string[]) {
    setBlocks((prev) => prev.map((b) => (b.key === key ? { ...b, itemIds: ids } : b)))
  }

  // 输入防抖：只维护「防抖后的关键字」，真正的取数交给 React Query
  const [debouncedKeyword, setDebouncedKeyword] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKeyword(keyword), 300)
    return () => clearTimeout(timer)
  }, [keyword])

  const candidatesQuery = useQuery({
    queryKey: queryKeys.cpvQcProductSearch(debouncedKeyword),
    queryFn: () => searchQcProductsServer(debouncedKeyword || undefined),
    enabled: isOpen,
    staleTime: 0,
  })
  const candidates = candidatesQuery.data ?? []
  const loading = candidatesQuery.isPending && isOpen
  const loadError = candidatesQuery.error

  function reset() {
    setKeyword('')
    setDebouncedKeyword('')
    setPicked(null)
    setBlocks([])
    setErrorMsg(null)
  }

  function pick(candidate: CpvQcProductCandidate) {
    setPicked(candidate)
    setBlocks([])
    setErrorMsg(null)
    // 默认给出一组：标准取第一个，项目异步拉取
    const firstCode = candidate.std_codes[0] ?? ''
    const key = `blk-${Date.now()}-0`
    setBlocks([{ key, code: firstCode, itemIds: [], items: [], loading: true, error: '' }])
    const firstStandardId = candidate.standards.find((standard) => standard.code === firstCode)?.id ?? null
    void loadBlockItems(key, candidate.id, firstStandardId)
  }

  /** 更换/取消品种：清掉已配的所有组 */
  function clearPicked() {
    setPicked(null)
    setBlocks([])
  }

  const canSubmit = Boolean(picked) && blocks.length > 0 && blocks.every((b) => b.code !== '')
  const totalGroups = useMemo(() => blocks.reduce((sum, block) => sum + blockGroupCount(block), 0), [blocks])

  async function handleCreate() {
    if (!picked || !canSubmit) return
    setSaving(true)
    setErrorMsg(null)
    try {
      const payloadBlocks = blocks
        .map((block) => {
          const standardId = standardIdOf(block.code)
          return standardId
            ? { standard_id: standardId, cqa_item_ids: block.items.length > 0 ? block.itemIds : [] }
            : null
        })
        .filter((entry): entry is { standard_id: string; cqa_item_ids: string[] } => entry !== null)

      await createCpvProduct({
        qc_product_id: picked.id,
        standard_ids: payloadBlocks.map((entry) => entry.standard_id),
        name: picked.name,
        standard_cqa: payloadBlocks,
      })
      reset()
      onSuccess()
      onClose()
    } catch (err) {
      console.error(err)
      setErrorMsg(err)
    } finally {
      setSaving(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-sm">
      <div className="flex h-full w-[560px] max-w-[94vw] flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-default)] bg-gradient-to-br from-[var(--brand-tint-hover)] to-[var(--brand-tint)] px-6 py-5">
          <div>
            <h3 className="text-base font-extrabold text-[var(--text-primary)]">新建品种</h3>
            <p className="mt-1 text-[11.5px] text-[var(--text-secondary)]">
              从质量检验台账检索并绑定已有品种，不再维护独立台账
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 cursor-pointer rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="mb-3 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.14em] text-[var(--brand-primary)]">
            <span className="h-0.5 w-4 rounded bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-hover)]" />
            选择品种
          </div>

          <label className="text-xs font-semibold text-[var(--text-secondary)]">
            检索检验品种 <span className="text-[var(--red)]">*</span>
          </label>
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="输入品种名称或缩写检索"
            className="mt-1 h-9 w-full rounded-lg border border-[var(--border-default)] px-3 text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/10"
          />

          {picked ? (
            <div className="mt-3 flex items-center gap-3 rounded-xl border border-[var(--brand-border-tint)] bg-gradient-to-br from-[var(--bg-surface)] to-[var(--brand-tint)] px-3.5 py-3">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-[10px] text-[12.5px] font-extrabold text-white"
                style={{ background: 'linear-gradient(135deg,var(--brand-primary),var(--brand-hover))' }}
              >
                {picked.abbr}
              </span>
              <div className="min-w-0">
                <div className="text-[13.5px] font-extrabold text-[var(--text-primary)]">
                  {picked.name}
                  <span className="ml-2 text-[10px] font-bold text-[var(--ok-600)]">已自动带入</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-[var(--text-tertiary)]">
                  缩写 {picked.abbr} · 在库 {picked.batch_count} 批 · 标准{' '}
                  {picked.std_codes.join(' · ') || '未维护'}
                </div>
              </div>
              <button
                type="button"
                onClick={clearPicked}
                className="ml-auto cursor-pointer rounded-md border border-[var(--brand-tint)] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[var(--brand-primary)]"
              >
                更换
              </button>
            </div>
          ) : (
            <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-[var(--border-default)]">
              {loading && <div className="px-3 py-6 text-center text-xs text-[var(--text-tertiary)]">检索中…</div>}
              {!loading && loadError ? (
                <ErrorAlert error={loadError} className="m-2" />
              ) : null}
              {!loading && !loadError && candidates.length === 0 && (
                <div className="px-3 py-6 text-center text-xs text-[var(--text-tertiary)]">
                  检验台账中未找到匹配品种
                  <br />
                  请先在质量报表模块建档该品种
                </div>
              )}
              {!loading &&
                candidates.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() => pick(candidate)}
                    className="flex w-full cursor-pointer items-center gap-3 border-b border-[var(--border-subtle)] px-3 py-2.5 text-left last:border-b-0 hover:bg-[var(--brand-tint-hover)]"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--brand-tint)] text-[10.5px] font-extrabold text-[var(--brand-primary)]">
                      {candidate.abbr}
                    </span>
                    <div>
                      <div className="text-[12.5px] font-bold text-[var(--text-primary)]">{candidate.name}</div>
                      <div className="text-[10.5px] text-[var(--text-tertiary)]">
                        {candidate.std_codes.join(' · ') || '未维护标准'} ｜ {candidate.batch_count} 批
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          )}

          <div className="mb-2 mt-6 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.14em] text-[var(--brand-primary)]">
            <span className="h-0.5 w-4 rounded bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-hover)]" />
            标准与 CQA 考察项
          </div>
          <p className="mb-3 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            每组选一个标准，下面勾选的项目只挂在该标准下；标准之间互相隔离，同一项目可在多个标准下分别考察。
          </p>

          {!picked && (
            <div className="rounded-xl border border-dashed border-[var(--border-default)] px-3 py-4 text-center text-[11px] text-[var(--text-tertiary)]">
              先选择品种，将列出其标准与检验项目
            </div>
          )}

          {blocks.map((block, index) => {
            const usedByOthers = new Set(blocks.filter((b) => b.key !== block.key).map((b) => b.code))
            return (
              <div
                key={block.key}
                className="mb-2.5 rounded-xl border border-[var(--border-default)] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(31,41,55,0.04)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 rounded bg-[var(--brand-tint)] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[var(--brand-primary)]">
                      第 {index + 1} 组
                    </span>
                    {(picked?.std_codes ?? []).map((code) => {
                      const active = block.code === code
                      const disabled = usedByOthers.has(code)
                      return (
                        <button
                          key={code}
                          type="button"
                          disabled={disabled}
                          onClick={() => changeBlockStd(block.key, code)}
                          title={disabled ? '该标准已在其他组中使用' : undefined}
                          className={`rounded-lg border px-3 py-1 text-[12px] font-semibold ${
                            active
                              ? 'cursor-pointer border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]'
                              : disabled
                                ? 'cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-disabled)]'
                                : 'cursor-pointer border-[var(--border-default)] bg-white text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)]'
                          }`}
                        >
                          {code}
                        </button>
                      )
                    })}
                    {!block.code && <span className="text-[11px] text-[var(--text-tertiary)]">该品种没有可选标准</span>}
                  </div>
                  {blocks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeBlock(block.key)}
                      className="cursor-pointer text-[11px] font-semibold text-[var(--text-tertiary)] hover:text-[var(--red)]"
                    >
                      删除这组
                    </button>
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>
                    已选 <b className="text-[var(--brand-primary)]">{block.itemIds.length}</b> 项 · 将生成{' '}
                    <b className="text-[var(--brand-primary)]">{blockGroupCount(block)}</b> 个考察项
                  </span>
                  {block.items.length > 0 && (
                    <span className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setBlockItems(
                            block.key,
                            block.items.map((item) => item.id),
                          )
                        }
                        className="cursor-pointer rounded-md border border-[var(--border-default)] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                      >
                        全选
                      </button>
                      <button
                        type="button"
                        onClick={() => setBlockItems(block.key, [])}
                        className="cursor-pointer rounded-md border border-[var(--border-default)] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                      >
                        清空
                      </button>
                    </span>
                  )}
                </div>

                {block.loading && (
                  <div className="mt-2 rounded-lg border border-[var(--border-default)] px-3 py-3 text-center text-[11px] text-[var(--text-tertiary)]">
                    加载检验项目…
                  </div>
                )}
                {!block.loading && block.error && (
                  <div className="mt-2 rounded-lg border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3 py-2 text-[11px] text-[var(--warn-600)]">
                    {block.error}
                  </div>
                )}
                {!block.loading && !block.error && block.items.length === 0 && (
                  <div className="mt-2 rounded-lg border border-dashed border-[var(--border-default)] px-3 py-3 text-center text-[11px] text-[var(--text-tertiary)]">
                    该标准下没有检验项目
                  </div>
                )}
                {!block.loading && !block.error && block.items.length > 0 && (
                  <div className="mt-2 max-h-[220px] overflow-y-auto rounded-lg border border-[var(--border-default)]">
                    {block.items.map((item) => {
                      const checked = block.itemIds.includes(item.id)
                      return (
                        <label
                          key={item.id}
                          className={`flex cursor-pointer items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2 last:border-b-0 hover:bg-[var(--bg-surface)] ${
                            checked ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => toggleBlockItem(block.key, item.id, event.target.checked)}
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
                    })}
                  </div>
                )}
              </div>
            )
          })}

          {picked && (
            <button
              type="button"
              onClick={() => addBlock()}
              className="w-full cursor-pointer rounded-xl border border-dashed border-[var(--brand-border-tint)] bg-[var(--bg-surface)] py-2 text-[12px] font-semibold text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
            >
              ＋ 关联其他标准
            </button>
          )}

          {picked && blocks.length > 0 && (
            <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">
              共 {blocks.length} 个标准 · 合计 {totalGroups} 个考察项
            </p>
          )}

          <div className="mt-5 rounded-xl border border-[var(--brand-tint)] bg-[var(--brand-tint-hover)] px-3.5 py-3 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
            <div className="mb-2 flex gap-2">
              <span className="rounded bg-[var(--brand-tint)] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[var(--brand-primary)]">
                CQA
              </span>
              <span>检验数据自动同步自质量检验台账；限值（法定/内控/3σ）直接引用台账中该标准的值。</span>
            </div>
            <div className="flex gap-2">
              <span className="rounded bg-[var(--ok-50)] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[var(--ok-600)]">
                CPP
              </span>
              <span>工艺参数来自车间 Excel 上传，创建后可跳过，随时在品种详情页补录。</span>
            </div>
          </div>

          {errorMsg ? <ErrorAlert error={errorMsg} className="mt-3" /> : null}
        </div>

        <div className="flex justify-end gap-2.5 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 cursor-pointer rounded-[10px] border border-[var(--border-default)] bg-white px-4 text-[13px] font-semibold text-[var(--text-secondary)]"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!canSubmit || saving}
            onClick={handleCreate}
            style={{ background: canSubmit ? BRAND : undefined }}
            className={`h-9 rounded-[10px] px-4 text-[13px] font-semibold text-white ${
              canSubmit ? 'cursor-pointer' : 'cursor-not-allowed bg-gray-300'
            }`}
          >
            {saving ? '创建中…' : '创建品种'}
          </button>
        </div>
      </div>
    </div>
  )
}
