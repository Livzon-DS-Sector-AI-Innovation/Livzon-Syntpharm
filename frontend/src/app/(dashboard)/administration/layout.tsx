import ModuleGuard from '@/components/layout/ModuleGuard'

export const dynamic = 'force-dynamic'

/**
 * 模块级守卫：无「访问行政管理」权限时，URL 直连也进不来。
 * 口径与顶部导航（`MODULE_ACCESS_PERMS`）一致，避免「看得到入口、点进去被拦」。
 * 无权限页的联系人（模块代表 → 负责人回退）由 ModuleGuard 在服务端取好。
 */
export default function AdministrationLayout({ children }: { children: React.ReactNode }) {
  return (
    <ModuleGuard moduleCode="administration" moduleLabel="行政管理">
      {children}
    </ModuleGuard>
  )
}