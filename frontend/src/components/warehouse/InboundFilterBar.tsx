'use client'

import { useState, useTransition, type KeyboardEvent, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, DatePicker, Input, Space } from 'antd'
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

interface InboundFilterBarProps {
  /** 查询提交的目标路由 */
  path: string
  /** 当前生效筛选（来自 URL），用于回填控件 */
  values: Record<string, string | undefined>
  /** 筛选条右侧扩展操作（如列设置按钮） */
  extra?: ReactNode
}

interface FilterDraft {
  keyword?: string
  batch_no?: string
  material_name?: string
  start_date?: string
  end_date?: string
}

function draftFromValues(values: Record<string, string | undefined>): FilterDraft {
  return {
    keyword: values.keyword || undefined,
    batch_no: values.batch_no || undefined,
    material_name: values.material_name || undefined,
    start_date: values.start_date || undefined,
    end_date: values.end_date || undefined,
  }
}

export function InboundFilterBar({ path, values, extra }: InboundFilterBarProps) {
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

  const handlePressEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    // 避免中文输入法回车确认候选词时误触发查询
    if (event.nativeEvent.isComposing) return
    handleSearch()
  }

  const handleReset = () => {
    setDraft({})
    navigate(path)
  }

  const dateRangeValue: [dayjs.Dayjs | null, dayjs.Dayjs | null] | null =
    draft.start_date || draft.end_date
      ? [
          draft.start_date ? dayjs(draft.start_date) : null,
          draft.end_date ? dayjs(draft.end_date) : null,
        ]
      : null

  return (
    <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        {/* 外层 div 承担响应式宽度，避免 antd 无层级 width:100% 覆盖 Tailwind v4 @layer utilities */}
        <div className="w-full sm:w-[180px]">
          <Input
            allowClear
            prefix={<SearchOutlined className="text-[var(--color-stone)]" />}
            placeholder="物料 / 供应商 / 批号"
            style={{ width: '100%' }}
            value={draft.keyword}
            onChange={(event) => patch({ keyword: event.target.value || undefined })}
            onPressEnter={handlePressEnter}
          />
        </div>
        <div className="w-full sm:w-[122px]">
          <Input
            allowClear
            placeholder="厂内批号"
            style={{ width: '100%' }}
            value={draft.batch_no}
            onChange={(event) => patch({ batch_no: event.target.value || undefined })}
            onPressEnter={handlePressEnter}
          />
        </div>
        <div className="w-full sm:w-[122px]">
          <Input
            allowClear
            placeholder="物料名称"
            style={{ width: '100%' }}
            value={draft.material_name}
            onChange={(event) => patch({ material_name: event.target.value || undefined })}
            onPressEnter={handlePressEnter}
          />
        </div>
        <div className="w-full sm:w-[228px]">
          <DatePicker.RangePicker
            style={{ width: '100%' }}
            placeholder={['入库起', '入库止']}
            allowEmpty={[true, true]}
            allowClear
            value={dateRangeValue}
            onChange={(dates) =>
              patch({
                start_date: dates?.[0] ? dates[0].format('YYYY-MM-DD') : undefined,
                end_date: dates?.[1] ? dates[1].format('YYYY-MM-DD') : undefined,
              })
            }
          />
        </div>
        <Space size={8} wrap className="w-full sm:w-auto">
          <Button type="primary" icon={<SearchOutlined />} loading={isPending} onClick={handleSearch}>
            查询
          </Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>
            重置
          </Button>
        </Space>
        {extra ? <div className="w-full sm:ml-auto sm:w-auto">{extra}</div> : null}
      </div>
    </section>
  )
}