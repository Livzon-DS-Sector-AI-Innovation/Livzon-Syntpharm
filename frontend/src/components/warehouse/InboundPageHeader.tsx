import { PageHeader } from '@/components/ui'

interface InboundPageHeaderProps {
  title: string
  description: string
}

/**
 * 入库管理四个子页共用的页头。
 *
 * 渲染委托 `components/ui/PageHeader`：面包屑由它写入全局面包屑上下文，
 * 由 AppShell 统一渲染，页面内不再重复画一条面包屑；标题为真 `<h1>`。
 */
export function InboundPageHeader({ title, description }: InboundPageHeaderProps) {
  return (
    <PageHeader
      title={title}
      subtitle={description}
      breadcrumbs={[
        { label: '仓储管理', href: '/warehouse' },
        { label: '入库管理', href: '/warehouse/inbound/raw-materials' },
        { label: title },
      ]}
    />
  )
}
