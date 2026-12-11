'use client'

/**
 * 兼容出口：面包屑上下文的实现在 `lib/menu/breadcrumb-context`。
 *
 * 保留本文件是为了让既有 `@/components/layout/BreadcrumbContext` 导入继续可用；
 * 新代码请直接从 `@/lib/menu/breadcrumb-context` 引入，避免一次性改动全部调用方。
 */
export {
  BreadcrumbProvider,
  useBreadcrumbItems,
  useBreadcrumbLabel,
  useBreadcrumbOverrideState,
  useHasBreadcrumbProvider,
} from '@/lib/menu/breadcrumb-context'