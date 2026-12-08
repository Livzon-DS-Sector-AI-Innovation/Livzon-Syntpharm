'use client'

import Link from 'next/link'
import { Button } from 'antd'
import {
  ArrowRightOutlined,
  AuditOutlined,
  FileExcelOutlined,
  FileProtectOutlined,
  FileSearchOutlined,
  FormOutlined,
  PlusOutlined,
  ShopOutlined,
  SolutionOutlined,
} from '@ant-design/icons'
import type { ReactNode } from 'react'
import { PageContainer, PageHeader, SectionCard } from '@/components/ui'
import {
  purchaseCategories,
  purchaseCategoryLabels,
} from './purchaseRequestConstants'

type WorkspaceAction = {
  title: string
  href: string
  icon: ReactNode
}

const COMMON_ACTIONS: WorkspaceAction[] = [
  {
    title: '采购申请',
    href: '#request-categories',
    icon: <FormOutlined />,
  },
  {
    title: '采购审批',
    href: '/procurement/approval/hardware/department-head',
    icon: <AuditOutlined />,
  },
  {
    title: '采购订单',
    href: '/procurement/order',
    icon: <FileExcelOutlined />,
  },
  {
    title: '发票识别',
    href: '/procurement/invoice-recognition',
    icon: <FileSearchOutlined />,
  },
]

const SECONDARY_ACTIONS: WorkspaceAction[] = [
  {
    title: '供应商管理',
    href: '/procurement/supplier',
    icon: <ShopOutlined />,
  },
  {
    title: '合同汇总',
    href: '/procurement/contract-summary',
    icon: <FileProtectOutlined />,
  },
  {
    title: '合同生成',
    href: '/procurement/contract-generation/fixed-assets',
    icon: <SolutionOutlined />,
  },
]

export function ProcurementWorkspaceClient() {
  return (
    <PageContainer variant="dashboard">
      <PageHeader
        title="采购管理工作台"
        actions={
          <Button type="primary" href="#request-categories" icon={<PlusOutlined />}>
            新建采购申请
          </Button>
        }
      />

      <SectionCard title="常用入口">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {COMMON_ACTIONS.map((action) => (
            <Link
              key={action.title}
              href={action.href}
              className="io-card-interactive group flex items-center gap-3 p-3.5"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-tint)] text-[16px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
                {action.icon}
              </span>
              <span className="min-w-0 flex-1 text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                {action.title}
              </span>
              <ArrowRightOutlined className="text-[12px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
            </Link>
          ))}
        </div>
      </SectionCard>

      <SectionCard id="request-categories" title="按类别发起申购">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {purchaseCategories.map((category) => (
            <Link
              key={category}
              href={`/procurement/request/${category}`}
              className="io-card-interactive group flex items-center justify-between px-3.5 py-3"
            >
              <span className="text-[13.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                {purchaseCategoryLabels[category]}
              </span>
              <ArrowRightOutlined className="text-[11px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
            </Link>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="主数据与合同">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {SECONDARY_ACTIONS.map((action) => (
            <Link
              key={action.title}
              href={action.href}
              className="io-card-interactive group flex items-center gap-3 p-3.5"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bg-subtle)] text-[16px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
                {action.icon}
              </span>
              <span className="min-w-0 flex-1 text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                {action.title}
              </span>
              <ArrowRightOutlined className="text-[12px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
            </Link>
          ))}
        </div>
      </SectionCard>
    </PageContainer>
  )
}
