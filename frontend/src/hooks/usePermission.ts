'use client'

import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getCurrentUser } from '@/actions/auth'
import { fetchMyPermissions } from '@/actions/permission'
import type { User } from '@/types/user'
import type { PermissionCode } from '@/lib/permissions/codes'

/**
 * 当前用户的权限（客户端）。
 *
 * 用 React Query 做**全局共享缓存**：一页里有 N 个按钮也只请求一次
 * `my-permissions`（此前每个组件各跑一次 useEffect，会产生 N 次请求）。
 *
 * 用法：
 *   const { can, loading } = usePermission()
 *   {!loading && can(PERM.configManage) && <Button>新建</Button>}
 *
 * 注意：`loading` 为 true 时**不要渲染受权限控制的按钮**，
 * 否则会出现「先显示、拿到权限后再消失」的闪烁。
 */
export function usePermission() {
  // 权限缓存 30 秒：原来 staleTime 0 + refetchOnMount 'always' 会让每次页面挂载
  // 都串行重取 current-user → my-permissions（两个 server action 两次往返），
  // 侧栏每点一次都要多等这一轮。30 秒内复用内存缓存；窗口期按当前 cookie 计算，
  // 换账号时 AppShell 会 queryClient.clear()（见 AppShell 的 userId 比对），
  // 管理员改授权最多 30 秒后生效，需要立刻生效刷新页面即可。
  const { data: user = null, isLoading: userLoading } = useQuery<User | null>({
    queryKey: ['current-user'],
    queryFn: () => getCurrentUser(),
    staleTime: 30_000,
  })

  const { data, isLoading: permissionLoading } = useQuery({
    // key 带上用户维度：换账号后不会命中上一个账号的权限缓存
    queryKey: ['my-permissions', user?.id ?? 'anonymous'],
    queryFn: fetchMyPermissions,
    enabled: !!user,
    staleTime: 30_000,
  })

  const permissions = useMemo(() => new Set<string>(data?.permissions ?? []), [data?.permissions])
  const isSuperuser = data?.is_superuser ?? false
  const loading = userLoading || (!!user && permissionLoading)

  const can = useCallback(
    (code: PermissionCode) => isSuperuser || permissions.has(code),
    [isSuperuser, permissions],
  )

  return {
    user,
    permissions,
    isSuperuser,
    loading,
    can,
  }
}
