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
          <tr className="bg-[#FAFAFE] text-[#6B7280]">
            <th className="w-[112px] border-b border-[#E9EAF2] bg-[#FAFAFE] px-3 py-3 text-center font-bold">批号</th>
            <th className="w-[92px] border-b border-[#E9EAF2] bg-[#FAFAFE] px-3 py-3 text-center font-bold">生产日期</th>
            {items.map((item) => (
              <th
                key={item.id}
                className={`w-[112px] border-b border-[#E9EAF2] bg-[#FAFAFE] px-3 py-3 text-center font-bold leading-tight ${
                  item.id === selectedItemId ? 'bg-[#F0EFFC] text-[#4F46C9]' : ''
                }`}
              >
                {item.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.batch_no} className="hover:bg-[#FAFAFE]">
              <td className="border-b border-[#F1F2F7] px-3 py-3 text-center font-semibold text-[#1F2937]">
                {row.batch_no}
              </td>
              <td className="border-b border-[#F1F2F7] px-3 py-3 text-center text-[#6B7280]">
                {row.production_date ?? '—'}
              </td>
              {items.map((item) => {
                const value = row.values[item.id]
                const bad = value ? BAD_PATTERN.test(value) : false
                return (
                  <td
                    key={item.id}
                    title={value ?? ''}
                    className={`overflow-hidden text-ellipsis whitespace-nowrap border-b border-[#F1F2F7] px-3 py-3 text-center ${
                      item.id === selectedItemId ? 'bg-[#F0EFFC]' : ''
                    } ${bad ? 'font-bold text-[#D64545]' : value ? 'text-[#1F2937]' : 'text-[#C3C6D4]'}`}
                  >
                    {value ?? '—'}
                  </td>
                )
              })}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={items.length + 2} className="py-10 text-center text-[#9CA3AF]">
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
