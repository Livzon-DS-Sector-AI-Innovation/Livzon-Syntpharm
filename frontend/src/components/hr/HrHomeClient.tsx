'use client'

import Link from 'next/link'
import {
  ArrowRightOutlined,
  TeamOutlined,
  BookOutlined,
  BankOutlined,
  LoginOutlined,
  UserDeleteOutlined,
  FileSearchOutlined,
} from '@ant-design/icons'
import { PageContainer, PageHeader } from '@/components/ui'

const MODULES = [
  { key: 'profile', title: '员工档案', icon: <TeamOutlined />, path: '/hr/profile' },
  { key: 'departments', title: '部门管理', icon: <BankOutlined />, path: '/hr/departments' },
  { key: 'recruitment', title: '招聘管理', icon: <FileSearchOutlined />, path: '/hr/recruitment' },
  { key: 'onboarding', title: '入职台账', icon: <LoginOutlined />, path: '/hr/onboarding' },
  { key: 'offboarding', title: '离职管理', icon: <UserDeleteOutlined />, path: '/hr/offboarding' },
  { key: 'training', title: '培训管理', icon: <BookOutlined />, path: '/hr/training' },
]

export default function HrHomeClient() {
  return (
    <PageContainer variant="dashboard">
      <PageHeader title="人事管理" />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {MODULES.map((mod) => (
          <Link
            key={mod.key}
            href={mod.path}
            className="io-card-interactive group flex items-center gap-3.5 p-4"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-tint)] text-[18px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
              {mod.icon}
            </span>
            <span className="min-w-0 flex-1 text-[15px] font-medium text-[var(--text-primary)] transition-colors group-hover:text-[var(--brand-primary)]">
              {mod.title}
            </span>
            <ArrowRightOutlined className="text-[12px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
          </Link>
        ))}
      </div>
    </PageContainer>
  )
}
