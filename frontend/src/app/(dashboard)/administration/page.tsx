'use client'

import Link from 'next/link'
import {
  ArrowRightOutlined,
  AuditOutlined,
  CalendarOutlined,
  CarOutlined,
  CustomerServiceOutlined,
  NotificationOutlined,
} from '@ant-design/icons'
import { PageContainer, PageHeader } from '@/components/ui'

const ADMIN_MODULES = [
  { title: '行政审批', href: '/administration/approval', icon: <AuditOutlined /> },
  { title: '会议管理', href: '/administration/meeting', icon: <CalendarOutlined /> },
  { title: '车辆管理', href: '/administration/vehicles', icon: <CarOutlined /> },
  { title: '用车申请', href: '/administration/vehicle-requests', icon: <CarOutlined /> },
  { title: 'IT 工单', href: '/administration/it-tickets', icon: <CustomerServiceOutlined /> },
  { title: '公告通知', href: '/administration/notice', icon: <NotificationOutlined /> },
]

export default function AdminPage() {
  return (
    <PageContainer variant="dashboard">
      <PageHeader title="行政管理" />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {ADMIN_MODULES.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="io-card-interactive group flex items-center gap-3.5 p-4"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-tint)] text-[18px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
              {item.icon}
            </span>
            <span className="min-w-0 flex-1 text-[15px] font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
              {item.title}
            </span>
            <ArrowRightOutlined className="text-[12px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
          </Link>
        ))}
      </div>
    </PageContainer>
  )
}
