'use client'

import { useEffect, useMemo, useState } from 'react'
import { createCpvProduct, fetchQcProductItemsServer, searchQcProductsServer } from '@/actions/quality-cpv'
import type { CpvQcProductCandidate, QcProductItemOption } from '@/types/quality-cpv'

interface CpvProductCreateDrawerProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

const BRAND = '#4F46C9'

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
  const [candidates, setCandidates] = useState<CpvQcProductCandidate[]>([])
  const [picked, setPicked] = useState<CpvQcProductCandidate | null>(null)
  // 初始视为「检索中」：打开的瞬间不会先闪一下「未找到匹配品种」
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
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

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      // 放在异步回调里置位，避免 effect 提交阶段同步 setState
      setLoading(true)
      searchQcProductsServer(keyword || undefined)
        .then((rows) => {
          if (!cancelled) setCandidates(rows)
        })
        .catch((err) => console.error(err))
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [isOpen, keyword])

  function reset() {
    setKeyword('')
    setCandidates([])
    setPicked(null)
    setBlocks([])
    setErrorMsg('')
  }

  function pick(candidate: CpvQcProductCandidate) {
    setPicked(candidate)
    setBlocks([])
    setErrorMsg('')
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
    setErrorMsg('')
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
      setErrorMsg(err instanceof Error ? err.message : '创建失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[rgba(23,26,40,0.44)] backdrop-blur-sm">
      <div className="flex h-full w-[560px] max-w-[94vw] flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E9EAF2] bg-gradient-to-br from-[#F8F7FE] to-[#F1EFFD] px-6 py-5">
          <div>
            <h3 className="text-base font-extrabold text-[#1F2937]">新建品种</h3>
            <p className="mt-1 text-[11.5px] text-[#6B7280]">
              从质量检验台账检索并绑定已有品种，不再维护独立台账
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 cursor-pointer rounded-lg border border-[#E9EAF2] text-[#6B7280] hover:border-[#4F46C9] hover:text-[#4F46C9]"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="mb-3 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.14em] text-[#4F46C9]">
            <span className="h-0.5 w-4 rounded bg-gradient-to-r from-[#4F46C9] to-[#7C72F0]" />
            选择品种
          </div>

          <label className="text-xs font-semibold text-[#6B7280]">
            检索检验品种 <span className="text-[#D64545]">*</span>
          </label>
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="输入品种名称或缩写检索"
            className="mt-1 h-9 w-full rounded-lg border border-[#E9EAF2] px-3 text-sm outline-none focus:border-[#4F46C9] focus:ring-2 focus:ring-[#4F46C9]/10"
          />

          {picked ? (
            <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#DDD8F8] bg-gradient-to-br from-[#FBFAFF] to-[#F4F2FE] px-3.5 py-3">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-[10px] text-[12.5px] font-extrabold text-white"
                style={{ background: 'linear-gradient(135deg,#4F46C9,#7C72F0)' }}
              >
                {picked.abbr}
              </span>
              <div className="min-w-0">
                <div className="text-[13.5px] font-extrabold text-[#1F2937]">
                  {picked.name}
                  <span className="ml-2 text-[10px] font-bold text-[#1E8E5A]">已自动带入</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-[#9CA3AF]">
                  缩写 {picked.abbr} · 在库 {picked.batch_count} 批 · 标准{' '}
                  {picked.std_codes.join(' · ') || '未维护'}
                </div>
              </div>
              <button
                type="button"
                onClick={clearPicked}
                className="ml-auto cursor-pointer rounded-md border border-[#E4E1FA] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#4F46C9]"
              >
                更换
              </button>
            </div>
          ) : (
            <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-[#E9EAF2]">
              {loading && <div className="px-3 py-6 text-center text-xs text-[#9CA3AF]">检索中…</div>}
              {!loading && candidates.length === 0 && (
                <div className="px-3 py-6 text-center text-xs text-[#9CA3AF]">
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
                    className="flex w-full cursor-pointer items-center gap-3 border-b border-[#F1F2F7] px-3 py-2.5 text-left last:border-b-0 hover:bg-[#F8F7FE]"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EFEDFD] text-[10.5px] font-extrabold text-[#4F46C9]">
                      {candidate.abbr}
                    </span>
                    <div>
                      <div className="text-[12.5px] font-bold text-[#1F2937]">{candidate.name}</div>
                      <div className="text-[10.5px] text-[#9CA3AF]">
                        {candidate.std_codes.join(' · ') || '未维护标准'} ｜ {candidate.batch_count} 批
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          )}

          <div className="mb-2 mt-6 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.14em] text-[#4F46C9]">
            <span className="h-0.5 w-4 rounded bg-gradient-to-r from-[#4F46C9] to-[#7C72F0]" />
            标准与 CQA 考察项
          </div>
          <p className="mb-3 text-[11px] leading-relaxed text-[#9CA3AF]">
            每组选一个标准，下面勾选的项目只挂在该标准下；标准之间互相隔离，同一项目可在多个标准下分别考察。
          </p>

          {!picked && (
            <div className="rounded-xl border border-dashed border-[#E9EAF2] px-3 py-4 text-center text-[11px] text-[#9CA3AF]">
              先选择品种，将列出其标准与检验项目
            </div>
          )}

          {blocks.map((block, index) => {
            const usedByOthers = new Set(blocks.filter((b) => b.key !== block.key).map((b) => b.code))
            return (
              <div
                key={block.key}
                className="mb-2.5 rounded-xl border border-[#E9EAF2] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(31,41,55,0.04)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 rounded bg-[#F0EFFC] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#4F46C9]">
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
                              ? 'cursor-pointer border-[#4F46C9] bg-[#F0EFFC] text-[#4F46C9]'
                              : disabled
                                ? 'cursor-not-allowed border-[#F1F2F7] bg-[#F7F7FA] text-[#C4C9D4]'
                                : 'cursor-pointer border-[#E9EAF2] bg-white text-[#6B7280] hover:border-[#C9C3F2]'
                          }`}
                        >
                          {code}
                        </button>
                      )
                    })}
                    {!block.code && <span className="text-[11px] text-[#9CA3AF]">该品种没有可选标准</span>}
                  </div>
                  {blocks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeBlock(block.key)}
                      className="cursor-pointer text-[11px] font-semibold text-[#9CA3AF] hover:text-[#D64545]"
                    >
                      删除这组
                    </button>
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-[#6B7280]">
                  <span>
                    已选 <b className="text-[#4F46C9]">{block.itemIds.length}</b> 项 · 将生成{' '}
                    <b className="text-[#4F46C9]">{blockGroupCount(block)}</b> 个考察项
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
                        className="cursor-pointer rounded-md border border-[#E9EAF2] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#6B7280] hover:border-[#4F46C9] hover:text-[#4F46C9]"
                      >
                        全选
                      </button>
                      <button
                        type="button"
                        onClick={() => setBlockItems(block.key, [])}
                        className="cursor-pointer rounded-md border border-[#E9EAF2] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#6B7280] hover:border-[#4F46C9] hover:text-[#4F46C9]"
                      >
                        清空
                      </button>
                    </span>
                  )}
                </div>

                {block.loading && (
                  <div className="mt-2 rounded-lg border border-[#E9EAF2] px-3 py-3 text-center text-[11px] text-[#9CA3AF]">
                    加载检验项目…
                  </div>
                )}
                {!block.loading && block.error && (
                  <div className="mt-2 rounded-lg border border-[#F3E2C7] bg-[#FDF6EC] px-3 py-2 text-[11px] text-[#B26B00]">
                    {block.error}
                  </div>
                )}
                {!block.loading && !block.error && block.items.length === 0 && (
                  <div className="mt-2 rounded-lg border border-dashed border-[#E9EAF2] px-3 py-3 text-center text-[11px] text-[#9CA3AF]">
                    该标准下没有检验项目
                  </div>
                )}
                {!block.loading && !block.error && block.items.length > 0 && (
                  <div className="mt-2 max-h-[220px] overflow-y-auto rounded-lg border border-[#E9EAF2]">
                    {block.items.map((item) => {
                      const checked = block.itemIds.includes(item.id)
                      return (
                        <label
                          key={item.id}
                          className={`flex cursor-pointer items-center gap-2 border-b border-[#F1F2F7] px-3 py-2 last:border-b-0 hover:bg-[#FBFAFF] ${
                            checked ? 'text-[#1F2937]' : 'text-[#9CA3AF]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => toggleBlockItem(block.key, item.id, event.target.checked)}
                            className="accent-[#4F46C9]"
                          />
                          <span className="min-w-0 flex-1 break-words text-[12.5px]">{item.item_name}</span>
                          {item.cqa_group && item.cqa_group !== item.item_name && (
                            <span className="flex-none rounded bg-[#F0EFFC] px-1.5 py-0.5 text-[9.5px] text-[#4F46C9]">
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
              className="w-full cursor-pointer rounded-xl border border-dashed border-[#C9C3F2] bg-[#FBFAFF] py-2 text-[12px] font-semibold text-[#4F46C9] hover:bg-[#F4F2FE]"
            >
              ＋ 关联其他标准
            </button>
          )}

          {picked && blocks.length > 0 && (
            <p className="mt-2 text-[11px] text-[#9CA3AF]">
              共 {blocks.length} 个标准 · 合计 {totalGroups} 个考察项
            </p>
          )}

          <div className="mt-5 rounded-xl border border-[#EDEBFA] bg-[#F8F7FE] px-3.5 py-3 text-[11.5px] leading-relaxed text-[#6B7280]">
            <div className="mb-2 flex gap-2">
              <span className="rounded bg-[#F0EFFC] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#4F46C9]">
                CQA
              </span>
              <span>检验数据自动同步自质量检验台账；限值（法定/内控/3σ）直接引用台账中该标准的值。</span>
            </div>
            <div className="flex gap-2">
              <span className="rounded bg-[#E9F7EF] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#1E8E5A]">
                CPP
              </span>
              <span>工艺参数来自车间 Excel 上传，创建后可跳过，随时在品种详情页补录。</span>
            </div>
          </div>

          {errorMsg && <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{errorMsg}</div>}
        </div>

        <div className="flex justify-end gap-2.5 border-t border-[#E9EAF2] bg-[#FCFCFE] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 cursor-pointer rounded-[10px] border border-[#E9EAF2] bg-white px-4 text-[13px] font-semibold text-[#6B7280]"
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
