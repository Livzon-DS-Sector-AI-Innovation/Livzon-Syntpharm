import Link from 'next/link'

import { PageBoundary } from '@/components/common/PageBoundary'
import { loadPageData } from '@/lib/api/server/page-data'
import { fetchWarehouseFeishuTables } from '@/lib/api/server/warehouse'
import type { WarehouseFeishuTable } from '@/types/warehouse'

export const dynamic = 'force-dynamic'

interface QuickEntry {
  href: string
  label: string
  description: string
}

const QUICK_ENTRIES: QuickEntry[] = [
  { href: '/warehouse/inbound/raw-materials', label: '入库管理', description: '原料入库台账、槽车专用表与报告单识别' },
  { href: '/warehouse/outbound', label: '出库管理', description: '出库记录与单据（本期未开放）' },
  { href: '/warehouse/raw-material', label: '原料管理', description: '原料飞书多维表同步快照' },
  { href: '/warehouse/packaging', label: '包装管理', description: '原辅料及包材飞书同步快照' },
  { href: '/warehouse/product', label: '成品管理', description: '成品与五金飞书同步快照' },
  { href: '/warehouse/feishu-config', label: '飞书配置', description: '应用凭证、数据表启用与同步' },
  { href: '/warehouse/settings', label: '模块配置', description: '仓储运行时参数与批号规则' },
]

function formatDateTime(value?: string | null): string {
  if (!value) return '暂无同步记录'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '暂无同步记录'
  return date.toLocaleString('zh-CN')
}

function summarize(tables: WarehouseFeishuTable[]) {
  const enabled = tables.filter((table) => table.is_enabled)
  const recordCount = enabled.reduce((total, table) => total + (table.record_count || 0), 0)
  const latestSyncedAt = enabled
    .map((table) => table.last_synced_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1)
  return { enabledCount: enabled.length, totalCount: tables.length, recordCount, latestSyncedAt }
}

export default async function WarehouseOverviewPage() {
  const result = await loadPageData(() => fetchWarehouseFeishuTables())

  return (
    <div>
      <h1 className="mb-2 text-[22px] font-semibold text-[var(--color-charcoal)]">仓储概览</h1>
      <p className="mb-6 text-[14px] text-[var(--color-steel)]">
        仓储模块入口：入库管理（原料台账 / 槽车表 / 报告单识别）、出库管理、飞书多维表同步与库存快照。
      </p>

      <PageBoundary result={result} level="block">
        {(tables) => {
          const stats = summarize(tables)
          return (
            <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-4">
              <div className="rounded bg-white p-4 shadow">
                <p className="text-[13px] text-[var(--color-steel)]">飞书数据表</p>
                <p className="mt-1 text-[22px] font-semibold text-[var(--color-charcoal)]">
                  {stats.enabledCount}
                  <span className="ml-1 text-[13px] font-normal text-[var(--color-steel)]">
                    / {stats.totalCount} 已启用
                  </span>
                </p>
              </div>
              <div className="rounded bg-white p-4 shadow">
                <p className="text-[13px] text-[var(--color-steel)]">已同步记录</p>
                <p className="mt-1 text-[22px] font-semibold text-[var(--color-charcoal)]">
                  {stats.recordCount}
                </p>
              </div>
              <div className="rounded bg-white p-4 shadow md:col-span-2">
                <p className="text-[13px] text-[var(--color-steel)]">最近同步时间</p>
                <p className="mt-1 text-[15px] font-medium text-[var(--color-charcoal)]">
                  {formatDateTime(stats.latestSyncedAt)}
                </p>
              </div>
            </div>
          )
        }}
      </PageBoundary>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {QUICK_ENTRIES.map((entry) => (
          <Link
            key={entry.href}
            href={entry.href}
            className="rounded bg-white p-4 shadow transition-colors hover:bg-[var(--color-surface)]"
          >
            <p className="text-[15px] font-medium text-[var(--color-charcoal)]">{entry.label}</p>
            <p className="mt-1 text-[13px] text-[var(--color-steel)]">{entry.description}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}