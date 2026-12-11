import type { ReactNode } from 'react'
import { PageHeader } from '@/components/ui'

interface SettingsPageHeaderProps {
  /** 页面主标题 */
  title: ReactNode
  /** 副标题说明，不传则不渲染 */
  description?: ReactNode
  /** 右侧操作区（按钮等），窄屏自动换行 */
  extra?: ReactNode
}

/**
 * 系统管理各页面统一的页头。
 *
 * 渲染委托 `components/ui/PageHeader`（真 h1 + 统一排版与操作区），
 * 本组件只保留 settings 域的固定下间距，不再自建标题 / 副标题样式。
 */
export function SettingsPageHeader({ title, description, extra }: SettingsPageHeaderProps) {
  return <PageHeader title={title} subtitle={description} actions={extra} className="mb-5" />
}
