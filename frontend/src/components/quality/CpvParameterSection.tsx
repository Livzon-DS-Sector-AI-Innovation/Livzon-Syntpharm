'use client'

import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useState } from 'react'
import { deleteCpvParameter, fetchCpvParametersServer } from '@/actions/quality-cpv'
import type { CpvParameter } from '@/types/quality-cpv'
import { CpvParameterDrawer } from './CpvParameterDrawer'

interface CpvParameterSectionProps {
  productId: string
  type: 'CPP' | 'CQA'
  parameters: CpvParameter[]
  onChanged: (parameters: CpvParameter[]) => void
}

function formatRange(lower: number | null, upper: number | null): string {
  if (lower == null && upper == null) return '-'
  return `${lower ?? '-'} ~ ${upper ?? '-'}`
}

export function CpvParameterSection({ productId, type, parameters, onChanged }: CpvParameterSectionProps) {
  const { modal } = useAppError()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState<CpvParameter | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<unknown>(null)

  async function refresh() {
    const latest = await fetchCpvParametersServer(productId, type)
    onChanged(latest)
  }

  function openCreate() {
    setEditing(null)
    setDrawerOpen(true)
  }

  function openEdit(parameter: CpvParameter) {
    setEditing(parameter)
    setDrawerOpen(true)
  }

  function handleDelete(parameter: CpvParameter) {
    modal.confirm({
      title: `确认删除参数「${parameter.name}」？`,
      content: '删除后历史实测值仍保留。',
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        setBusyId(parameter.id)
        setErrorMsg(null)
        try {
          await deleteCpvParameter(parameter.id)
          await refresh()
        } catch (err: unknown) {
          setErrorMsg(err)
        } finally {
          setBusyId(null)
        }
      },
    })
  }

  return (
    <div className="bg-white rounded-xl border border-[var(--border-default)] p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">{type} 参数配置</h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Excel 导入按参数名称或代码匹配列，未配置参数时无法导入数据
          </p>
        </div>
        <button
          onClick={openCreate}
          className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 text-sm font-medium"
        >
          新增参数
        </button>
      </div>

      {errorMsg ? <ErrorAlert error={errorMsg} className="mb-3" /> : null}

      {parameters.length === 0 ? (
        <div className="text-center py-10 text-[var(--text-secondary)] text-sm">
          暂无 {type} 参数，请先点击「新增参数」完成配置
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[var(--border-subtle)] text-sm">
            <thead className="bg-[var(--bg-surface)]">
              <tr>
                <th className="px-3 py-2 text-left font-medium text-[var(--text-secondary)]">参数名称</th>
                <th className="px-3 py-2 text-left font-medium text-[var(--text-secondary)]">代码</th>
                <th className="px-3 py-2 text-left font-medium text-[var(--text-secondary)]">单位</th>
                <th className="px-3 py-2 text-left font-medium text-[var(--text-secondary)]">标准范围</th>
                <th className="px-3 py-2 text-left font-medium text-[var(--text-secondary)]">内控范围</th>
                <th className="px-3 py-2 text-left font-medium text-[var(--text-secondary)]">目标值</th>
                <th className="px-3 py-2 text-center font-medium text-[var(--text-secondary)]">状态</th>
                <th className="px-3 py-2 text-center font-medium text-[var(--text-secondary)]">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {parameters.map((parameter) => (
                <tr key={parameter.id} className="hover:bg-[var(--bg-hover)]">
                  <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{parameter.name}</td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">{parameter.code || '-'}</td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">{parameter.unit || '-'}</td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">
                    {formatRange(parameter.lower_limit, parameter.upper_limit)}
                  </td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">
                    {formatRange(parameter.control_lower, parameter.control_upper)}
                  </td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">{parameter.target_value ?? '-'}</td>
                  <td className="px-3 py-2 text-center">
                    <span
                      className={`px-2 py-0.5 text-xs rounded-full font-medium ${
                        parameter.is_enabled ? 'bg-[var(--ok-50)] text-[var(--ok-600)]' : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {parameter.is_enabled ? '启用' : '停用'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center whitespace-nowrap">
                    <button
                      onClick={() => openEdit(parameter)}
                      className="text-[var(--brand-primary)] hover:text-[var(--brand-hover)] mr-3"
                      disabled={busyId === parameter.id}
                    >
                      编辑
                    </button>
                    <button
                      onClick={() => handleDelete(parameter)}
                      className="text-[var(--red)] hover:opacity-80 disabled:opacity-50"
                      disabled={busyId === parameter.id}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CpvParameterDrawer
        open={drawerOpen}
        productId={productId}
        dataType={type}
        parameter={editing}
        onClose={() => setDrawerOpen(false)}
        onSaved={() => {
          void refresh()
        }}
      />
    </div>
  )
}
