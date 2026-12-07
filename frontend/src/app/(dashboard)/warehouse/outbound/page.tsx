import Link from 'next/link'

export const dynamic = 'force-dynamic'

export default function WarehouseOutboundPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="mb-1 text-[22px] font-semibold text-[var(--color-charcoal)]">出库管理</h1>
        <p className="text-[13px] text-[var(--color-steel)]">出库业务本期未开放，页面仅保留入口。</p>
      </div>

      <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-xl border border-[var(--color-hairline)] bg-white px-6 py-12 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-surface)] text-[20px] text-[var(--color-steel)]">
          ⇥
        </div>
        <div className="text-[16px] font-medium text-[var(--color-charcoal)]">本期暂未开放</div>
        <div className="max-w-[420px] text-[13px] leading-6 text-[var(--color-steel)]">
          出库记录与出库单据将在后续版本上线。当前可先在入库管理中查看原料入库台账与槽车专用表。
        </div>
        <div className="mt-2 flex items-center gap-3">
          <Link
            href="/warehouse/inbound/raw-materials"
            className="rounded-lg bg-[var(--color-primary)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--color-primary-pressed)]"
          >
            前往入库管理
          </Link>
          <Link
            href="/warehouse"
            className="rounded-lg border border-[var(--color-hairline-strong)] px-4 py-2 text-[13px] text-[var(--color-charcoal)] hover:bg-[var(--color-surface)]"
          >
            返回仓储概览
          </Link>
        </div>
      </div>
    </div>
  )
}