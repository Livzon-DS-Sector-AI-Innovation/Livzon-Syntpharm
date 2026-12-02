'use client'

import { BoundaryResult } from '@/components/common/BoundaryResult'

/** 联系人最多显示的人数，超出改为「等 N 人」 */
const MAX_CONTACT_NAMES = 3

interface ModuleNoAccessProps {
  moduleName: string
  /** 模块代表姓名，由 `ModuleGuard` 在服务端取好传入 */
  delegateNames?: string[]
}

function formatNames(names: string[]): string {
  if (names.length <= MAX_CONTACT_NAMES) return names.join('、')
  return `${names.slice(0, MAX_CONTACT_NAMES).join('、')} 等 ${names.length} 人`
}

/**
 * 模块级无权限页（模块 `layout.tsx` 守卫不通过时渲染）。
 *
 * 为什么单独做成客户端组件：模块 `layout.tsx` 是 RSC（要在服务端 await 权限判定），
 * 而 antd 组件必须在客户端渲染 —— 把 antd 收在这里，两边都能用。
 *
 * 联系人只认**模块代表**：没有代表时不做负责人兜底，统一提示联系系统管理员
 * （负责人是管理岗，权限申请的第一联系人以代表为准；找不到代表就找平台管理员）。
 */
export default function ModuleNoAccess({ moduleName, delegateNames = [] }: ModuleNoAccessProps) {
  const base = `访问${moduleName}需要「访问${moduleName}」权限`
  const subTitle =
    delegateNames.length > 0
      ? `${base}。联系人：${formatNames(delegateNames)}。`
      : `${base}，请联系系统管理员为你的账号分配。`

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <BoundaryResult kind="forbidden" title={`无访问${moduleName}的权限`} subTitle={subTitle} />
    </div>
  )
}