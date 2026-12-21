'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { PAGE_COPY, TRACE_LABEL } from '@/lib/errors'

/**
 * 登录后内容区的兜底错误页。
 *
 * 与根 `app/error.tsx` 的分工：这里渲染在 dashboard layout 之内，左侧导航仍然可用，
 * 用户不会「整页崩掉」；文案与按钮同源（`lib/errors/copy.ts`），外观与其它边界页一致。
 *
 * 为什么不用 antd：错误边界属于 Next 的边界渲染通道，该通道下客户端组件不输出 SSR 内容，
 * 用纯 Tailwind + 原生元素才能保证「一定看得到内容」。
 */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[dashboard/error]', error)
  }, [error])

  const isDev = process.env.NODE_ENV !== 'production'
  const copy = PAGE_COPY.error

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <div className="text-[52px] font-semibold leading-none text-[var(--color-steel)]">500</div>
      <h2 className="mt-4 text-[20px] font-semibold text-[var(--color-charcoal)]">{copy.title}</h2>
      <p className="mt-2 max-w-[560px] text-[13px] text-[var(--color-steel)]">{copy.description}</p>
      {error.digest && (
        <code className="mt-2 text-[12px] text-[var(--color-steel)]">
          {TRACE_LABEL}：{error.digest}
        </code>
      )}
      <div className="mt-6 flex gap-3">
        <button
          onClick={reset}
          className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-[13px] text-white hover:opacity-90"
        >
          重试
        </button>
        <Link
          href="/"
          className="rounded-md border border-[var(--color-mist)] px-4 py-2 text-[13px] text-[var(--color-charcoal)] hover:bg-[var(--color-surface)]"
        >
          返回首页
        </Link>
      </div>
      {isDev && error.message && (
        <pre className="mt-4 max-w-[720px] overflow-auto rounded bg-[var(--color-surface)] p-2 text-left text-[12px] text-[var(--color-steel)]">
          {error.message}
        </pre>
      )}
    </div>
  )
}