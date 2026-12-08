'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import {
  ArrowRightOutlined,
  AuditOutlined,
  ControlOutlined,
  LoginOutlined,
  MenuOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { StatusBadge } from '@/components/ui'

export interface SettingsOverviewEntry {
  key: string
  title: string
  description: string
  path: string
  icon: 'team' | 'security' | 'login' | 'audit' | 'config' | 'menu' | 'ops'
  manageable: boolean
}

export interface SettingsOverviewGroup {
  key: string
  title: string
  items: SettingsOverviewEntry[]
}

const ICONS: Record<SettingsOverviewEntry['icon'], ReactNode> = {
  team: <TeamOutlined />,
  security: <SafetyCertificateOutlined />,
  login: <LoginOutlined />,
  audit: <AuditOutlined />,
  config: <SettingOutlined />,
  menu: <MenuOutlined />,
  ops: <ToolOutlined />,
}

/**
 * 系统管理概览（极简分组矩阵，精简冗余提示语，原生双模式适配）。
 */
export function SettingsOverviewClient({ groups }: { groups: SettingsOverviewGroup[] }) {
  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.key}>
          <div className="mb-3 flex items-center gap-2">
            <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text-primary)]">
              {group.title}
            </h2>
            <span className="tabular-nums-strict rounded-[5px] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-tertiary)]">
              {group.items.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {group.items.map((item) => (
              <Link
                key={item.key}
                href={item.path}
                className="io-card-interactive group flex items-center gap-3.5 p-4"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-tint)] text-[15px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
                  {ICONS[item.icon] ?? <ControlOutlined />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-medium text-[var(--text-primary)] transition-colors group-hover:text-[var(--brand-primary)]">
                      {item.title}
                    </span>
                    <StatusBadge tone={item.manageable ? 'brand' : 'neutral'} hideDot>
                      {item.manageable ? '可管理' : '只读'}
                    </StatusBadge>
                  </div>
                </div>
                <ArrowRightOutlined className="shrink-0 text-[12px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
