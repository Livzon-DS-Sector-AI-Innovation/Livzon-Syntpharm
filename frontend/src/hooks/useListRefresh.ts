'use client'

import { useCallback } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'

/**
 * 客户端列表写后刷新：新增 / 编辑 / 删除成功后失效对应 queryKey。
 *
 * 只失效显式传入的 key（不调用全局 invalidateQueries），避免整页查询重取。
 * `router.refresh()` 只重跑 Server Component，不会重取客户端缓存；两者可并用，
 * 但客户端列表的实时更新必须依赖本 hook。
 */
export function useListRefresh() {
  const queryClient = useQueryClient()

  return useCallback(
    async (keys: QueryKey[]) => {
      if (keys.length === 0) return
      await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })))
    },
    [queryClient],
  )
}