'use client'

import { DataUnavailable, type DataUnavailableProps } from '@/components/common/DataUnavailable'

/**
 * 质量模块内对公共 DataUnavailable 的薄封装。
 *
 * 公共组件 `components/common/DataUnavailable.tsx` 是受保护的架构文件（见 AGENTS.md §6），
 * 本模块不修改它；但 CPV 的几个服务端页面（品种不存在 / 接口异常）直接渲染降级占位时
 * 无法向客户端组件传函数，这里统一兜底为整页刷新。
 */
export type QcDataUnavailableProps = Omit<DataUnavailableProps, 'onRetry'> & {
  /** 缺省时退化为整页刷新 */
  onRetry?: () => void
}

export function QcDataUnavailable({ onRetry, ...rest }: QcDataUnavailableProps) {
  return <DataUnavailable {...rest} onRetry={onRetry ?? (() => window.location.reload())} />
}
