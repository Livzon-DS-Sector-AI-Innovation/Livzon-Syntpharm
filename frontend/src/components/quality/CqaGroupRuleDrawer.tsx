'use client'

import { Drawer } from 'antd'
import { queryKeys } from '@/lib/query/keys'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  createCqaGroupRuleServer,
  deleteCqaGroupRuleServer,
  fetchCqaGroupRulesServer,
  updateCqaGroupRuleServer,
} from '@/actions/quality-cpv'
import type { CqaGroupRule } from '@/types/quality-cpv'

interface CqaGroupRuleDrawerProps {
  isOpen: boolean
  onClose: () => void
}

const EMPTY_FORM = { pattern: '', group_name: '', priority: 50, sort_order: 0 }

/** CQA 大项映射维护：关键字 → 考察项（大项），新品种加规则不用改代码 */
export function CqaGroupRuleDrawer({ isOpen, onClose }: CqaGroupRuleDrawerProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [editingId, setEditingId] = useState<string | null>(null)

  // 规则列表交给 React Query：打开抽屉才请求，不再用 effect 取数 + setState
  const rulesQuery = useQuery({
    queryKey: queryKeys.cqaGroupRules,
    queryFn: fetchCqaGroupRulesServer,
    enabled: isOpen,
    staleTime: 0,
  })
  const rules = useMemo(() => rulesQuery.data ?? [], [rulesQuery.data])
  const loading = rulesQuery.isPending && isOpen
  const loadError = rulesQuery.error

  async function reload() {
    setError(null)
    await rulesQuery.refetch()
  }

  function resetForm() {
    setForm(EMPTY_FORM)
    setEditingId(null)
  }

  function startEdit(rule: CqaGroupRule) {
    setEditingId(rule.id)
    setForm({
      pattern: rule.pattern,
      group_name: rule.group_name,
      priority: rule.priority,
      sort_order: rule.sort_order,
    })
  }

  async function submit() {
    if (!form.pattern.trim() || !form.group_name.trim()) {
      setError('关键字和大项名都不能为空')
      return
    }
    setSaving(true)
    setError(null)
    try {
      if (editingId) {
        await updateCqaGroupRuleServer(editingId, form)
      } else {
        await createCqaGroupRuleServer({ ...form, is_enabled: true })
      }
      resetForm()
      await reload()
    } catch (err) {
      console.error(err)
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  async function toggle(rule: CqaGroupRule) {
    setSaving(true)
    try {
      await updateCqaGroupRuleServer(rule.id, { is_enabled: !rule.is_enabled })
      await reload()
    } catch (err) {
      console.error(err)
      setError('状态切换失败')
    } finally {
      setSaving(false)
    }
  }

  async function remove(rule: CqaGroupRule) {
    setSaving(true)
    try {
      await deleteCqaGroupRuleServer(rule.id)
      await reload()
    } catch (err) {
      console.error(err)
      setError('删除失败')
    } finally {
      setSaving(false)
    }
  }

  if (!isOpen) return null

  return (
    <Drawer
      open
      onClose={onClose}
      placement="right"
      width={760}
      closable={false}
      styles={{ body: { padding: 0 } }}
    >
        <div className="flex items-center justify-between border-b border-[var(--border-default)] px-6 py-4">
          <div>
            <h3 className="text-[15px] font-extrabold text-[var(--text-primary)]">CQA 大项映射</h3>
            <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)]">
              检验项目名包含「关键字」时归入对应大项；新建品种时按此规则生成考察项，改这里不用改代码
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

        <div className="border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-3">
          <div className="flex flex-wrap items-end gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[var(--text-tertiary)]">关键字</span>
              <input
                value={form.pattern}
                onChange={(event) => setForm({ ...form, pattern: event.target.value })}
                placeholder="如需氧菌"
                className="h-8 w-[140px] rounded-lg border border-[var(--border-default)] px-2.5 text-[12.5px] outline-none focus:border-[var(--brand-primary)]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[var(--text-tertiary)]">大项名</span>
              <input
                value={form.group_name}
                onChange={(event) => setForm({ ...form, group_name: event.target.value })}
                placeholder="如微生物"
                className="h-8 w-[140px] rounded-lg border border-[var(--border-default)] px-2.5 text-[12.5px] outline-none focus:border-[var(--brand-primary)]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[var(--text-tertiary)]">优先级</span>
              <input
                type="number"
                value={form.priority}
                onChange={(event) => setForm({ ...form, priority: Number(event.target.value) })}
                className="h-8 w-[84px] rounded-lg border border-[var(--border-default)] px-2.5 text-[12.5px] outline-none focus:border-[var(--brand-primary)]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[var(--text-tertiary)]">排序</span>
              <input
                type="number"
                value={form.sort_order}
                onChange={(event) => setForm({ ...form, sort_order: Number(event.target.value) })}
                className="h-8 w-[84px] rounded-lg border border-[var(--border-default)] px-2.5 text-[12.5px] outline-none focus:border-[var(--brand-primary)]"
              />
            </label>
            <button
              type="button"
              disabled={saving}
              onClick={submit}
              className="h-8 cursor-pointer rounded-lg px-3.5 text-[12.5px] font-semibold text-white disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))' }}
            >
              {editingId ? '保存修改' : '新增规则'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="h-8 cursor-pointer rounded-lg border border-[var(--border-default)] px-3 text-[12.5px] text-[var(--text-secondary)]"
              >
                取消
              </button>
            )}
          </div>
          {error ?? loadError ? <ErrorAlert error={error ?? loadError} className="mt-2" /> : null}
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
          {loading && <div className="py-10 text-center text-[12px] text-[var(--text-tertiary)]">加载中…</div>}
          {!loading && rules.length === 0 && (
            <div className="py-10 text-center text-[12px] text-[var(--text-tertiary)]">还没有规则，先在上方新增一条</div>
          )}
          {!loading && rules.length > 0 && (
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-2 py-2 text-left font-bold">关键字</th>
                  <th className="px-2 py-2 text-left font-bold">大项</th>
                  <th className="px-2 py-2 text-center font-bold">优先级</th>
                  <th className="px-2 py-2 text-center font-bold">排序</th>
                  <th className="px-2 py-2 text-center font-bold">状态</th>
                  <th className="px-2 py-2 text-right font-bold">操作</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className="border-t border-[var(--border-subtle)] hover:bg-[var(--bg-surface)]">
                    <td className="px-2 py-1.5">{rule.pattern}</td>
                    <td className="px-2 py-1.5 font-semibold text-[var(--text-primary)]">{rule.group_name}</td>
                    <td className="cpv-num px-2 py-1.5 text-center text-[var(--text-secondary)]">{rule.priority}</td>
                    <td className="cpv-num px-2 py-1.5 text-center text-[var(--text-secondary)]">{rule.sort_order}</td>
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => toggle(rule)}
                        disabled={saving}
                        className={`cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          rule.is_enabled ? 'bg-[var(--ok-50)] text-[var(--ok-600)]' : 'bg-[var(--border-subtle)] text-[var(--text-tertiary)]'
                        }`}
                      >
                        {rule.is_enabled ? '启用' : '停用'}
                      </button>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => startEdit(rule)}
                        className="mr-2 cursor-pointer text-[12px] font-semibold text-[var(--brand-primary)]"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(rule)}
                        disabled={saving}
                        className="cursor-pointer text-[12px] font-semibold text-[var(--red)]"
                      >
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
    </Drawer>
  )
}
