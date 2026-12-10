import Link from 'next/link'
import { Breadcrumb } from 'antd'

interface InboundPageHeaderProps {
  title: string
  description: string
}

/**
 * 入库管理四个子页共用的页头：面包屑 + 语义化 h1 + 说明。
 * 与质检「偏差台账」保持同一套页头结构（frontend/AGENTS.md「新增页面的步骤」要求独立 h1）。
 */
export function InboundPageHeader({ title, description }: InboundPageHeaderProps) {
  return (
    <header className="flex flex-col gap-2">
      <Breadcrumb
        items={[
          { title: <Link href="/warehouse">仓储管理</Link> },
          { title: <Link href="/warehouse/inbound/raw-materials">入库管理</Link> },
          { title },
        ]}
      />
      <div>
        <h1 className="text-[22px] font-semibold text-[var(--color-ink)]">{title}</h1>
        <p className="mt-1 text-[13px] text-[var(--color-slate)]">{description}</p>
      </div>
    </header>
  )
}