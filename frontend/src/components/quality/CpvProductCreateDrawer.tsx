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

/** 考察项归组以后端下发的 cqa_group 为准，前端不再自行推断，避免两处口径分叉 */
function groupNameOf(item: QcProductItemOption): string {
  return item.cqa_group || item.item_name
}

export function CpvProductCreateDrawer({ isOpen, onClose, onSuccess }: CpvProductCreateDrawerProps) {
  const [keyword, setKeyword] = useState('')
  const [candidates, setCandidates] = useState<CpvQcProductCandidate[]>([])
  const [picked, setPicked] = useState<CpvQcProductCandidate | null>(null)
  const [stdCodes, setStdCodes] = useState<string[]>([])
  // 初始视为「检索中」：打开的瞬间不会先闪一下「未找到匹配品种」
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [items, setItems] = useState<QcProductItemOption[]>([])
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([])
  const [itemsLoading, setItemsLoading] = useState(false)
  const [itemsError, setItemsError] = useState('')

  // 选中品种后拉取其检验项目；新物种没有任何 CQA 标记，默认全选。
  // 清空（更换/取消品种）在 pick/clearPicked 里做，避免 effect 里同步 setState。
  useEffect(() => {
    const qcProductId = picked?.id
    if (!qcProductId) return
    let cancelled = false
    fetchQcProductItemsServer(qcProductId)
      .then((rows) => {
        if (cancelled) return
        const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order)
        setItems(sorted)
        setSelectedItemIds(sorted.map((item) => item.id))
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setItemsError('检验项目加载失败，可先创建品种、稍后再配置')
      })
      .finally(() => {
        if (!cancelled) setItemsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [picked?.id])

  const groupCount = useMemo(() => {
    const groups = new Set<string>()
    for (const id of selectedItemIds) {
      const item = items.find((entry) => entry.id === id)
      if (item) groups.add(groupNameOf(item))
    }
    return groups.size
  }, [items, selectedItemIds])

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
    setStdCodes([])
    setErrorMsg('')
  }

  function pick(candidate: CpvQcProductCandidate) {
    setPicked(candidate)
    setStdCodes(candidate.std_codes.slice(0, 1))
    // 加载态由事件回调置位，effect 里只发请求
    setItemsLoading(true)
    setItemsError('')
  }

  /** 更换/取消品种：同时清掉上一个品种的检验项目，由这里负责而不是 effect */
  function clearPicked() {
    setPicked(null)
    setItems([])
    setSelectedItemIds([])
    setItemsError('')
    setItemsLoading(false)
  }

  function toggleStd(code: string) {
    setStdCodes((prev) => (prev.includes(code) ? prev : [...prev, code]))
  }

  async function handleCreate() {
    if (!picked || stdCodes.length === 0) return
    setSaving(true)
    setErrorMsg('')
    try {
      const standardIds = picked.standards
        .filter((standard) => stdCodes.includes(standard.code))
        .map((standard) => standard.id)
      await createCpvProduct({
        qc_product_id: picked.id,
        standard_ids: standardIds,
        name: picked.name,
        // 项目未加载成功时不传，避免误清空该品种既有的 CQA 标记
        cqa_item_ids: items.length > 0 ? selectedItemIds : undefined,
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
      <div className="flex h-full w-[520px] max-w-[94vw] flex-col bg-white shadow-2xl">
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
                  缩写 {picked.abbr} · 在库 {picked.batch_count} 批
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

          <div className="mb-3 mt-6 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.14em] text-[#4F46C9]">
            <span className="h-0.5 w-4 rounded bg-gradient-to-r from-[#4F46C9] to-[#7C72F0]" />
            质量标准
          </div>
          <label className="text-xs font-semibold text-[#6B7280]">
            启用该品种的标准（可多选）<span className="text-[#D64545]"> *</span>
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {(picked?.std_codes ?? []).map((code) => {
              const active = stdCodes.includes(code)
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => toggleStd(code)}
                  className={`cursor-pointer rounded-lg border px-3.5 py-1.5 text-[12.5px] font-semibold ${
                    active
                      ? 'border-[#4F46C9] bg-[#F0EFFC] text-[#4F46C9]'
                      : 'border-[#E9EAF2] bg-white text-[#6B7280]'
                  }`}
                >
                  {code}
                </button>
              )
            })}
            {!picked && <span className="text-xs text-[#9CA3AF]">先选择品种，将列出其已有标准</span>}
          </div>

          <div className="mb-3 mt-6 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.14em] text-[#4F46C9]">
            <span className="h-0.5 w-4 rounded bg-gradient-to-r from-[#4F46C9] to-[#7C72F0]" />
            CQA 考察项
          </div>
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] leading-relaxed text-[#9CA3AF]">
              勾选纳入 CQA 的检验项目；初检、复检会自动归为一个考察项，无需手动分组。
            </p>
            {items.length > 0 && (
              <div className="flex flex-none gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedItemIds(items.map((item) => item.id))}
                  className="cursor-pointer rounded-md border border-[#E9EAF2] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#6B7280] hover:border-[#4F46C9] hover:text-[#4F46C9]"
                >
                  全选
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedItemIds([])}
                  className="cursor-pointer rounded-md border border-[#E9EAF2] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#6B7280] hover:border-[#4F46C9] hover:text-[#4F46C9]"
                >
                  清空
                </button>
              </div>
            )}
          </div>

          {!picked && (
            <div className="mt-2 rounded-xl border border-dashed border-[#E9EAF2] px-3 py-4 text-center text-[11px] text-[#9CA3AF]">
              先选择品种，将列出其检验项目供勾选
            </div>
          )}
          {picked && itemsLoading && (
            <div className="mt-2 rounded-xl border border-[#E9EAF2] px-3 py-4 text-center text-[11px] text-[#9CA3AF]">
              加载检验项目…
            </div>
          )}
          {picked && !itemsLoading && itemsError && (
            <div className="mt-2 rounded-xl border border-[#F3E2C7] bg-[#FDF6EC] px-3 py-2 text-[11px] text-[#B26B00]">
              {itemsError}
            </div>
          )}
          {picked && !itemsLoading && !itemsError && items.length === 0 && (
            <div className="mt-2 rounded-xl border border-dashed border-[#E9EAF2] px-3 py-4 text-center text-[11px] text-[#9CA3AF]">
              该品种还没有检验项目，请先导入质量检验结果表
            </div>
          )}
          {picked && !itemsLoading && items.length > 0 && (
            <>
              <div className="mt-2 max-h-[260px] overflow-y-auto rounded-xl border border-[#E9EAF2]">
                {items.map((item) => {
                  const checked = selectedItemIds.includes(item.id)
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
                        onChange={(event) =>
                          setSelectedItemIds((prev) =>
                            event.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id),
                          )
                        }
                        className="accent-[#4F46C9]"
                      />
                      <span className="min-w-0 flex-1 break-words text-[12.5px]">{item.item_name}</span>
                      <span className="flex-none rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[9.5px] text-[#6B7280]">
                        {item.value_type === 'quant' ? '定量' : '定性'}
                      </span>
                      {item.unit && <span className="flex-none text-[10.5px] text-[#9CA3AF]">{item.unit}</span>}
                    </label>
                  )
                })}
              </div>
              <div className="mt-2 rounded-lg bg-[#FBFAFF] px-3 py-2 text-[11.5px] text-[#6B7280]">
                已选 <b className="text-[#4F46C9]">{selectedItemIds.length}</b> 项 · 将生成{' '}
                <b className="text-[#4F46C9]">{groupCount}</b> 个考察项
              </div>
            </>
          )}

          <div className="mt-6 rounded-xl border border-[#EDEBFA] bg-[#F8F7FE] px-3.5 py-3 text-[11.5px] leading-relaxed text-[#6B7280]">
            <div className="mb-2 flex gap-2">
              <span className="rounded bg-[#F0EFFC] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#4F46C9]">
                CQA
              </span>
              <span>检验数据自动同步自质量检验台账，无需导入；切换标准后限值与判定随之变化。</span>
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
            disabled={!picked || stdCodes.length === 0 || saving}
            onClick={handleCreate}
            style={{ background: picked && stdCodes.length > 0 ? BRAND : undefined }}
            className={`h-9 rounded-[10px] px-4 text-[13px] font-semibold text-white ${
              picked && stdCodes.length > 0 ? 'cursor-pointer' : 'cursor-not-allowed bg-gray-300'
            }`}
          >
            {saving ? '创建中…' : '创建品种'}
          </button>
        </div>
      </div>
    </div>
  )
}


