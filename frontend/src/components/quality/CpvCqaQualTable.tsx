'use client'

import type { CpvCqaItem, CpvCqaQualRow } from '@/types/quality-cpv'

interface CpvCqaQualTableProps {
  items: CpvCqaItem[]
  rows: CpvCqaQualRow[]
  selectedItemId: string
}

const BAD_PATTERN = /不符合|不呈|不合格|阳性/

export function CpvCqaQualTable({ items, rows, selectedItemId }: CpvCqaQualTableProps) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 行数可达上千：纵向滚动收在卡片内，表头吸顶 */}
      <div className="min-h-0 flex-1 overflow-auto">
      <table className="min-w-full table-fixed border-collapse text-[12px]">
        <thead className="sticky top-0 z-10">
          <tr className="bg-[var(--bg-surface)] text-[var(--text-secondary)]">
            <th className="w-[112px] border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-3 text-center font-bold">批号</th>
            <th className="w-[92px] border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-3 text-center font-bold">生产日期</th>
            {items.map((item) => (
              <th
                key={item.id}
                className={`w-[112px] border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-3 text-center font-bold leading-tight ${
                  item.id === selectedItemId ? 'bg-[var(--brand-tint)] text-[var(--brand-primary)]' : ''
                }`}
              >
                {item.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.batch_no} className="hover:bg-[var(--bg-surface)]">
              <td className="border-b border-[var(--border-subtle)] px-3 py-3 text-center font-semibold text-[var(--text-primary)]">
                {row.batch_no}
              </td>
              <td className="border-b border-[var(--border-subtle)] px-3 py-3 text-center text-[var(--text-secondary)]">
                {row.production_date ?? '—'}
              </td>
              {items.map((item) => {
                const value = row.values[item.id]
                const bad = value ? BAD_PATTERN.test(value) : false
                return (
                  <td
                    key={item.id}
                    title={value ?? ''}
                    className={`overflow-hidden text-ellipsis whitespace-nowrap border-b border-[var(--border-subtle)] px-3 py-3 text-center ${
                      item.id === selectedItemId ? 'bg-[var(--brand-tint)]' : ''
                    } ${bad ? 'font-bold text-[var(--red)]' : value ? 'text-[var(--text-primary)]' : 'text-[var(--text-disabled)]'}`}
                  >
                    {value ?? '—'}
                  </td>
                )
              })}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={items.length + 2} className="py-10 text-center text-[var(--text-tertiary)]">
                当前筛选范围内无数据
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
    </div>
  )
}
