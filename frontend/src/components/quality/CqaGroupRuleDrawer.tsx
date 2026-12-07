'use client'

import { useEffect, useState } from 'react'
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
  const [rules, setRules] = useState<CqaGroupRule[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [editingId, setEditingId] = useState<string | null>(null)

  async function reload() {
    setLoading(true)
    setError('')
    try {
      setRules(await fetchCqaGroupRulesServer())
    } catch (err) {
      console.error(err)
      setError('规则加载失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!isOpen) return
    // 放到微任务里执行：reload 内部的 setLoading 不再发生在 effect 提交阶段
    void Promise.resolve().then(reload)
  }, [isOpen])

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
    setError('')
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
      setError(err instanceof Error ? err.message : '保存失败')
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
    <div className="fixed inset-0 z-50 flex justify-end bg-[rgba(23,26,40,0.44)] backdrop-blur-sm">
      <div className="flex h-full w-[min(760px,96vw)] flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E9EAF2] px-6 py-4">
          <div>
            <h3 className="text-[15px] font-extrabold text-[#1F2937]">CQA 大项映射</h3>
            <p className="mt-1 text-[11.5px] text-[#9CA3AF]">
              检验项目名包含「关键字」时归入对应大项；新建品种时按此规则生成考察项，改这里不用改代码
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

        <div className="border-b border-[#E9EAF2] bg-[#FBFAFF] px-6 py-3">
          <div className="flex flex-wrap items-end gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[#9CA3AF]">关键字</span>
              <input
                value={form.pattern}
                onChange={(event) => setForm({ ...form, pattern: event.target.value })}
                placeholder="如需氧菌"
                className="h-8 w-[140px] rounded-lg border border-[#E9EAF2] px-2.5 text-[12.5px] outline-none focus:border-[#4F46C9]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[#9CA3AF]">大项名</span>
              <input
                value={form.group_name}
                onChange={(event) => setForm({ ...form, group_name: event.target.value })}
                placeholder="如微生物"
                className="h-8 w-[140px] rounded-lg border border-[#E9EAF2] px-2.5 text-[12.5px] outline-none focus:border-[#4F46C9]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[#9CA3AF]">优先级</span>
              <input
                type="number"
                value={form.priority}
                onChange={(event) => setForm({ ...form, priority: Number(event.target.value) })}
                className="h-8 w-[84px] rounded-lg border border-[#E9EAF2] px-2.5 text-[12.5px] outline-none focus:border-[#4F46C9]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold text-[#9CA3AF]">排序</span>
              <input
                type="number"
                value={form.sort_order}
                onChange={(event) => setForm({ ...form, sort_order: Number(event.target.value) })}
                className="h-8 w-[84px] rounded-lg border border-[#E9EAF2] px-2.5 text-[12.5px] outline-none focus:border-[#4F46C9]"
              />
            </label>
            <button
              type="button"
              disabled={saving}
              onClick={submit}
              className="h-8 cursor-pointer rounded-lg px-3.5 text-[12.5px] font-semibold text-white disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg,#5B54D1,#4F46C9)' }}
            >
              {editingId ? '保存修改' : '新增规则'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="h-8 cursor-pointer rounded-lg border border-[#E9EAF2] px-3 text-[12.5px] text-[#6B7280]"
              >
                取消
              </button>
            )}
          </div>
          {error && <div className="mt-2 text-[11.5px] text-[#D64545]">{error}</div>}
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
          {loading && <div className="py-10 text-center text-[12px] text-[#9CA3AF]">加载中…</div>}
          {!loading && rules.length === 0 && (
            <div className="py-10 text-center text-[12px] text-[#9CA3AF]">还没有规则，先在上方新增一条</div>
          )}
          {!loading && rules.length > 0 && (
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-[#FAFAFE] text-[#6B7280]">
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
                  <tr key={rule.id} className="border-t border-[#F1F2F7] hover:bg-[#FBFAFF]">
                    <td className="px-2 py-1.5">{rule.pattern}</td>
                    <td className="px-2 py-1.5 font-semibold text-[#1F2937]">{rule.group_name}</td>
                    <td className="cpv-num px-2 py-1.5 text-center text-[#6B7280]">{rule.priority}</td>
                    <td className="cpv-num px-2 py-1.5 text-center text-[#6B7280]">{rule.sort_order}</td>
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => toggle(rule)}
                        disabled={saving}
                        className={`cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          rule.is_enabled ? 'bg-[#E9F7EF] text-[#1E8E5A]' : 'bg-[#F3F4F6] text-[#9CA3AF]'
                        }`}
                      >
                        {rule.is_enabled ? '启用' : '停用'}
                      </button>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => startEdit(rule)}
                        className="mr-2 cursor-pointer text-[12px] font-semibold text-[#4F46C9]"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(rule)}
                        disabled={saving}
                        className="cursor-pointer text-[12px] font-semibold text-[#D64545]"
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
      </div>
    </div>
  )
}
