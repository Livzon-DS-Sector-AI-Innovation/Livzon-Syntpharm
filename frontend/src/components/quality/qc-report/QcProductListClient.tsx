'use client'

import { queryKeys } from '@/lib/query/keys'
import { formatError } from '@/lib/errors'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { deleteQcProductAction } from '@/actions/qc-report'
import { QcProductDeleteDialog } from '@/components/quality/qc-report/QcProductDeleteDialog'
import { fetchQcAttentionBatchesClient, fetchQcProductsClient } from '@/lib/api/client/qc-report'
import { CreateProductDrawer } from './CreateProductDrawer'
import { QcStandardDrawer } from './QcStandardDrawer'
import { AttentionBatchPanel } from './AttentionBatchPanel'
import { QcLevelPill } from './QcLevelPill'
import type { QcAttentionBatch, QcLevel, QcProductListItem } from '@/types/qc-report'
import {
  QC_LEVEL_OPTIONS,
  QC_LEVEL_STYLE,
} from '@/types/qc-report'

interface Props {
  initialProducts: QcProductListItem[]
  initialAttention: QcAttentionBatch[]
  loadFailed?: boolean
}

/** 四色判定分布条：按各等级占比分段，颜色取判定色的指示方块色。 */
function DistributionBar({ product }: { product: QcProductListItem }) {
  const total = product.batch_count
  if (!total) return <span className="qc-distbar shrink-0" aria-hidden />

  const all: { level: QcLevel; count: number }[] = [
    { level: 'normal', count: product.normal_count },
    { level: 'trend', count: product.trend_count },
    { level: 'internal', count: product.internal_count },
    { level: 'oos', count: product.oos_count },
  ]
  const parts = all.filter((part) => part.count > 0)

  return (
    <span className="qc-distbar shrink-0" title={`正常 ${product.normal_count} · 超趋势 ${product.trend_count} · 超内控 ${product.internal_count} · 超法定 ${product.oos_count}`}>
      {parts.map((part) => (
        <i
          key={part.level}
          style={{ width: `${(part.count / total) * 100}%`, background: QC_LEVEL_STYLE[part.level].dot }}
        />
      ))}
    </span>
  )
}

