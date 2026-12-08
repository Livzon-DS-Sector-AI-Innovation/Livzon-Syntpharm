'use client'

import Link from 'next/link'
import { ArrowRightOutlined, VideoCameraOutlined } from '@ant-design/icons'
import { PageContainer, PageHeader, StatusBadge } from '@/components/ui'

interface Capability {
  key: string
  title: string
  href: string
  tags: string[]
}

const CAPABILITIES: Capability[] = [
  {
    key: 'ppt-video',
    title: 'PPT 配音视频',
    href: '/agent/ppt-videos',
    tags: ['逐页讲稿', '中英音色', '单页试听', '版本留痕'],
  },
]

export default function AgentPage() {
  return (
    <PageContainer variant="dashboard">
      <PageHeader title="智能体" />

      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {CAPABILITIES.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className="io-card-interactive group flex flex-col justify-between p-4"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-tint)] text-[18px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
                <VideoCameraOutlined />
              </span>
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                {item.title}
              </span>
              <ArrowRightOutlined className="text-[12px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
            </div>

            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {item.tags.map((tag) => (
                <StatusBadge key={tag} tone="brand" hideDot>
                  {tag}
                </StatusBadge>
              ))}
            </div>
          </Link>
        ))}
      </div>
    </PageContainer>
  )
}
