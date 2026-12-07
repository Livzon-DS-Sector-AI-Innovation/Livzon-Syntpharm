'use client'

import { useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, DatePicker, Input, Select, Space } from 'antd'
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

type InboundFilterVariant = 'raw' | 'tanker' | 'reports'

interface InboundFilterBarProps {
  /** 查询提交的目标路由 */
  path: string
  /** 当前生效筛选（来自 URL），用于回填控件 */
  values: Record<string, string | undefined>
  variant: InboundFilterVariant
}

interface FilterDraft {
  keyword?: string
  batch_no?: string
  material_name?: string
  status?: string
  start_date?: string
  end_date?: string
}

const REPORT_STATUS_OPTIONS = [
  { value: 'pending', label: '待识别' },
  { value: 'processing', label: '识别中' },
  { value: 'extracted', label: '待校对' },
  { value: 'confirmed', label: '已校对' },
  { value: 'written_to_excel', label: '已写请验表' },
  { value: 'failed', label: '识别失败' },
]

function draftFromValues(values: Record<string, string | undefined>): FilterDraft {
  return {
    keyword: values.keyword || undefined,
    batch_no: values.batch_no || undefined,
    material_name: values.material_name || undefined,
    status: values.status || undefined,
    start_date: values.start_date || undefined,
    end_date: values.end_date || undefined,
  }
}

export function InboundFilterBar({ path, values, variant }: InboundFilterBarProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()
  const [draft, setDraft] = useState<FilterDraft>(() => draftFromValues(values))

  // 浏览器前进/后退会换掉 URL：把控件回填成当前 URL 的条件
  const filterSignature = JSON.stringify(values)
  const [syncedSignature, setSyncedSignature] = useState(filterSignature)
  if (syncedSignature !== filterSignature) {
    setSyncedSignature(filterSignature)
    setDraft(draftFromValues(values))
  }

  const patch = (next: Partial<FilterDraft>) => setDraft((prev) => ({ ...prev, ...next }))

  const navigate = (url: string) => {
    startTransition(() => {
      router.push(url)
    })
  }

  const handleSearch = () => {
    const params = new URLSearchParams()
    Object.entries(draft).forEach(([key, value]) => {
      if (value) params.set(key, value)
    })
    params.set('page', '1')
    // 保持用户当前选择的每页条数
    const pageSize = searchParams.get('page_size')
    if (pageSize) params.set('page_size', pageSize)
    navigate(`${path}?${params.toString()}`)
  }

  const handleReset = () => {
    setDraft({})
    navigate(path)
  }

  return (
    <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
      <div className="flex flex-wrap items-center gap-3">
        {variant === 'reports' ? (
          <>
            <Input
              allowClear
              prefix={<SearchOutlined className="text-[var(--color-stone)]" />}
              placeholder="文件名"
              className="w-full sm:w-[220px]"
              value={draft.keyword}
              onChange={(event) => patch({ keyword: event.target.value || undefined })}
              onPressEnter={handleSearch}
            />
            <Select
              allowClear
              placeholder="请选择状态"
              className="w-full sm:w-[180px]"
              value={draft.status}
              options={REPORT_STATUS_OPTIONS}
              onChange={(value) => patch({ status: value })}
            />
          </>
        ) : (
          <>
            <Input
              allowClear
              prefix={<SearchOutlined className="text-[var(--color-stone)]" />}
              placeholder="关键字（物料 / 供应商 / 批号）"
              className="w-full sm:w-[220px]"
              value={draft.keyword}
              onChange={(event) => patch({ keyword: event.target.value || undefined })}
              onPressEnter={handleSearch}
            />
            <Input
              allowClear
              placeholder="厂内批号"
              className="w-full sm:w-[170px]"
              value={draft.batch_no}
              onChange={(event) => patch({ batch_no: event.target.value || undefined })}
              onPressEnter={handleSearch}
            />
            <Input
              allowClear
              placeholder="物料名称"
              className="w-full sm:w-[170px]"
              value={draft.material_name}
              onChange={(event) => patch({ material_name: event.target.value || undefined })}
              onPressEnter={handleSearch}
            />
            <DatePicker
              className="w-full sm:w-[150px]"
              placeholder="入库起"
              allowClear
              value={draft.start_date ? dayjs(draft.start_date) : null}
              onChange={(value) => patch({ start_date: value ? value.format('YYYY-MM-DD') : undefined })}
            />
            <DatePicker
              className="w-full sm:w-[150px]"
              placeholder="入库止"
              allowClear
              value={draft.end_date ? dayjs(draft.end_date) : null}
              onChange={(value) => patch({ end_date: value ? value.format('YYYY-MM-DD') : undefined })}
            />
          </>
        )}
        <Space wrap className="w-full sm:w-auto">
          <Button type="primary" icon={<SearchOutlined />} loading={isPending} onClick={handleSearch}>
            查询
          </Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>
            重置
          </Button>
        </Space>
      </div>
    </section>
  )
}