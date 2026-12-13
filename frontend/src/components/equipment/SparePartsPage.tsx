'use client'
import { PageHeader } from '@/components/ui'

import { useEffect, useCallback } from 'react'
import {App} from 'antd'
import { SparePart, StockWarning } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import { fetchSparePartsClient, fetchStockWarningsClient } from '@/lib/api/client/equipment'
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

  useEffect(() => {
    setSpareParts(initialSpareParts)
    setSparePartTotal(initialSparePartTotal)
    setStockWarnings(initialStockWarnings)
  }, [initialSpareParts, initialSparePartTotal, initialStockWarnings, setSpareParts, setSparePartTotal, setStockWarnings])

  const fetchData = useCallback(async () => {
    setSparePartLoading(true)
    try {
      const [partsRes, warnings] = await Promise.all([
        fetchSparePartsClient({
          keyword: sparePartKeyword || undefined,
          page: sparePartPage, page_size: sparePartPageSize,
        }),
        fetchStockWarningsClient(),
      ])
      setSpareParts(partsRes.items)
      setSparePartTotal(partsRes.total)
      setStockWarnings(warnings)
    } catch (e) {
      console.error('获取备件数据失败:', e)
    } finally {
      setSparePartLoading(false)
    }
  }, [sparePartKeyword, sparePartPage, sparePartPageSize, setSpareParts, setSparePartTotal, setSparePartLoading, setStockWarnings])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  return (
    <>
      <App>
        <PageHeader title="备件管理" subtitle="备件库存 · 入库管理 · 库存预警 · 物料追踪" />
        <div className="rounded-[var(--radius-panel)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <SparePartTable onRefresh={fetchData} />
        </div>

        <SparePartDrawer onRefresh={fetchData} />
        <StockInboundDrawer onRefresh={fetchData} />
      </App>
    </>
  )
}
