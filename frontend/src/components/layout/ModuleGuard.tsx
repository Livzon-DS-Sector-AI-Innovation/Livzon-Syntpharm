import ModuleNoAccess from '@/components/layout/ModuleNoAccess'
import { getModuleContacts, hasModuleAccess } from '@/lib/permissions/server'

interface ModuleGuardProps {
  /** 模块编码，与后端注册表 / `MODULE_ACCESS_PERMS` 一致（如 hr） */
  moduleCode: string
  /** 模块中文名（如 人事管理），用于无权限页标题与文案 */
  moduleLabel: string
  children: React.ReactNode
}

/**
 * 模块级页面守卫（供 `app/(dashboard)/<module>/layout.tsx` 使用）。
 *
 * 有权限：直接渲染 children，**不查联系人**，有权限用户的请求数与改造前一致。
 * 无权限：查一次模块联系人，只取**模块代表**交给 `ModuleNoAccess`；
 * 无代表时由该组件提示联系系统管理员（不做负责人兜底）。
 *
 * 接口同时返回的 `owners` 暂不使用（留给后续「查看模块负责人」类入口），
 * 这里只读 `delegates`，不要顺手拿 owners 当兜底。
 *
 * 联系人查询是 fail-soft（接口挂了就回退旧文案）；准入判定仍是 fail-closed，
 * 见 `hasModuleAccess` / `getModuleContacts` 的注释。
 */
export default async function ModuleGuard({ moduleCode, moduleLabel, children }: ModuleGuardProps) {
  if (await hasModuleAccess(moduleCode)) {
    return <>{children}</>
  }

  const contacts = await getModuleContacts(moduleCode)
  return <ModuleNoAccess moduleName={moduleLabel} delegateNames={contacts?.delegates ?? []} />
}