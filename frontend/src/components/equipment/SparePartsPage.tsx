'use client'
import { PageHeader } from '@/components/ui'

import { useEffect, useCallback } from 'react'
import {App} from 'antd'
import { useQuery } from '@tanstack/react-query'
import { SparePart, StockWarning } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import { fetchSparePartsClient, fetchStockWarningsClient } from '@/lib/api/client/equipment'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { queryKeys } from '@/lib/query/keys'
import { SparePartTable } from './SparePartTable'
import { SparePartDrawer } from './SparePartDrawer'
import { StockInboundDrawer } from './StockInboundDrawer'

interface SparePartsPageProps {
  initialSpareParts: SparePart[]
  initialSparePartTotal: number
  initialStockWarnings: StockWarning[]
}

export function SparePartsPage({
  initialSpareParts,
  initialSparePartTotal,
  initialStockWarnings,
}: SparePartsPageProps) {
  const {
    sparePartPage, sparePartPageSize, sparePartKeyword,
    setSpareParts, setSparePartTotal, setSparePartLoading, setStockWarnings,
    openSparePartDrawer: _openSparePartDrawer,
  } = useEquipmentStore()

  // 首次渲染先用服务端下发的数据填充 store，避免列表闪空
  useEffect(() => {
    setSpareParts(initialSpareParts)
    setSparePartTotal(initialSparePartTotal)
    setStockWarnings(initialStockWarnings)
  }, [initialSpareParts, initialSparePartTotal, initialStockWarnings, setSpareParts, setSparePartTotal, setStockWarnings])

  // 取数走 React Query；store 是外部状态，用 effect 同步不算「effect + setState 取数」
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.equipmentSpareParts({
      keyword: sparePartKeyword,
      page: sparePartPage,
      page_size: sparePartPageSize,
    }),
    queryFn: async () => {
      const [partsRes, warnings] = await Promise.all([
        fetchSparePartsClient({
          keyword: sparePartKeyword || undefined,
          page: sparePartPage,
          page_size: sparePartPageSize,
        }),
        fetchStockWarningsClient(),
      ])
      return { items: partsRes.items, total: partsRes.total, warnings }
    },
  })

  useEffect(() => {
    if (!data) return
    setSpareParts(data.items)
    setSparePartTotal(data.total)
    setStockWarnings(data.warnings)
    setSparePartLoading(false)
  }, [data, setSpareParts, setSparePartTotal, setStockWarnings, setSparePartLoading])

  useEffect(() => {
    setSparePartLoading(isLoading)
  }, [isLoading, setSparePartLoading])

  const fetchData = useCallback(() => {
    void refetch()
  }, [refetch])

  return (
    <>
      <App>
        <PageHeader title="备件管理" subtitle="备件库存 · 入库管理 · 库存预警 · 物料追踪" />
        {isError ? (
          <DataUnavailable error={error} onRetry={() => void refetch()} />
        ) : (
          <div className="rounded-[var(--radius-panel)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
            <SparePartTable onRefresh={fetchData} />
          </div>
        )}

        <SparePartDrawer onRefresh={fetchData} />
        <StockInboundDrawer onRefresh={fetchData} />
      </App>
    </>
  )
}
