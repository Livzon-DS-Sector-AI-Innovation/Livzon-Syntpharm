'use client'

import { useState } from 'react'
import { createCpvParameter, updateCpvParameter } from '@/actions/quality-cpv'
import type { CreateCpvParameterInput, CpvParameter } from '@/types/quality-cpv'

interface CpvParameterDrawerProps {
  open: boolean
  productId: string
  dataType: 'CPP' | 'CQA'
  parameter?: CpvParameter | null
  onClose: () => void
  onSaved: () => void
}

interface FormState {
  name: string
  code: string
  unit: string
  lowerLimit: string
  upperLimit: string
  controlLower: string
  controlUpper: string
  targetValue: string
  sortOrder: string
  isEnabled: boolean
}

const EMPTY_FORM: FormState = {
  name: '',
  code: '',
  unit: '',
  lowerLimit: '',
  upperLimit: '',
  controlLower: '',
  controlUpper: '',
  targetValue: '',
  sortOrder: '0',
  isEnabled: true,
}

function toNumberOrNull(value: string): number | null {
  const text = value.trim()
  if (!text) return null
  const num = Number(text)
  return Number.isFinite(num) ? num : null
}

function toTextOrNull(value: string): string | null {
  const text = value.trim()
  return text ? text : null
}

function toFormState(parameter?: CpvParameter | null): FormState {
  if (!parameter) return { ...EMPTY_FORM }

  return {
    name: parameter.name,
    code: parameter.code ?? '',
    unit: parameter.unit ?? '',
    lowerLimit: parameter.lower_limit != null ? String(parameter.lower_limit) : '',
    upperLimit: parameter.upper_limit != null ? String(parameter.upper_limit) : '',
    controlLower: parameter.control_lower != null ? String(parameter.control_lower) : '',
    controlUpper: parameter.control_upper != null ? String(parameter.control_upper) : '',
    targetValue: parameter.target_value != null ? String(parameter.target_value) : '',
    sortOrder: String(parameter.sort_order ?? 0),
    isEnabled: parameter.is_enabled,
  }
}

export function CpvParameterDrawer({
  open,
  productId,
  dataType,
  parameter,
  onClose,
  onSaved,
}: CpvParameterDrawerProps) {
  const [form, setForm] = useState<FormState>(toFormState(parameter))
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  // 抽屉打开时重置表单：用渲染期比较代替 effect，避免提交阶段同步 setState
  const [lastOpen, setLastOpen] = useState(open)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) {
      setForm(toFormState(parameter))
      setErrorMsg('')
    }
  }

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit() {
    if (!form.name.trim()) {
      setErrorMsg('参数名称不能为空')
      return
    }

    const payload: CreateCpvParameterInput = {
      parameter_type: dataType,
      name: form.name.trim(),
      code: toTextOrNull(form.code),
      unit: toTextOrNull(form.unit),
      lower_limit: toNumberOrNull(form.lowerLimit),
      upper_limit: toNumberOrNull(form.upperLimit),
      control_lower: toNumberOrNull(form.controlLower),
      control_upper: toNumberOrNull(form.controlUpper),
      target_value: toNumberOrNull(form.targetValue),
      is_enabled: form.isEnabled,
      sort_order: Number(form.sortOrder) || 0,
    }

    setSaving(true)
    setErrorMsg('')
    try {
      if (parameter) {
        const { parameter_type, ...updatePayload } = payload
        void parameter_type
        await updateCpvParameter(parameter.id, updatePayload)
      } else {
        await createCpvParameter(productId, payload)
      }
      onSaved()
      onClose()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error && err.message ? err.message : '保存失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {open && <div className="fixed inset-0 bg-black/30 z-40 transition-opacity" onClick={onClose} />}

      <div
        className={`fixed top-0 right-0 h-full w-[480px] bg-white shadow-2xl z-50 transform transition-transform duration-300 ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
            <h2 className="text-lg font-semibold text-gray-900">
              {parameter ? '编辑' : '新增'} {dataType} 参数
            </h2>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">
              &times;
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                参数名称 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => update('name', e.target.value)}
                placeholder="与 Excel 表头保持一致"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-purple-500 focus:border-purple-500"
                disabled={saving}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">参数代码</label>
                <input
                  type="text"
                  value={form.code}
                  onChange={(e) => update('code', e.target.value)}
                  placeholder="选填，可与表头匹配"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">单位</label>
                <input
                  type="text"
                  value={form.unit}
                  onChange={(e) => update('unit', e.target.value)}
                  placeholder="如 % / °C"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">标准下限</label>
                <input
                  type="number"
                  step="any"
                  value={form.lowerLimit}
                  onChange={(e) => update('lowerLimit', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">标准上限</label>
                <input
                  type="number"
                  step="any"
                  value={form.upperLimit}
                  onChange={(e) => update('upperLimit', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">内控下限</label>
                <input
                  type="number"
                  step="any"
                  value={form.controlLower}
                  onChange={(e) => update('controlLower', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">内控上限</label>
                <input
                  type="number"
                  step="any"
                  value={form.controlUpper}
                  onChange={(e) => update('controlUpper', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">目标值</label>
                <input
                  type="number"
                  step="any"
                  value={form.targetValue}
                  onChange={(e) => update('targetValue', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">排序</label>
                <input
                  type="number"
                  value={form.sortOrder}
                  onChange={(e) => update('sortOrder', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  disabled={saving}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={form.isEnabled}
                onChange={(e) => update('isEnabled', e.target.checked)}
                className="accent-purple-600"
                disabled={saving}
              />
              启用该参数
            </label>

            {errorMsg && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg p-3">{errorMsg}</div>
            )}
          </div>

          <div className="px-6 py-4 border-t border-gray-200 flex gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 text-sm font-medium"
              disabled={saving}
            >
              取消
            </button>
            <button
              onClick={handleSubmit}
              disabled={saving}
              className="flex-1 px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
