'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

/** @deprecated 全站已取消行高密度切换，统一使用标准行高；保留类型仅为兼容历史引用。 */
export type DataTableDensity = 'middle' | 'small'

interface StoredPreferences {
  /** 历史字段：已不再生效，读取时忽略，写回时不再产生 */
  density?: DataTableDensity
  hidden?: string[]
}

export interface UseTablePreferencesOptions {
  /** 表格唯一标识；不传则偏好只在本次会话内生效（不落盘） */
  tableId?: string
  /** 全部可配置列 key（用于清理历史遗留的已删除列） */
  columnKeys: string[]
  /** 默认隐藏的列 key（由列定义 defaultHidden 推导） */
  defaultHiddenKeys: string[]
}

export interface TablePreferencesResult {
  hiddenKeys: Set<string>
  toggleColumn: (key: string, visible: boolean) => void
  resetColumns: () => void
}

const STORAGE_PREFIX = 'intellione.table-prefs.'

function storageKeyOf(tableId: string): string {
  return `${STORAGE_PREFIX}${tableId}`
}

function readStored(tableId: string | undefined): StoredPreferences | null {
  if (!tableId || typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(storageKeyOf(tableId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredPreferences
    return typeof parsed === 'object' && parsed !== null ? parsed : null
  } catch {
    return null
  }
}

/**
 * 表格偏好持久化：按 `tableId` 把「列显隐」落到 localStorage。
 *
 * 约束：
 * - 未传 `tableId` 时退化为组件内状态，不落盘；
 * - 读取时只保留仍存在的列 key，避免列改名后出现幽灵隐藏项；
 * - 偏好按组件挂载时读取一次：同一个 `DataTable` 实例不会中途更换 `tableId`；
 * - 写入失败（隐私模式/配额满）静默忽略，不影响表格使用。
 * - 行高密度已下线，全站表格统一标准行高（见 DESIGN.md「数据表」）。
 */
export function useTablePreferences({
  tableId,
  columnKeys,
  defaultHiddenKeys,
}: UseTablePreferencesOptions): TablePreferencesResult {
  // 首帧只用默认值：SSR 与客户端水合必须输出同一列集合，否则水合不一致。
  // 本地偏好在挂载后的 effect 里读取（服务端渲染拿不到 localStorage）。
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set(defaultHiddenKeys))
  const columnKeysRef = useRef(columnKeys)

  useEffect(() => {
    columnKeysRef.current = columnKeys
  }, [columnKeys])

  useEffect(() => {
    const stored = readStored(tableId)
    if (!stored?.hidden) return
    const available = new Set(columnKeysRef.current)
    setHiddenKeys(new Set(stored.hidden.filter((key) => available.has(key))))
  }, [tableId])

  // 落盘：列显隐变化时写入（未传 tableId 则跳过）
  useEffect(() => {
    if (!tableId || typeof window === 'undefined') return
    try {
      window.localStorage.setItem(
        storageKeyOf(tableId),
        JSON.stringify({ hidden: Array.from(hiddenKeys) }),
      )
    } catch {
      /* 隐私模式或配额满时忽略 */
    }
  }, [tableId, hiddenKeys])

  const toggleColumn = useCallback((key: string, visible: boolean) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev)
      if (visible) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const defaultHiddenSet = useMemo(() => new Set(defaultHiddenKeys), [defaultHiddenKeys])
  const resetColumns = useCallback(() => setHiddenKeys(new Set(defaultHiddenSet)), [defaultHiddenSet])

  return { hiddenKeys, toggleColumn, resetColumns }
}