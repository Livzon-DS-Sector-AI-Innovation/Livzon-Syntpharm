'use client'

import { queryKeys } from '@/lib/query/keys'
import { useState } from "react"
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useQuery } from '@tanstack/react-query'
import { useListRefresh } from '@/hooks/useListRefresh'
import Link from "next/link"
import * as XLSX from "xlsx"
import { fetchCqaBatchesWide, fetchCppBatchesWide } from "@/lib/api/client/quality-cpv"
import { CpvParameter, CpvBatchWide, CpvProduct } from "@/types/quality-cpv"
import { CpvImportDrawer } from "@/components/quality/CpvImportDrawer"

type BatchDataType = 'CPP' | 'CQA'

interface Props {
  productId: string
  initialProduct: CpvProduct
  initialParameters: CpvParameter[]
  dataType: BatchDataType
}

/** 工艺参数统一保留两位小数；非数字原样返回 */
function fmtNum(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-'
  const num = Number(value)
  if (!Number.isFinite(num)) return String(value)
  return String(Math.round(num * 100) / 100)
}

/** 质量属性原样展示字符串，不做数值格式化 */
function fmtRaw(value: unknown): string {
  return value !== null && value !== undefined && value !== '' ? String(value) : '-'
}

/**
 * CPP / CQA 批次页只有「数据类型」不同（接口、标题、导出名、数值格式、缓存 key），
 * 页面骨架完全一致，这里按 dataType 配置差异，避免两页各改一遍。
 */
const BATCH_CONFIG = {
  CPP: {
    title: 'CPP 批次数据',
    crumb: 'CPP 数据',
    api: fetchCppBatchesWide,
    sheetName: 'CPP数据',
    filePrefix: 'cpp_batches',
    queryKey: queryKeys.cppBatches,
    invalidateKey: 'cpp-batches' as const,
    fmt: fmtNum,
  },
  CQA: {
    title: 'CQA 质量属性批次数据',
    crumb: 'CQA 数据',
    api: fetchCqaBatchesWide,
    sheetName: 'CQA数据',
    filePrefix: 'cqa_batches',
    queryKey: queryKeys.cqaBatches,
    invalidateKey: 'cqa-batches' as const,
    fmt: fmtRaw,
  },
} satisfies Record<BatchDataType, unknown>

