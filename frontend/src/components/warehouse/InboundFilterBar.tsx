import type { ReactNode } from 'react'

interface InboundFilterBarProps {
  action: string
  values: Record<string, string | undefined>
  variant: 'raw' | 'tanker' | 'reports'
}

function Field({
  label,
  name,
  defaultValue,
  placeholder,
  type = 'text',
}: {
  label: string
  name: string
  defaultValue?: string
  placeholder?: string
  type?: 'text' | 'date'
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-[var(--color-steel)]">{label}</span>
      <input
        type={type}
        name={name}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-[var(--color-hairline-strong)] bg-white px-3 text-[13px] text-[var(--color-charcoal)] outline-none focus:border-[var(--color-primary)]"
      />
    </label>
  )
}

function Filters({ variant, values }: { variant: InboundFilterBarProps['variant']; values: Record<string, string | undefined> }): ReactNode {
  if (variant === 'reports') {
    return (
      <>
        <Field label="文件名" name="keyword" defaultValue={values.keyword} placeholder="按文件名搜索" />
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-[var(--color-steel)]">状态</span>
          <select
            name="status"
            defaultValue={values.status ?? ''}
            className="h-9 w-full rounded-lg border border-[var(--color-hairline-strong)] bg-white px-3 text-[13px]"
          >
            <option value="">全部</option>
            <option value="pending">待识别</option>
            <option value="processing">识别中</option>
            <option value="extracted">待校对</option>
            <option value="confirmed">已校对</option>
            <option value="written_to_excel">已写请验表</option>
            <option value="failed">识别失败</option>
          </select>
        </label>
      </>
    )
  }

  return (
    <>
      <Field label="关键字" name="keyword" defaultValue={values.keyword} placeholder="物料 / 供应商 / 批号" />
      <Field label="厂内批号" name="batch_no" defaultValue={values.batch_no} placeholder="如 20261207001" />
      <Field label="物料名称" name="material_name" defaultValue={values.material_name} placeholder="按物料筛选" />
      {variant === 'tanker' ? (
        <Field label="车牌号" name="vehicle_no" defaultValue={values.vehicle_no} placeholder="如 粤C12345" />
      ) : null}
      <Field label="入库起" name="start_date" defaultValue={values.start_date} type="date" />
      <Field label="入库止" name="end_date" defaultValue={values.end_date} type="date" />
    </>
  )
}

export function InboundFilterBar({ action, values, variant }: InboundFilterBarProps) {
  return (
    <form
      method="get"
      action={action}
      className="rounded-xl border border-[var(--color-hairline)] bg-white px-5 py-4"
    >
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Filters variant={variant} values={values} />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button
          type="submit"
          className="h-9 cursor-pointer rounded-lg bg-[var(--color-primary)] px-4 text-[13px] font-medium text-white hover:bg-[var(--color-primary-pressed)]"
        >
          查询
        </button>
        <a
          href={action}
          className="h-9 rounded-lg border border-[var(--color-hairline-strong)] px-4 text-[13px] leading-9 text-[var(--color-charcoal)] hover:bg-[var(--color-surface)]"
        >
          重置
        </a>
      </div>
    </form>
  )
}