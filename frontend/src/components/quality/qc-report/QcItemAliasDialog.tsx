'use client'

import { queryKeys } from '@/lib/query/keys'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useState } from 'react'
import { Modal } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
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
  const { modal } = useAppError()
  const [aliasName, setAliasName] = useState('')
  const [targetName, setTargetName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const aliasesQuery = useQuery({
    queryKey: queryKeys.qcItemAliases(productId),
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
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  function remove(row: QcItemAlias) {
    modal.confirm({
      title: `删除对应「${row.alias_name} → ${row.target_name}」？`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        setBusy(true)
        setError(null)
        try {
          await deleteQcItemAliasAction(row.id)
          await aliasesQuery.refetch()
        } catch (err) {
          console.error(err)
          setError(err)
        } finally {
          setBusy(false)
        }
      },
    })
  }

  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      closable={false}
      centered
      width={600}
      keyboard={!busy}
      maskClosable={!busy}
      styles={{ body: { padding: 0 } }}
    >
      <div className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[15px] font-extrabold text-[var(--text-primary)]">项目对应关系</h3>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              标准表里的写法 → 检验台账里的项目名。只对本品种生效，上传标准表时优先按这里匹配。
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

        <div className="mt-4 max-h-[260px] overflow-y-auto rounded-xl border border-[var(--border-default)]">
          {aliasesQuery.isPending ? (
            <p className="px-3 py-6 text-center text-[11.5px] text-[var(--text-tertiary)]">加载中…</p>
          ) : aliases.length === 0 ? (
            <p className="px-3 py-6 text-center text-[11.5px] text-[var(--text-tertiary)]">
              还没有对应关系。上传标准表时手动选过的会出现在这里，也可以在下面直接添加。
            </p>
          ) : (
            aliases.map((row) => (
              <div
                key={row.id}
                className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2 last:border-b-0"
              >
                <span className="min-w-0 flex-1 break-words text-[12px] text-[var(--text-secondary)]">{row.alias_name}</span>
                <span className="flex-none text-[11px] text-[var(--text-disabled)]">→</span>
                <span className="min-w-0 flex-1 break-words text-[12px] font-semibold text-[var(--text-primary)]">
                  {row.target_name}
                </span>
                <button
                  type="button"
                  onClick={() => void remove(row)}
                  disabled={busy}
                  className="flex-none cursor-pointer text-[11.5px] font-semibold text-[var(--text-tertiary)] hover:text-[var(--red)] disabled:cursor-not-allowed"
                >
                  删除
                </button>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 rounded-xl border border-dashed border-[var(--brand-border-tint)] bg-[var(--bg-surface)] p-3">
          <p className="text-[11.5px] font-semibold text-[var(--text-primary)]">新增一条对应</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              value={aliasName}
              onChange={(event) => setAliasName(event.target.value)}
              placeholder="标准表里的写法，如 有关物质-反乌头酸（%）"
              className="h-8 min-w-0 flex-1 rounded-md border border-[var(--border-default)] px-2 text-[12px] outline-none focus:border-[var(--brand-primary)]"
            />
            <span className="flex-none text-[11px] text-[var(--text-disabled)]">→</span>
            <select
              value={targetName}
              onChange={(event) => setTargetName(event.target.value)}
              className="h-8 max-w-[200px] flex-none rounded-md border border-[var(--border-default)] px-1.5 text-[12px] outline-none focus:border-[var(--brand-primary)]"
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
                background: !busy && aliasName.trim() && targetName ? 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))' : undefined,
                color: 'var(--brand-on-primary)',
              }}
            >
              添加
            </button>
          </div>
        </div>

        {error ? <ErrorAlert error={error} className="mt-2" /> : null}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-[var(--border-default)] px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            关闭
          </button>
        </div>
      </div>
    </Modal>
  )
}
