'use client'

import Link from 'next/link'
import {
  AppstoreOutlined,
  ArrowRightOutlined,
  AuditOutlined,
  CheckCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import { ModuleIcon } from '@/components/Icons'
import { UserAvatar } from '@/components/common/UserAvatar'
import { EmptyState, PageContainer, StatCard, StatRow } from '@/components/ui'
import { ProcessPanel } from './ProcessPanel'
import { TodoPanel } from './TodoPanel'
import type { WorkbenchOverview } from '@/lib/api/server/workbench'
import type { components } from '@/types/generated/schema'

export interface HomeModuleEntry {
  key: string
  label: string
  icon: string
  path: string
}

interface HomeWorkspaceProps {
  userName: string
  avatarUrl?: string | null
  department?: string | null
  position?: string | null
  today: string
  modules: HomeModuleEntry[]
  overview: WorkbenchOverview | null
}

type TodoSection = components['schemas']['TodoSectionModel']
type ProcessSection = components['schemas']['ProcessSectionModel']

const EMPTY_TODOS: TodoSection = {
  total: 0,
  unread_total: 0,
  has_more: false,
  person_total: 0,
  role_total: 0,
  groups: [],
}
const EMPTY_PROCESSES: ProcessSection = { total: 0, has_more: false, groups: [] }

/**
 * 智合 · IntelliOne 首页工作台。
 * 极简三段式布局：问候与快捷跳转 → 4 列核心指标 → 模块矩阵 & 待办流程双栏。
 */
export function HomeWorkspace({
  userName,
  avatarUrl,
  department,
  position,
  today,
  modules,
  overview,
}: HomeWorkspaceProps) {
  const meta = [today, department, position].filter(Boolean).join(' · ')
  const todos = overview?.todos ?? EMPTY_TODOS
  const processes = overview?.processes ?? EMPTY_PROCESSES

  const todoBadgeByModule = new Map<string, { count: number; hasMore: boolean }>()
  for (const group of todos.groups ?? []) {
    todoBadgeByModule.set(group.module_key, { count: group.count, hasMore: group.has_more })
  }

  const degraded = (overview?.degraded_sources?.length ?? 0) > 0

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <PageContainer variant="dashboard" className="space-y-5">
      <h1 className="sr-only">工作台</h1>

      {/* 顶部极简问候区（通透无生硬横线，已移除 GMP 状态与冗余提示） */}
      <section className="flex flex-wrap items-center justify-between gap-4 pt-0.5">
        <div className="flex min-w-0 items-center gap-3.5">
          <UserAvatar size={46} name={userName} src={avatarUrl} />
          <div className="min-w-0">
            <h2 className="m-0 text-[20px] font-semibold tracking-tight text-[var(--text-primary)] md:text-[22px]">
              {userName}，你好
            </h2>
            {meta && (
              <p className="mt-0.5 mb-0 truncate text-[13px] text-[var(--text-secondary)]">
                {meta}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => scrollToSection('home-todos')}
            className="io-card-interactive inline-flex h-9 cursor-pointer items-center gap-2 px-3.5 text-[13px] font-medium text-[var(--text-primary)] hover:text-[var(--brand-primary)]"
          >
            <span>待审批</span>
            <span
              className={`tabular-nums-strict rounded-[5px] px-1.5 py-0.5 text-[11.5px] font-semibold ${
                todos.total > 0
                  ? 'bg-[var(--brand-crimson-tint)] text-[var(--brand-crimson)]'
                  : 'bg-[var(--brand-tint)] text-[var(--brand-primary)]'
              }`}
            >
              {todos.total}
              {todos.has_more ? '+' : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('home-processes')}
            className="io-card-interactive inline-flex h-9 cursor-pointer items-center gap-2 px-3.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span>在途流程</span>
            <span className="tabular-nums-strict font-semibold text-[var(--text-primary)]">
              {processes.total}
              {processes.has_more ? '+' : ''}
            </span>
          </button>
        </div>
      </section>

      {/* 4 列核心指标（丽珠红待办强调 × 丽珠蓝流程驱动） */}
      <StatRow columns={4}>
        <StatCard
          label="全部待审批"
          value={todos.total}
          suffix={todos.has_more ? '+' : undefined}
          icon={<AuditOutlined />}
          tone={todos.total > 0 ? 'crimson' : 'default'}
          onClick={() => scrollToSection('home-todos')}
        />
        <StatCard
          label="待我审批"
          value={todos.person_total}
          icon={<CheckCircleOutlined />}
          tone={todos.person_total > 0 ? 'crimson' : 'success'}
          onClick={() => scrollToSection('home-todos')}
        />
        <StatCard
          label="我参与的流程"
          value={processes.total}
          suffix={processes.has_more ? '+' : undefined}
          icon={<SyncOutlined />}
          tone="brand"
          onClick={() => scrollToSection('home-processes')}
        />
        <StatCard
          label="业务模块"
          value={modules.length}
          icon={<AppstoreOutlined />}
          tone="brand"
          onClick={() => scrollToSection('home-modules')}
        />
      </StatRow>

      {degraded && (
        <div className="rounded-[var(--radius-ctrl)] border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3.5 py-2 text-[12.5px] text-[var(--sem-warning)]">
          部分待办数据暂时不可用，已展示可用部分。
        </div>
      )}

      {/* 核心效率区：审核待办 & 我参与的流程 */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <TodoPanel section={todos} unavailable={overview === null} />
        <ProcessPanel section={processes} unavailable={overview === null} />
      </div>

      {/* 业务模块快捷矩阵 */}
      <section id="home-modules" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="m-0 flex items-center gap-2 text-[14.5px] font-semibold text-[var(--text-primary)]">
            <span aria-hidden="true" className="io-page-title-accent" style={{ height: 15 }} />
            <span>业务模块</span>
          </h3>
        </div>

        {modules.length === 0 ? (
          <div className="io-card">
            <EmptyState description="暂无可访问的模块" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {modules.map((mod) => {
              const todoBadge = todoBadgeByModule.get(mod.key)
              return (
                <Link
                  key={mod.key}
                  href={mod.path}
                  className="io-card-interactive group flex items-center gap-3 px-3.5 py-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-tint)] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
                    <ModuleIcon name={mod.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-[var(--text-primary)] transition-colors group-hover:text-[var(--brand-primary)]">
                    {mod.label}
                  </span>
                  {todoBadge && todoBadge.count > 0 ? (
                    <span
                      className="tabular-nums-strict flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[5px] bg-[var(--brand-crimson)] px-1.5 text-[11px] font-semibold text-white"
                      title={`${todoBadge.count} 项待办`}
                    >
                      {todoBadge.count > 99 ? '99+' : `${todoBadge.count}${todoBadge.hasMore ? '+' : ''}`}
                    </span>
                  ) : (
                    <ArrowRightOutlined className="text-[11px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
                  )}
                </Link>
              )
            })}
          </div>
        )}
      </section>
    </PageContainer>
  )
}