export function QcProductListClient({ initialProducts, initialAttention, loadFailed }: Props) {
  const { message } = useAppError()
  const router = useRouter()
  // 首页两栏数据交给 React Query：SSR 数据作为 initialData，
  // 挂载后自动在后台对齐一次，不再用 useEffect 取数 + setState。
  const homeQuery = useQuery({
    queryKey: queryKeys.qcHome,
    queryFn: pullHomeData,
    initialData: { products: initialProducts, attention: initialAttention },
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const products = homeQuery.data.products
  const attention = homeQuery.data.attention
  const [keyword, setKeyword] = useState('')
  const [level, setLevel] = useState<QcLevel | ''>('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [standardProduct, setStandardProduct] = useState<QcProductListItem | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  // 待确认删除的品种：先看影响面再删
  const [pendingDelete, setPendingDelete] = useState<QcProductListItem | null>(null)
  // 删除成功提示，6 秒后自动消失
  const [deletedTip, setDeletedTip] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const word = keyword.trim().toLowerCase()
    return products.filter((product) => {
      if (level && product.top_level !== level) return false
      if (!word) return true
      return (
        product.name.toLowerCase().includes(word) ||
        product.abbr.toLowerCase().includes(word) ||
        (product.quality_standard ?? '').toLowerCase().includes(word)
      )
    })
  }, [products, keyword, level])

  /**
   * 首页两栏数据（React Query 的 queryFn）。
   *
   * 两个接口各管各的：任一个失败只保留自己那一栏的旧数据，不影响另一栏。
   */
  async function pullHomeData(): Promise<{
    products: QcProductListItem[]
    attention: QcAttentionBatch[]
  }> {
    const [productResult, attentionResult] = await Promise.allSettled([
      fetchQcProductsClient(),
      fetchQcAttentionBatchesClient(20),
    ])
    return {
      products: productResult.status === 'fulfilled' ? productResult.value : initialProducts,
      attention: attentionResult.status === 'fulfilled' ? attentionResult.value : initialAttention,
    }
  }

  /**
   * 导入完成、标准重判后调用：先自己拉一遍，再让服务端重新渲染一次。
   * router.refresh() 是兜底——即使客户端请求失败，服务端的新数据也能通过 props 同步进来。
   */
  async function refresh() {
    setRefreshing(true)
    try {
      await homeQuery.refetch()
      router.refresh()
    } finally {
      setRefreshing(false)
    }
  }


  // 删除成功提示 6 秒后自动消失
  useEffect(() => {
    if (!deletedTip) return
    const timer = setTimeout(() => setDeletedTip(null), 6000)
    return () => clearTimeout(timer)
  }, [deletedTip])

  // 挂载后的静默校正由 useQuery 的 refetchOnMount 负责（首屏仍用 SSR 数据），
  // 不再在 effect 里取数 + setState。

  async function removeProduct(product: QcProductListItem) {
    setDeletingId(product.id)
    try {
      await deleteQcProductAction(product.id)
      // 让查询重新取数：左侧品种与右侧「需关注批次」一起刷新
      await homeQuery.refetch()
      if (standardProduct?.id === product.id) setStandardProduct(null)
      setDeletedTip(`已删除品种 ${product.name}`)

      // 先关遮罩：行已经消失了，没必要再让用户多等这次刷新
      setDeletingId(null)

    } catch (err: unknown) {
      console.error('删除品种失败', err)
      message.error(formatError(err, '删除失败'))
    } finally {
      setDeletingId(null)
    }
  }

  const totalBatches = products.reduce((sum, product) => sum + product.batch_count, 0)
  const hasFilter = Boolean(keyword || level)

  return (
    <div className="p-6">
      {deletedTip && (
        <div className="mb-3 rounded-lg border border-[var(--sem-success-bd)] bg-[var(--ok-50)] px-3.5 py-2 text-[12.5px] text-[var(--ok-600)]">
          {deletedTip}
        </div>
      )}
      {/* 固定撑满一屏：页头与筛选栏不滚，只有下面两栏各自滚 */}
      <section className="qc-panel qc-enter flex h-full min-h-0 flex-col overflow-hidden">
        <div className="qc-panel-head">
          <div>
            <h1 className="qc-title">品种台账</h1>
            <div className="qc-sub">
              共{' '}
              <b className="qc-num" style={{ color: 'var(--brand)' }}>
                {products.length}
              </b>{' '}
              个在库品种 · <span className="qc-num">{totalBatches}</span> 批检验数据 · 点击品种行查看检验数据报表
            </div>
          </div>
          <button type="button" className="qc-btn qc-btn-primary" onClick={() => setDrawerOpen(true)}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M8 3v10M3 8h10" strokeLinecap="round" />
            </svg>
            新增品种
          </button>
        </div>

        <div className="qc-filter-row">
          <div className="qc-fi" style={{ width: 240 }}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="7" cy="7" r="4.2" />
              <path d="M10.2 10.2 13.5 13.5" strokeLinecap="round" />
            </svg>
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索品种名称 / 缩写 / 质量标准"
              className="w-full"
            />
          </div>

          {/* 本台账只管理成品，不再提供物料分类筛选 */}
          <div className="qc-fi">
            <select value={level} onChange={(event) => setLevel(event.target.value as QcLevel | '')}>
              <option value="">全部风险等级</option>
              {QC_LEVEL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setKeyword('')
                setLevel('')
              }}
              className="qc-btn qc-btn-sm"
            >
              重置
            </button>
          )}

          <span className="qc-num ml-auto text-[12px] font-semibold text-[var(--ink-3)]">
            {refreshing ? '刷新中…' : `显示 ${filtered.length} / ${products.length}`}
          </span>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 min-[1100px]:grid-cols-[minmax(0,1fr)_336px] min-[1100px]:overflow-hidden">
          <div className="qc-list-scroll min-w-0">
            {loadFailed && (
              <p className="mb-3 rounded-lg border border-[#FBF6DE] bg-[#FBF6DE] px-4 py-2 text-[12px] text-[#9A7B0A]">
                数据加载不完整，请刷新页面重试
              </p>
            )}

            {filtered.length === 0 ? (
              <div className="rounded-xl border border-[var(--hairline)] bg-white px-6 py-16 text-center">
                <p className="text-[13px] text-[var(--ink-2)]">
                  {products.length === 0 ? '还没有品种' : '没有匹配的品种'}
                </p>
                <p className="mt-1 text-[12px] text-[var(--ink-3)]">
                  {products.length === 0
                    ? '点右上角「新增品种」，上传标准表与检验结果表即可建档'
                    : '换个关键词或清除筛选条件'}
                </p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {filtered.map((product, index) => (
                  <li key={product.id} className="group relative">
                    <Link
                      href={`/quality/inspection/${product.id}`}
                      className="qc-prow"
                      style={{ animationDelay: `${Math.min(index * 50, 400)}ms` }}
                    >
                      <span className="qc-picon">{product.abbr.slice(0, 4)}</span>

                      <span className="min-w-0 flex-1">
                        <span className="qc-pname block truncate">{product.name}</span>
                        <span className="qc-pcode block truncate">
                          {(product.standard_codes ?? []).length > 0
                            ? product.standard_codes.join(' · ')
                            : product.quality_standard || '未填写质量标准'}
                        </span>
                      </span>

                      <span className="qc-pstat shrink-0 text-right">
                        <span className="v qc-num">
                          {product.batch_count}
                          <small> 批</small>
                        </span>
                        <span className="k block">在库批次</span>
                      </span>

                      <DistributionBar product={product} />

                      <span className="shrink-0">
                        <QcLevelPill level={product.top_level as QcLevel} showNeutral={product.batch_count > 0} />
                      </span>

                      {/* 给右侧操作区留位，避免内容与按钮重叠 */}
                      <span className="w-[172px] shrink-0" aria-hidden />
                    </Link>

                    {/*
                      操作区是 Link 的兄弟节点：<a> 里不能放 <button>，
                      也不能靠绝对定位硬挤，否则会和行内胶囊重叠。
                    */}
                    {/* 卡片悬停会上浮 2px，操作区跟着上移，避免视觉错位 */}
                    <div className="pointer-events-none absolute right-4 top-1/2 z-[1] flex -translate-y-1/2 items-center gap-2 transition-transform duration-150 group-hover:-translate-y-[calc(50%+2px)]">
                      {/* 同规格 ghost chip，规格写在 qc-theme.css 的 .qc-chip 里，
                          两个只差配色，尺寸/圆角/内距/过渡完全共用 */}
                      <button
                        type="button"
                        onClick={() => setStandardProduct(product)}
                        className="qc-chip qc-chip-standard pointer-events-auto"
                        title="查看并修改三级标准"
                      >
                        标准
                      </button>

                      <Link
                        href={`/quality/inspection/${product.id}`}
                        className="qc-chip qc-chip-report pointer-events-auto"
                      >
                        {product.batch_count === 0 ? '去录入首批 →' : '报表'}
                      </Link>

                      <Link href={`/quality/inspection/${product.id}`} aria-label="进入报表">
                        <svg
                          viewBox="0 0 16 16"
                          className="pointer-events-auto h-4 w-4 text-[var(--text-disabled)] transition-all duration-150 group-hover:translate-x-1 group-hover:text-[var(--brand)]"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                        >
                          <path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </Link>

                      {/* 删除是低频危险操作，用图标不占宽度；悬停变红，点击二次确认 */}
                      <button
                        type="button"
                        onClick={() => setPendingDelete(product)}
                        disabled={deletingId === product.id}
                        className="pointer-events-auto ml-0.5 inline-flex h-[26px] w-[26px] items-center justify-center rounded-full text-[#D8DCE5] transition-colors duration-[140ms] hover:bg-[#FDF2F1] hover:text-[var(--red)] disabled:cursor-not-allowed disabled:opacity-50"
                        title="删除品种"
                        aria-label={`删除 ${product.name}`}
                      >
                        <svg
                          viewBox="0 0 20 20"
                          className="h-[15px] w-[15px]"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4.2 6h11.6M8 6V4.4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6" />
                          <path d="M5.6 6l.55 8.9a1.2 1.2 0 0 0 1.2 1.1h5.3a1.2 1.2 0 0 0 1.2-1.1L14.4 6" />
                          <path d="M8.4 8.8v4.4M11.6 8.8v4.4" />
                        </svg>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <AttentionBatchPanel batches={attention} />
        </div>
      </section>

      <CreateProductDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onCreated={refresh}
      />

      <QcStandardDrawer
        open={Boolean(standardProduct)}
        productId={standardProduct?.id ?? ''}
        productName={standardProduct?.name ?? ''}
        onClose={() => setStandardProduct(null)}
        onRejudged={refresh}
      />

      {/* 删除中提示：与导入进度弹窗同一套白卡规格（420 宽、12 圆角、同阴影、同遮罩） */}
      {pendingDelete && (
        <QcProductDeleteDialog
          productId={pendingDelete.id}
          name={pendingDelete.name}
          onClose={() => setPendingDelete(null)}
          onConfirm={async () => {
            const target = pendingDelete
            setPendingDelete(null)
            await removeProduct(target)
          }}
        />
      )}

      {deletingId && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[var(--text-primary)]/30" aria-hidden />
          <section
            role="status"
            aria-live="polite"
            className="relative w-full max-w-[420px] rounded-xl bg-white px-5 py-5 shadow-[0_16px_40px_rgba(26,26,26,0.18)]"
          >
            <div className="flex items-center gap-3">
              <span className="qc-spinner" aria-hidden />
              <span className="text-[16px] font-semibold text-[var(--text-primary)]">正在删除品种…</span>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
