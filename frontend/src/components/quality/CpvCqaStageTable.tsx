'use client'

import type { CpvCqaItem, CpvCqaQualRow } from '@/types/quality-cpv'

interface CpvCqaStageTableProps {
  items: CpvCqaItem[]
  rows: CpvCqaQualRow[]
  selectedItemId: string
}

interface ColumnGroup {
  key: string
  name: string
  members: CpvCqaItem[]
  single?: CpvCqaItem
}

const BAD_PATTERN = /不符合|不呈|不合格|阳性/

/**
 * 与 QC 台账一致的表头：有子列的项目合并成大表头（第二行子列名），无子列的直接占一列。
 * 列宽交给浏览器按内容自动分配（table-auto），短字段不会被撑宽、长名称在表头内折行。
 */
export function CpvCqaStageTable({ items, rows, selectedItemId }: CpvCqaStageTableProps) {
  const groups: ColumnGroup[] = []
  for (const item of items) {
    const hasSub = Boolean(item.sub_label)
    if (hasSub) {
      const last = groups[groups.length - 1]
      if (last && !last.single && last.name === item.name) {
        last.members.push(item)
      } else {
        groups.push({ key: item.id, name: item.name, members: [item] })
      }
    } else {
      groups.push({ key: item.id, name: item.name, members: [], single: item })
    }
  }

  const hasSubHeader = groups.some((group) => !group.single)
  const columnCount = groups.reduce((sum, group) => sum + (group.single ? 1 : group.members.length), 0) + 2

  function cellClass(value: string | null, selected: boolean): string {
    const base = 'truncate whitespace-nowrap border-b border-[#F1F2F7] px-1.5 py-2 text-center text-[11.5px]'
    const sel = selected ? 'bg-[#F0EFFC]' : ''
    if (!value) return `${base} text-[#C3C6D4] ${sel}`
    if (BAD_PATTERN.test(value)) return `${base} bg-[#FDECEA] font-bold text-[#D64545] ${sel}`
    return `${base} text-[#1F2937] ${sel}`
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 行数可达上千：纵向滚动收在卡片内，表头吸顶 */}
      <div className="min-h-0 flex-1 overflow-auto">
        {/* 不再强行压到一屏：列多时表格内部横向滚动，列宽按内容给出下限 */}
        <table className="min-w-full table-auto border-collapse text-[11.5px]">
          <thead className="sticky top-0 z-10">
            <tr className="text-[#6B7280]">
              <th
                rowSpan={hasSubHeader ? 2 : 1}
                className="w-[92px] whitespace-nowrap border-b border-r border-[#E9E6F8] bg-gradient-to-b from-[#F8F7FE] to-[#F3F1FD] px-1.5 py-2 text-center text-[11px] font-bold"
              >
                批号
              </th>
              <th
                rowSpan={hasSubHeader ? 2 : 1}
                className="w-[76px] whitespace-nowrap border-b border-r border-[#E9E6F8] bg-gradient-to-b from-[#F8F7FE] to-[#F3F1FD] px-1.5 py-2 text-center text-[11px] font-bold"
              >
                生产日期
              </th>
              {groups.map((group) =>
                group.single ? (
                  (() => {
                    // 主名称一行、括号内容另起一行，长名称自动折行（不再挤压其他列）
                    const matched = group.name.match(/^(.*?)[（(](.*)[）)]$/)
                    return (
                      <th
                        key={group.key}
                        rowSpan={hasSubHeader ? 2 : 1}
                        className={`min-w-[72px] whitespace-normal break-all border-b border-l border-[#E9E6F8] bg-gradient-to-b from-[#F8F7FE] to-[#F3F1FD] px-1 py-2 text-center text-[11px] font-bold leading-[1.35] ${
                          group.single.id === selectedItemId ? 'text-[#4F46C9]' : ''
                        }`}
                        title={group.name}
                      >
                        {matched ? (
                          <>
                            <span className="block">{matched[1]}</span>
                            <span className="block text-[10px] opacity-80">（{matched[2]}）</span>
                          </>
                        ) : (
                          group.name
                        )}
                      </th>
                    )
                  })()
                ) : (
                  <th
                    key={group.key}
                    colSpan={group.members.length}
                    className={`whitespace-normal border-b border-l border-[#E9E6F8] bg-gradient-to-b from-[#F8F7FE] to-[#F3F1FD] px-1 py-2 text-center text-[11px] font-bold leading-tight ${
                      group.members.some((member) => member.id === selectedItemId)
                        ? 'text-[#4F46C9]'
                        : 'text-[#6B7280]'
                    }`}
                    title={group.name}
                  >
                    {group.name}
                  </th>
                ),
              )}
            </tr>
            {hasSubHeader && (
              <tr className="text-[#8B87B0]">
                {groups.map((group) =>
                  group.single
                    ? null
                    : group.members.map((member) => {
                        const label = member.sub_label ?? ''
                        const matched = label.match(/^(.*?)（(.*)）$/)
                        return (
                          <th
                            key={member.id}
                            className={`whitespace-nowrap border-b border-l border-[#E9E6F8] bg-[#FAFAFE] px-1 py-1.5 text-center text-[10.5px] font-medium leading-tight ${
                              member.id === selectedItemId ? 'text-[#4F46C9]' : ''
                            }`}
                            title={label}
                          >
                            {matched ? (
                              <>
                                {matched[1]}
                                <span className="block text-[9.5px] opacity-80">（{matched[2]}）</span>
                              </>
                            ) : (
                              label
                            )}
                          </th>
                        )
                      }),
                )}
              </tr>
            )}
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.batch_no} className="hover:bg-[#FAFAFE]">
                <td className="truncate whitespace-nowrap border-b border-r border-[#F1F2F7] px-1.5 py-2 text-center text-[11px] font-semibold text-[#1F2937]">
                  {row.batch_no}
                </td>
                <td className="truncate whitespace-nowrap border-b border-r border-[#F1F2F7] px-1.5 py-2 text-center text-[11px] text-[#6B7280]">
                  {row.production_date ?? '—'}
                </td>
                {groups.map((group) =>
                  group.single ? (
                    <td
                      key={group.key}
                      title={row.values[group.single.id] ?? ''}
                      className={`${cellClass(row.values[group.single.id] ?? null, group.single.id === selectedItemId)} border-l border-[#F1F2F7]`}
                    >
                      {row.values[group.single.id] ?? '—'}
                    </td>
                  ) : (
                    group.members.map((member) => (
                      <td
                        key={`${row.batch_no}-${member.id}`}
                        title={row.values[member.id] ?? ''}
                        className={`${cellClass(row.values[member.id] ?? null, member.id === selectedItemId)} border-l border-[#F1F2F7]`}
                      >
                        {row.values[member.id] ?? '—'}
                      </td>
                    ))
                  ),
                )}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={columnCount} className="py-10 text-center text-[#9CA3AF]">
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
