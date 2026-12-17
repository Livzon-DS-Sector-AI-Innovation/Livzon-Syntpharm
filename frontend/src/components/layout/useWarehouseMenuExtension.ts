'use client'

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchWarehouseFeishuTablesByParams } from '@/lib/api/client/warehouse'
import type { SubMenuItem } from '@/lib/menu-config'
import type { WarehouseFeishuBusinessDomain, WarehouseFeishuTable } from '@/types/warehouse'

/**
 * 菜单扩展点：仓储模块的飞书多维表格子项。
 *
 * 收口原因：侧栏壳层不应硬编码单一业务模块的数据源。后续如需给其他模块注入动态子菜单，
 * 按同样形态新增一个 `use*MenuExtension`，在 Sidebar 里组装即可。
 */
const warehouseDomainMeta: Record<
  WarehouseFeishuBusinessDomain,
  { menuKey: string; routeSegment: string }
> = {
  finished_product: { menuKey: 'raw-material', routeSegment: 'raw-material' },
  materials_packaging: { menuKey: 'packaging', routeSegment: 'packaging' },
  hardware: { menuKey: 'product', routeSegment: 'product' },
}

function buildWarehouseTablePath(table: WarehouseFeishuTable): string | null {
  const meta = warehouseDomainMeta[table.business_domain]
  if (!meta || !table.id) return null
  const params = new URLSearchParams({ table_id: table.id })
  return `/warehouse/${meta.routeSegment}?${params.toString()}`
}

function buildWarehouseTableLabel(table: WarehouseFeishuTable): string {
  return `${table.name}（${table.record_count || 0} 条）`
}

export function withWarehouseTables(
  items: SubMenuItem[],
  tables: WarehouseFeishuTable[],
): SubMenuItem[] {
  const tablesByMenuKey = tables.reduce<Record<string, SubMenuItem[]>>((acc, table) => {
    const meta = warehouseDomainMeta[table.business_domain]
    const path = buildWarehouseTablePath(table)
    if (!meta || !path || !table.id) return acc

    acc[meta.menuKey] = [
      ...(acc[meta.menuKey] || []),
      {
        key: `${meta.menuKey}-table-${table.id}`,
        label: buildWarehouseTableLabel(table),
        path,
      },
    ]
    return acc
  }, {})

  return items.map((item) => {
    const tableItems = tablesByMenuKey[item.key]
    if (!tableItems?.length) return item

    return {
      ...item,
      path: '',
      children: tableItems,
    }
  })
}

/** 仓储菜单展开时才拉取已启用的飞书表 */
export function useWarehouseMenuExtension(enabled: boolean): WarehouseFeishuTable[] {
  const { data } = useQuery({
    queryKey: ['warehouse-feishu-tables'],
    queryFn: () => fetchWarehouseFeishuTablesByParams({ enabled: true }),
    enabled,
  })
  return useMemo(() => data ?? [], [data])
}