export function BatchDataClient({ productId, initialProduct, initialParameters, dataType }: Props) {
  const config = BATCH_CONFIG[dataType]
  const { message } = useAppError()
  const refreshList = useListRefresh()
  const [parameters] = useState<CpvParameter[]>(initialParameters ?? [])
  const [page, setPage] = useState(1)
  const [exporting, setExporting] = useState(false)
  const [batchNo, setBatchNo] = useState("")
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  const [drawerOpen, setDrawerOpen] = useState(false)

  const { data: queryData, isLoading: queryLoading } = useQuery({
    queryKey: config.queryKey(productId, batchNo, startDate, endDate, page),
    queryFn: async () => {
      const batchesData = await config.api(productId, {
        batch_no: batchNo || undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        page,
        page_size: 20,
      })
      return { items: batchesData.items, total: batchesData.total }
    },
  })

  // Use query data directly
  const batches = queryData?.items || []
  const total = queryData?.total || 0
  const loading = queryLoading




  function handleSearch() { setPage(1) }

  async function handleExport() {
    try {
      setExporting(true);
      const allItems: CpvBatchWide[] = [];
      let currentPage = 1;
      const pageSize = 200;
      let totalPages = 1;
      while (currentPage <= totalPages) {
        const result = await config.api(productId, {
          batch_no: batchNo || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          page: currentPage,
          page_size: pageSize,
        });
        allItems.push(...result.items);
        totalPages = Math.ceil(result.total / pageSize);
        currentPage++;
      }
      const headers = ["批号", "生产日期", ...parameters.map(p => p.name + (p.unit ? `(${p.unit})` : "")), "状态"];
      const rows = allItems.map(b => [
        b.batch_no,
        b.production_date,
        ...parameters.map(p => fmtNum(b.parameters[p.name]?.value)),
        b.has_abnormal ? "异常" : "正常"
      ]);
      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, config.sheetName);
      const productName = initialProduct?.name || "未知产品";
      const dateStr = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `${config.filePrefix}_${productName}_${dateStr}.xlsx`);
    } catch (err) {
      console.error("导出失败:", err);
      message.error(formatError(err, '导出失败'))
    } finally {
      setExporting(false);
    }
  }

  const totalPages = Math.ceil(total / 20)

  if (loading && batches.length === 0) return <div className="p-6 text-center text-[var(--text-secondary)]">加载中...</div>

  return (
    <div className="p-6 space-y-6">
      <div className="text-sm text-[var(--text-secondary)]">
        <Link href="/quality/cpv" className="hover:text-purple-600">持续工艺验证</Link>
        <span className="mx-2">/</span>
        <Link href={`/quality/cpv/${productId}`} className="hover:text-purple-600">产品详情</Link>
        <span className="mx-2">/</span>
        <span className="text-[var(--text-primary)]">{config.crumb}</span>
      </div>

      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">{config.title}</h1>
        <div className="flex gap-2">
          <button onClick={() => setDrawerOpen(true)} className="px-4 py-2 bg-[var(--brand-primary)] text-white rounded-lg hover:bg-[var(--brand-hover)] text-sm font-medium">
            上传 Excel
          </button>
          <button onClick={handleExport} disabled={exporting} className="px-4 py-2 bg-[var(--brand-primary)] text-white rounded-lg hover:bg-[var(--brand-hover)] text-sm font-medium">
            {exporting ? "导出中..." : "导出 Excel"}
          </button>
        </div>
      </div>

      <div className="bg-[var(--bg-elevated)] rounded-xl border border-[var(--border-default)] p-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">批号</label>
            <input type="text" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} placeholder="输入批号" className="w-full px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">开始日期</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">结束日期</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm" />
          </div>
          <div className="flex items-end gap-2">
            <button onClick={handleSearch} className="px-4 py-2 bg-[var(--brand-primary)] text-white rounded-lg hover:bg-[var(--brand-hover)] text-sm">查询</button>
            <button onClick={() => { setBatchNo(""); setStartDate(""); setEndDate(""); setPage(1) }} className="px-4 py-2 bg-[var(--bg-surface)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--brand-tint-hover)] text-sm">重置</button>
          </div>
        </div>
      </div>

      <div className="bg-[var(--bg-elevated)] rounded-xl border border-[var(--border-default)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-surface)] border-b border-[var(--border-default)]">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-[var(--text-secondary)] sticky left-0 bg-[var(--bg-surface)]">批号</th>
                <th className="px-4 py-3 text-left font-medium text-[var(--text-secondary)]">生产日期</th>
                {parameters.map((p) => (
                  <th key={p.id} className="px-4 py-3 text-left font-medium text-[var(--text-secondary)] whitespace-nowrap">
                    {p.name} {p.unit ? `(${p.unit})` : ""}
                  </th>
                ))}
                <th className="px-4 py-3 text-center font-medium text-[var(--text-secondary)]">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {batches.map((batch) => (
                <tr key={batch.id} className="hover:bg-[var(--bg-hover)]">
                  <td className="px-4 py-3 font-medium sticky left-0 bg-[var(--bg-elevated)]">{batch.batch_no}</td>
                  <td className="px-4 py-3 text-[var(--text-secondary)] whitespace-nowrap">{batch.production_date}</td>
                  {parameters.map((p) => {
                    const d = batch.parameters[p.name]
                    return (
                      <td key={p.id} className={`px-4 py-3 whitespace-nowrap ${d?.is_abnormal ? "text-[var(--red)] font-semibold bg-[var(--red-bg)]" : ""}`}>
                        {config.fmt(d?.value)}
                      </td>
                    )
                  })}
                  <td className="px-4 py-3 text-center">
                    {batch.has_abnormal ? (
                      <span className="px-2 py-1 text-xs bg-[var(--red-bg)] text-[var(--red)] rounded-full font-medium">异常</span>
                    ) : (
                      <span className="px-2 py-1 text-xs bg-[var(--ok-50)] text-[var(--ok-600)] rounded-full font-medium">正常</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {batches.length === 0 && <div className="text-center py-12 text-[var(--text-secondary)]">暂无数据</div>}
      </div>

      {total > 20 && (
        <div className="flex justify-between items-center">
          <div className="text-sm text-[var(--text-secondary)]">共 {total} 条记录，第 {page}/{totalPages} 页</div>
          <div className="flex gap-2">
            <button onClick={() => setPage(1)} disabled={page === 1} className="px-3 py-1 border border-[var(--border-default)] rounded text-sm disabled:opacity-50">首页</button>
            <button onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1} className="px-3 py-1 border border-[var(--border-default)] rounded text-sm disabled:opacity-50">上一页</button>
            <button onClick={() => setPage(Math.min(totalPages, page + 1))} disabled={page >= totalPages} className="px-3 py-1 border border-[var(--border-default)] rounded text-sm disabled:opacity-50">下一页</button>
            <button onClick={() => setPage(totalPages)} disabled={page >= totalPages} className="px-3 py-1 border border-[var(--border-default)] rounded text-sm disabled:opacity-50">末页</button>
          </div>
        </div>
      )}

      <CpvImportDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        productId={productId}
        productName={initialProduct?.name || ""}
        dataType={dataType}
        onSuccess={() => refreshList([[config.invalidateKey]])}
      />
    </div>
  )
}
