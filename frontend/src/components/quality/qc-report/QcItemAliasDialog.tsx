'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  createQcItemAliasAction,
  deleteQcItemAliasAction,
  listQcItemAliasesAction,
} from '@/actions/qc-report'
import type { QcItemAlias } from '@/types/qc-report'

interface QcItemAliasDialogProps {
  productId: string
  /** 台账里可选的项目名，供新增时挑目标 */
  ledgerItems: string[]
  onClose: () => void
}

/**
 * 项目对应关系：标准表里的写法 → 检验台账里的项目名。
 *
 * 上传标准表时手动选过的对应会出现在这里，也可以直接手工补；
 * 只对本品种生效，下次上传同类标准表自动命中。
 */
export function QcItemAliasDialog({ productId, ledgerItems, onClose }: QcItemAliasDialogProps) {
  const [aliasName, setAliasName] = useState('')
  const [targetName, setTargetName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const aliasesQuery = useQuery({
    queryKey: ['qc-item-aliases', productId],
    queryFn: () => listQcItemAliasesAction(productId),
    staleTime: 5_000,
  })
  const aliases = aliasesQuery.data ?? []

  async function add() {
    if (!aliasName.trim() || !targetName) return
    setBusy(true)
    setError(null)
    try {
      await createQcItemAliasAction(productId, {
        alias_name: aliasName.trim(),
        target_name: targetName,
      })
      setAliasName('')
      setTargetName('')
      await aliasesQuery.refetch()
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : '新增失败')
    } finally {
      setBusy(false)
    }
  }

  async function remove(row: QcItemAlias) {
    if (!window.confirm(`删除对应「${row.alias_name} → ${row.target_name}」？`)) return
    setBusy(true)
    setError(null)
    try {
      await deleteQcItemAliasAction(row.id)
      await aliasesQuery.refetch()
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(23,26,40,0.44)] p-4 backdrop-blur-sm">
      <div className="w-[min(600px,96vw)] rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[15px] font-extrabold text-[#1F2937]">项目对应关系</h3>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#9CA3AF]">
              标准表里的写法 → 检验台账里的项目名。只对本品种生效，上传标准表时优先按这里匹配。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-[#9CA3AF] hover:text-[#6B7280]"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 max-h-[260px] overflow-y-auto rounded-xl border border-[#E9EAF2]">
          {aliasesQuery.isPending ? (
            <p className="px-3 py-6 text-center text-[11.5px] text-[#9CA3AF]">加载中…</p>
          ) : aliases.length === 0 ? (
            <p className="px-3 py-6 text-center text-[11.5px] text-[#9CA3AF]">
              还没有对应关系。上传标准表时手动选过的会出现在这里，也可以在下面直接添加。
            </p>
          ) : (
            aliases.map((row) => (
              <div
                key={row.id}
                className="flex items-center gap-2 border-b border-[#F1F2F7] px-3 py-2 last:border-b-0"
              >
                <span className="min-w-0 flex-1 break-words text-[12px] text-[#6B7280]">{row.alias_name}</span>
                <span className="flex-none text-[11px] text-[#C4C9D4]">→</span>
                <span className="min-w-0 flex-1 break-words text-[12px] font-semibold text-[#1F2937]">
                  {row.target_name}
                </span>
                <button
                  type="button"
                  onClick={() => void remove(row)}
                  disabled={busy}
                  className="flex-none cursor-pointer text-[11.5px] font-semibold text-[#9CA3AF] hover:text-[#D64545] disabled:cursor-not-allowed"
                >
                  删除
                </button>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 rounded-xl border border-dashed border-[#C9C3F2] bg-[#FBFAFF] p-3">
          <p className="text-[11.5px] font-semibold text-[#1F2937]">新增一条对应</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              value={aliasName}
              onChange={(event) => setAliasName(event.target.value)}
              placeholder="标准表里的写法，如 有关物质-反乌头酸（%）"
              className="h-8 min-w-0 flex-1 rounded-md border border-[#E9EAF2] px-2 text-[12px] outline-none focus:border-[#4F46C9]"
            />
            <span className="flex-none text-[11px] text-[#C4C9D4]">→</span>
            <select
              value={targetName}
              onChange={(event) => setTargetName(event.target.value)}
              className="h-8 max-w-[200px] flex-none rounded-md border border-[#E9EAF2] px-1.5 text-[12px] outline-none focus:border-[#4F46C9]"
            >
              <option value="">选择台账项目</option>
              {ledgerItems.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void add()}
              disabled={busy || !aliasName.trim() || !targetName}
              className="h-8 flex-none cursor-pointer rounded-md px-3 text-[12px] font-bold !text-white disabled:cursor-not-allowed disabled:bg-gray-300"
              style={{
                background: !busy && aliasName.trim() && targetName ? 'linear-gradient(135deg,#5B54D1,#4F46C9)' : undefined,
                color: '#ffffff',
              }}
            >
              添加
            </button>
          </div>
        </div>

        {error && <p className="mt-2 text-[11.5px] text-[#D64545]">{error}</p>}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-[#E9EAF2] px-3.5 py-1.5 text-[12.5px] font-semibold text-[#6B7280]"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
