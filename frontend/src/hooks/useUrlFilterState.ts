'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

/**
 * 列表筛选条件的 URL 同步（S4 · B0）。
 *
 * 规范依据：`frontend/DESIGN.md` §8.1「筛选条件需可回链 URL」。
 * 设计约束：
 * - 只做「状态 ↔ URL」的搬运，不依赖任何业务字段，也不引入 dayjs 等额外依赖；
 * - URL 是**写入**目标，本地 state 是**即时**来源：输入框不会因为路由提交延迟而丢字；
 * - 浏览器前进/后退通过 `popstate` 回读，避免筛选条与地址栏不一致；
 * - 只管理 `defaults` 里声明的键，页面其它 query（如 `tab`）原样保留；
 * - 值等于默认值时从 URL 移除，保证默认态地址干净、可被缓存。
 *
 * 使用前提：页面必须是动态渲染（`export const dynamic = 'force-dynamic'`），
 * production 模块各页已满足；静态页在构建期无法读取 `useSearchParams`。
 *
 * 用法：
 * ```ts
 * const [filters, setFilters, resetFilters] = useUrlFilterState({
 *   defaults: { plan_month: '', status: '' },
 *   transientKeys: ['page'], // page 不落 URL，仅本地保留
 * })
 * setFilters({ status: 'approved' })        // 写状态 + 写 URL
 * resetFilters()                            // 回默认值 + 清 URL 上的受管键
 * ```
 *
 * 日期区间等非原生类型请通过 `codecs` 注入，例如：
 * `codecs: { range: { encode: (v) => (Array.isArray(v) ? v.map(String).join(',') : undefined), decode: (raw) => (raw ? raw.split(',') : undefined) } }`
 */

export type UrlFilterPrimitive = string | number | boolean

export type UrlFilterValue = UrlFilterPrimitive | readonly UrlFilterPrimitive[] | null | undefined

export interface UrlFilterCodec {
  /** 返回 undefined 表示该值不写入 URL */
  encode: (value: unknown) => string | undefined
  /** 收到 null 表示 URL 上不存在该键 */
  decode: (raw: string | null) => unknown
}

export interface UseUrlFilterStateOptions<T extends Record<string, UrlFilterValue>> {
  /** 默认值表：它的键集合就是本 Hook 管理的键集合 */
  defaults: T
  /** 非「字符串直传」类型（日期、区间、枚举对象）的编解码器 */
  codecs?: Partial<Record<keyof T & string, UrlFilterCodec>>
  /** 不写入 URL 的键（如 page / page_size），仍保留在返回的状态里 */
  transientKeys?: readonly (keyof T & string)[]
  /** URL 参数前缀；同一页面有多个表格时用它隔离参数 */
  prefix?: string
}

export type UrlFilterState<T> = readonly [T, (patch: Partial<T>) => void, () => void]

/** 把单个值编码成 URL 片段；空值/空数组视为「不写 URL」。 */
export function encodeFilterValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return value === '' ? undefined : value
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : undefined
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => encodeFilterValue(item))
      .filter((item): item is string => item !== undefined)
    return parts.length > 0 ? parts.join(',') : undefined
  }
  return undefined
}

/** 按默认值的类型还原 URL 片段；无法解析时回退默认值，不抛异常。 */
export function decodeFilterValue(raw: string | null, fallback: UrlFilterValue): UrlFilterValue {
  if (raw === null) return fallback
  if (Array.isArray(fallback)) {
    if (raw === '') return []
    const parts = raw.split(',')
    const isNumberArray = fallback.length > 0 && typeof fallback[0] === 'number'
    if (!isNumberArray) return parts
    return parts
      .map((part) => Number(part))
      .filter((part) => Number.isFinite(part))
  }
  if (typeof fallback === 'number') {
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : fallback
  }
  if (typeof fallback === 'boolean') return raw === 'true' || raw === '1'
  return raw
}

type ReadableSearchParams = { get: (name: string) => string | null }

export function useUrlFilterState<T extends Record<string, UrlFilterValue>>({
  defaults,
  codecs,
  transientKeys,
  prefix = '',
}: UseUrlFilterStateOptions<T>): UrlFilterState<T> {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const managedKeys = Object.keys(defaults) as (keyof T & string)[]
  const paramName = useCallback((key: string) => (prefix ? `${prefix}${key}` : key), [prefix])

  const parse = useCallback(
    (params: ReadableSearchParams): T => {
      const next = {} as T
      managedKeys.forEach((key) => {
        const raw = params.get(paramName(key))
        const codec = codecs?.[key]
        next[key] = (codec ? codec.decode(raw) : decodeFilterValue(raw, defaults[key])) as T[keyof T & string]
      })
      return next
    },
    // managedKeys 由 defaults 的键推导，defaults 变化即重建；codecs/prefix 同理
    [managedKeys, codecs, defaults, paramName],
  )

  const [state, setState] = useState<T>(() => parse(searchParams))

  // 浏览器前进/后退：从地址栏回读，保持筛选条与 URL 一致。
  // 注意：setState 发生在事件回调里（不在 effect 体内），符合 set-state-in-effect 约束。
  useEffect(() => {
    const handlePopState = () => {
      setState(parse(new URLSearchParams(window.location.search)))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [parse])

  const commit = useCallback(
    (next: T) => {
      if (typeof window === 'undefined') return
      const params = new URLSearchParams(window.location.search)
      managedKeys.forEach((key) => {
        const name = paramName(key)
        if (transientKeys?.includes(key)) {
          params.delete(name)
          return
        }
        const codec = codecs?.[key]
        const encode = (value: unknown) => (codec ? codec.encode(value) : encodeFilterValue(value))
        const encoded = encode(next[key])
        const encodedDefault = encode(defaults[key])
        if (encoded === undefined || encoded === encodedDefault) params.delete(name)
        else params.set(name, encoded)
      })
      const query = params.toString()
      const href = query ? `${pathname}?${query}` : pathname
      if (href !== `${pathname}${window.location.search}`) {
        // 用原生 replaceState 而不是 router.replace：筛选是高频输入，路由跳转会触发
        // Server Component 重新取数（每个字符一次 RSC 请求）。Next App Router 会把
        // history.replaceState 同步进 useSearchParams，因此地址栏、分享链接、刷新都照常工作。
        window.history.replaceState(null, '', href)
      }
    },
    [managedKeys, transientKeys, codecs, defaults, pathname, paramName],
  )

  const setFilterState = useCallback(
    (patch: Partial<T>) => {
      const next = { ...state, ...patch } as T
      setState(next)
      commit(next)
    },
    [state, commit],
  )

  const reset = useCallback(() => {
    const next = { ...defaults } as T
    setState(next)
    commit(next)
  }, [defaults, commit])

  return [state, setFilterState, reset] as const
}