'use client'

import { Drawer } from 'antd'
import { queryKeys } from '@/lib/query/keys'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  rejudgeQcProductAction,
  updateQcItemAction,
} from '@/actions/qc-report'
import { QcItemAliasDialog } from '@/components/quality/qc-report/QcItemAliasDialog'
import { QcStandardCreateDialog } from '@/components/quality/qc-report/QcStandardCreateDialog'
import { QcStandardDeleteDialog } from '@/components/quality/qc-report/QcStandardDeleteDialog'
import { fetchQcItems, fetchQcStandards } from '@/lib/api/client/qc-report'
import type { QcItem, QcItemUpdatePayload } from '@/types/qc-report'

interface Props {
  open: boolean
  productId: string
  productName: string
  onClose: () => void
  onRejudged: () => void
}

type Layer = 'legal' | 'internal' | 'sigma'

const LAYERS: { key: Layer; label: string; dot: string; field: keyof QcItem }[] = [
  { key: 'legal', label: '法定标准', dot: 'var(--red)', field: 'legal_text' },
  { key: 'internal', label: '内控标准', dot: 'var(--warn-600)', field: 'internal_text' },
  { key: 'sigma', label: '3σ 趋势限', dot: 'var(--warn-600)', field: 'sigma_text' },
]

/** 数值区间统一成「下限 ~ 上限」，比较符后补空格；文字保持原样。 */
function renderStandard(text: string | null) {
  if (!text) return null
  const normalized = text
    .replace(/[～~]/g, ' ~ ')
    .replace(/^([≤≥<>])\s*/, '$1 ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!/\d/.test(normalized)) {
    return <span className="qc-std-text">{normalized}</span>
  }

  return (
    <span className="qc-std-num">
      {normalized.split(/( ~ )/).map((part, index) =>
        part === ' ~ ' ? (
          <span key={index} className="qc-std-tilde">
            ~
          </span>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </span>
  )
}

export function QcStandardDrawer({
  open,
  productId,
  productName,
  onClose,
  onRejudged,
}: Props) {
  const { modal } = useAppError()
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [rejudged, setRejudged] = useState<number | null>(null)
  // 当前标准：缺省取默认标准
  const [pickedStandardId, setPickedStandardId] = useState('')
  const [importTip, setImportTip] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [deletingStandard, setDeletingStandard] = useState<{ id: string; code: string } | null>(null)
  const [aliasOpen, setAliasOpen] = useState(false)

  // 关闭抽屉时清掉上次的结果提示，避免下次打开还挂着「已删除标准 XX」
  const [lastOpen, setLastOpen] = useState(open)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (!open) {
      setImportTip(null)
      setError(null)
    }
  }

  // 成功提示 6 秒后自动消失
  useEffect(() => {
    if (!importTip) return
    const timer = setTimeout(() => setImportTip(null), 6000)
    return () => clearTimeout(timer)
  }, [importTip])

  const standardsQuery = useQuery({
    queryKey: queryKeys.qcStandards(productId),
    queryFn: () => fetchQcStandards(productId),
    enabled: open,
    staleTime: 10_000,
  })
  const standards = useMemo(() => standardsQuery.data ?? [], [standardsQuery.data])
  const activeStandardId =
    pickedStandardId || standards[0]?.id || ''

  // 标准列表取数交给 React Query（打开抽屉才请求），不再用 effect + setState
  const itemsQuery = useQuery({
    queryKey: queryKeys.qcItems(productId, activeStandardId),
    queryFn: () => fetchQcItems(productId, activeStandardId || undefined),
    enabled: open && Boolean(activeStandardId),
    staleTime: 10_000,
  })
  // 用 useMemo 固定引用：否则每次渲染都是新数组，依赖它的 useMemo 会反复重算
  const items = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data])
  const loading = itemsQuery.isPending

  const changed = useMemo(() => {
    const map: Record<string, Partial<Record<Layer, string | null>>> = {}
    Object.entries(draft).forEach(([key, value]) => {
      const [itemId, layer] = key.split('::') as [string, Layer]
      const item = items.find((entry) => entry.id === itemId)
      if (!item) return
      const field = LAYERS.find((entry) => entry.key === layer)?.field
      if (!field) return
      if (((item[field] as string | null) ?? '') !== value) {
        map[itemId] = { ...map[itemId], [layer]: value }
      }
    })
    return map
  }, [draft, items])

  const changedCount = Object.keys(changed).length

  function valueOf(item: QcItem, layer: Layer): string {
    const key = `${item.id}::${layer}`
    if (key in draft) return draft[key]
    const field = LAYERS.find((entry) => entry.key === layer)!.field
    return ((item[field] as string | null) ?? '') || ''
  }

  function commitCell(item: QcItem, layer: Layer, value: string) {
    setDraft((prev) => ({ ...prev, [`${item.id}::${layer}`]: value.trim() }))
    setEditing(null)
  }

  function close() {
    const doClose = () => {
      // 保存成功后由 itemsQuery 重新取数，这里只清草稿
      setDraft({})
      setEditing(null)
      setError(null)
      setRejudged(null)
      onClose()
    }
    if (changedCount === 0) {
      doClose()
      return
    }
    modal.confirm({
      title: `还有 ${changedCount} 项标准没保存，确定关闭？`,
      okText: '放弃修改并关闭',
      okType: 'danger',
      cancelText: '继续编辑',
      onOk: doClose,
    })
  }

  async function save() {
    if (changedCount === 0 || saving) return
    setSaving(true)
    setError(null)
    try {
      for (const [itemId, layers] of Object.entries(changed)) {
        const payload: QcItemUpdatePayload = {}
        if ('legal' in layers) payload.legal_text = layers.legal ?? ''
        if ('internal' in layers) payload.internal_text = layers.internal ?? ''
        if ('sigma' in layers) payload.sigma_text = layers.sigma ?? ''
        await updateQcItemAction(itemId, payload)
      }
      // 只重判当前标准的批次，避免把别的标准的批次一起重算
      const result = await rejudgeQcProductAction(productId, activeStandardId)
      setRejudged(result.changed_batch_count)
      await itemsQuery.refetch()
      setDraft({})
      onRejudged()
    } catch (err: unknown) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  function renderCell(item: QcItem, layer: Layer) {
    const key = `${item.id}::${layer}`
    const value = valueOf(item, layer)
    if (editing === key) {
      return (
        <input
          autoFocus
          defaultValue={value}
          onBlur={(event) => commitCell(item, layer, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitCell(item, layer, event.currentTarget.value)
            if (event.key === 'Escape') setEditing(null)
          }}
          className="qc-std-input"
        />
      )
    }

    // 该层没设、但法定有值 → 视为沿用法定；法定本身为空 → 仅记录项
    if (!value) {
      const legal = valueOf(item, 'legal')
      const text =
        layer !== 'legal' && legal ? (
          <span className="qc-std-empty">同法定标准一致</span>
        ) : (
          <span className="qc-std-dash">—</span>
        )
      return (
        <button type="button" onClick={() => setEditing(key)} className="qc-std-cell">
          {text}
        </button>
      )
    }

    return (
      <button
        type="button"
        onClick={() => setEditing(key)}
        className="qc-std-cell"
        title={value}
      >
        {renderStandard(value)}
      </button>
    )
  }

  return (
    <>
      <Drawer
        open
        onClose={close}
        placement="right"
        width={880}
        closable={false}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
      >
        <div className="flex h-full flex-col" aria-label="检验标准">
        <header className="qc-std-head">
          <div>
            <h2 className="qc-std-title">检验标准 · {productName}</h2>
            <p className="qc-std-sub">
              共 <b>{items.length || '—'}</b> 个检验项目
            </p>
          </div>
          <button type="button" onClick={close} className="qc-std-close" aria-label="关闭">
            ✕
          </button>
        </header>

        {/* 标准页签：一个品种可有 ChP / USP 等多个标准，各自一套限值与 CQA */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] px-6 py-2.5">
          {standards.map((standard) => {
            const active = standard.id === activeStandardId
            return (
              <button
                key={standard.id}
                type="button"
                onClick={() => setPickedStandardId(standard.id)}
                className={`cursor-pointer rounded-lg border px-3 py-1 text-[12.5px] font-semibold ${
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]'
                    : 'border-[var(--border-default)] bg-white text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)]'
                }`}
                title={`${standard.name} · CQA ${standard.cqa_item_count} 项`}
              >
                {standard.code}
              </button>
            )
          })}
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAliasOpen(true)}
              className="h-7 cursor-pointer rounded-md border border-[var(--border-default)] bg-white px-2.5 text-[12px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]"
              title="标准表项目名与台账项目名的对应关系，上传时优先按它匹配"
            >
              项目对应关系
            </button>
            {activeStandardId && (
              <button
                type="button"
                onClick={() => {
                  if (standards.length <= 1) return
                  const target = standards.find((entry) => entry.id === activeStandardId)
                  if (!target) return
                  setError(null)
                  setImportTip(null)
                  setDeletingStandard({ id: target.id, code: target.code })
                }}
                disabled={standards.length <= 1}
                title={
                  standards.length <= 1
                    ? '这是该品种唯一的质量标准，如需删除请到品种台账删除整个品种'
                    : '删除当前选中的标准'
                }
                className={`h-7 rounded-md border border-[var(--border-default)] bg-white px-2.5 text-[12px] font-semibold ${
                  standards.length <= 1
                    ? 'cursor-not-allowed text-[var(--text-disabled)]'
                    : 'cursor-pointer text-[var(--text-secondary)] hover:border-[var(--red)] hover:text-[var(--red)]'
                }`}
              >
                删除当前标准
              </button>
            )}
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="h-7 cursor-pointer rounded-md border border-dashed border-[var(--brand-border-tint)] bg-white px-2.5 text-[12px] font-semibold text-[var(--brand-primary)] hover:bg-[var(--bg-surface)]"
            >
              ＋ 新建标准
            </button>
          </div>
        </div>

        <div className="qc-std-body">
          {loading ? (
            <p className="px-6 py-12 text-center text-[12.5px] text-[var(--text-tertiary)]">正在加载标准…</p>
          ) : items.length === 0 ? (
            <p className="px-6 py-12 text-center text-[12.5px] text-[var(--text-tertiary)]">该品种还没有检验项目</p>
          ) : (
            <table className="qc-std-table">
              <colgroup>
                <col style={{ width: 170 }} />
                <col />
                <col style={{ width: 150 }} />
                <col style={{ width: 150 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>检验项目</th>
                  {LAYERS.map((layer) => (
                    <th key={layer.key}>
                      <span className="qc-std-dot" style={{ backgroundColor: layer.dot }} />
                      {layer.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => (
                  <tr
                    key={item.id}
                    className="qc-std-row"
                    style={{ animationDelay: `${Math.min(index * 20, 320)}ms` }}
                  >
                    <td>
                      <span className="qc-std-item" title={item.standard_item_name ?? undefined}>
                        {item.item_name.replace(/\n/g, '')}
                      </span>
                      {(item.sub_label || item.unit) && (
                        <span className="qc-std-item-sub">
                          {item.sub_label ?? `单位 ${item.unit}`}
                        </span>
                      )}
                    </td>
                    {LAYERS.map((layer) => (
                      <td key={layer.key}>{renderCell(item, layer.key)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <footer className="qc-std-foot">
          <div className="min-w-0">
            <span className="qc-std-warn">
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M8 2.6 14 13H2L8 2.6Z" strokeLinejoin="round" />
                <path d="M8 6.4v3M8 11.2v.6" strokeLinecap="round" />
              </svg>
              保存后将按新标准重新判定全部在库批次历史数据
            </span>
            {error ? <ErrorAlert error={error} className="mt-1" /> : null}
            {importTip && <p className="mt-1 text-[11.5px] text-[var(--ok-600)]">{importTip}</p>}
            {rejudged !== null && (
              <p className="mt-1 text-[11.5px] text-[var(--ok-600)]">
                已重新判定，<b className="qc-num">{rejudged}</b> 个批次的等级有变化
              </p>
            )}
            {changedCount > 0 && (
              <p className="mt-1 text-[11.5px] text-[var(--brand-primary)]">已修改 {changedCount} 项</p>
            )}
          </div>

          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={close}
              className="qc-btn"
              style={{ height: 36 }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={changedCount === 0 || saving}
              className="qc-btn qc-std-save"
              style={{ height: 36 }}
            >
              {saving ? '重新判定中…' : '保存并重新判定'}
            </button>
          </div>
        </footer>
        </div>
      </Drawer>

      {aliasOpen && (
        <QcItemAliasDialog
          productId={productId}
          ledgerItems={items.map((item) => item.item_name)}
          onClose={() => setAliasOpen(false)}
        />
      )}

      {deletingStandard && (
        <QcStandardDeleteDialog
          standardId={deletingStandard.id}
          code={deletingStandard.code}
          onClose={() => setDeletingStandard(null)}
          onDeleted={async ({ code, detached }) => {
            setPickedStandardId('')
            setImportTip(
              detached > 0 ? `已删除标准 ${code}，并解除 ${detached} 个品种的 CQA 绑定` : `已删除标准 ${code}`,
            )
            await standardsQuery.refetch()
            await itemsQuery.refetch()
          }}
        />
      )}

      {createOpen && (
        <QcStandardCreateDialog
          productId={productId}
        existingCodes={standards.map((entry) => entry.code)}
        onClose={() => setCreateOpen(false)}
        onCreated={async (result) => {
          // 先切到新标准，再刷新列表，避免页签跳回第一条
          setPickedStandardId(result.standardId)
          // 成套上传后项目与限值都归本标所有，不再有「台账里找不到」的情况
          setImportTip(`已创建标准 ${result.code}：${result.matchedCount} 个检验项目与限值已写入`)
          await standardsQuery.refetch()
          await itemsQuery.refetch()
          }}
        />
      )}
    </>
  )
}
