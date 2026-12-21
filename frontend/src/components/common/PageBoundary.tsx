import type { ReactNode } from 'react'
import type { PageData } from '@/lib/api/server/page-data'
import type { DisplayableError } from '@/lib/errors'
import { DATA_UNAVAILABLE_DESCRIPTION, DATA_UNAVAILABLE_TITLE, TRACE_LABEL } from '@/lib/errors'
import { BoundaryResult } from './BoundaryResult'
import { RetryRefreshButton } from './RetryRefreshButton'

interface PageBoundaryProps<T> {
  result: PageData<T>
  /**
   * `page`：整页错误（默认，服务/权限类）
   * `block`：页内区块降级（列表/卡片取数失败，不夺走整页导航）
   */
  level?: 'page' | 'block'
  children: (data: T) => ReactNode
}

function BlockFallback({ error }: { error: DisplayableError }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <span className="text-[15px] font-medium text-[var(--color-charcoal)]">{DATA_UNAVAILABLE_TITLE}</span>
      <span className="text-[13px] text-[var(--color-steel)]">{DATA_UNAVAILABLE_DESCRIPTION}</span>
      {error.traceId && (
        <span className="text-[12px] text-[var(--color-steel)]">
          {TRACE_LABEL}：{error.traceId}
        </span>
      )}
      <RetryRefreshButton />
    </div>
  )
}

/**
 * 服务端取数的统一失败态。
 *
 * 解决的问题：RSC 抛出的错误跨到 Next 错误边界后只剩 message + digest，
 * 类原型丢失，无法判断 401/403。因此权限类判定必须在这里（真实 try/catch）完成，
 * 直接渲染「登录已过期 / 权限不足」边界页，而不是通用 500。
 *
 * 用法：
 * ```tsx
 * const result = await loadPageData(fetchSomething)
 * return <PageBoundary result={result}>{(data) => <Client data={data} />}</PageBoundary>
 * ```
 */
export function PageBoundary<T>({ result, level = 'page', children }: PageBoundaryProps<T>) {
  if (result.ok) return <>{children(result.data)}</>

  const { error } = result

  if (error.kind === 'unauthorized') {
    return <BoundaryResult kind="unauthorized" traceId={error.traceId} />
  }
  if (error.kind === 'forbidden') {
    return <BoundaryResult kind="forbidden" traceId={error.traceId} />
  }
  if (error.kind === 'notFound' && level === 'page') {
    return <BoundaryResult kind="notFound" traceId={error.traceId} />
  }
  if (level === 'block') {
    return <BlockFallback error={error} />
  }
  return <BoundaryResult kind="error" traceId={error.traceId} />
}