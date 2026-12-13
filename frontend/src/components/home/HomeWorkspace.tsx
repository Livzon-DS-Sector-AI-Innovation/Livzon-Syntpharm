'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Dropdown } from 'antd'
import {
  AppstoreOutlined,
  ArrowRightOutlined,
  AuditOutlined,
  CheckCircleOutlined,
  DownOutlined,
  PlusOutlined,
  SyncOutlined,
} from '@ant-design/icons'
import { ModuleIcon } from '@/components/Icons'
import { UserAvatar } from '@/components/common/UserAvatar'
import { EmptyState, PageContainer, SectionTitle, StatCard, StatRow } from '@/components/ui'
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
 * 首页各区块之间的浅灰细线分隔：1px、取 antd 次级边框色（浅灰 / 暗色下自动翻转），
 * 与内容左右留白对齐，不使用通栏硬线或阴影。
 */
const REGION_DIVIDER_CLASS = 'border-t border-[var(--border-subtle)] pt-4'

/** 首页高频动作入口：只收口已存在的新建/录入路由，不新增业务能力 */
const QUICK_CREATE_ITEMS = [
  { key: 'deviation', label: '新建偏差', path: '/quality/deviation/new' },
  { key: 'hazard', label: '隐患上报', path: '/safety/hazard-identification/new' },
  { key: 'meeting', label: '会议台账', path: '/administration/meeting/ledger' },
  { key: 'agent', label: 'AI 对话', path: '/agent' },
]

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

  // 整体取数失败也算降级：指标卡不能显示 0 冒充「确实没有待办」
  const overviewFailed = overview === null
  const degraded = overviewFailed || (overview?.degraded_sources?.length ?? 0) > 0
  const router = useRouter()

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const retryOverview = () => router.refresh()

  return (
    <PageContainer variant="dashboard">
      <h1 className="sr-only">工作台</h1>

      {/* 顶部极简问候区（通透无生硬横线，已移除 GMP 状态与冗余提示） */}
      <section className="flex flex-wrap items-center justify-between gap-4 pt-0.5">
        <div className="flex min-w-0 items-center gap-3.5">
          <UserAvatar size={46} name={userName} src={avatarUrl} />
          <div className="min-w-0">
            <h2 className="m-0 text-xl font-semibold tracking-tight text-[var(--text-primary)] md:text-2xl">
              {userName}，你好
            </h2>
            {meta && (
              <p className="mt-0.5 mb-0 truncate text-sm text-[var(--text-secondary)]">
                {meta}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 待审批 / 在途流程的数字已由下方 4 张指标卡承载，此处改为高频动作入口 */}
          <Dropdown
            trigger={['click']}
            menu={{
              items: QUICK_CREATE_ITEMS.map((item) => ({ key: item.key, label: item.label })),
              onClick: ({ key }) => {
                const target = QUICK_CREATE_ITEMS.find((item) => item.key === key)
                if (target) router.push(target.path)
              },
            }}
            placement="bottomRight"
          >
            <button
              type="button"
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] transition-shadow hover:shadow-panel inline-flex h-9 cursor-pointer items-center gap-2 px-3.5 text-sm font-medium text-[var(--text-primary)] hover:text-[var(--brand-primary)]"
            >
              <PlusOutlined className="text-xs" />
              <span>快捷新建</span>
              <DownOutlined className="text-xs text-[var(--text-tertiary)]" />
            </button>
          </Dropdown>
        </div>
      </section>

      {/* 4 列核心指标（丽珠红待办强调 × 丽珠蓝流程驱动） */}
      <StatRow columns={4} className={REGION_DIVIDER_CLASS}>
        <StatCard
          label="全部待审批"
          value={overview ? todos.total : '—'}
          suffix={overview && todos.has_more ? '+' : undefined}
          icon={<AuditOutlined />}
          tone={overview && todos.total > 0 ? 'brand' : 'default'}
          onClick={() => scrollToSection('home-todos')}
        />
        <StatCard
          label="待我审批"
          value={overview ? todos.person_total : '—'}
          icon={<CheckCircleOutlined />}
          tone={overview && todos.person_total > 0 ? 'brand' : 'default'}
          onClick={() => scrollToSection('home-todos')}
        />
        <StatCard
          label="我参与的流程"
          value={overview ? processes.total : '—'}
          suffix={overview && processes.has_more ? '+' : undefined}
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
        <div className="rounded-[var(--radius-ctrl)] border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3.5 py-2 text-xs text-[var(--sem-warning)]">
          部分待办数据暂时不可用，已展示可用部分。
        </div>
      )}

      {/* 核心效率区：审核待办 & 我参与的流程 */}
      <div className={`grid items-start gap-4 lg:grid-cols-2 ${REGION_DIVIDER_CLASS}`}>
        <TodoPanel section={todos} unavailable={overview === null} onRetry={retryOverview} />
        <ProcessPanel section={processes} unavailable={overview === null} onRetry={retryOverview} />
      </div>

      {/* 业务模块快捷矩阵 */}
      <section id="home-modules" className={`space-y-3 ${REGION_DIVIDER_CLASS}`}>
        <SectionTitle title="业务模块" as="h3" />

        {modules.length === 0 ? (
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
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
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] transition-shadow hover:shadow-panel group flex items-center gap-3 px-3.5 py-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-panel)] bg-[var(--brand-tint)] text-[var(--brand-primary)] transition-colors duration-150 group-hover:bg-[var(--brand-primary)] group-hover:text-[var(--brand-on-primary)]">
                    <ModuleIcon name={mod.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text-primary)] transition-colors group-hover:text-[var(--brand-primary)]">
                    {mod.label}
                  </span>
                  {todoBadge && todoBadge.count > 0 ? (
                    <span
                      className="tabular-nums flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-crimson)] px-1.5 text-xs font-semibold text-[var(--brand-on-primary)]"
                      title={`${todoBadge.count} 项待办`}
                    >
                      {todoBadge.count > 99 ? '99+' : `${todoBadge.count}${todoBadge.hasMore ? '+' : ''}`}
                    </span>
                  ) : (
                    <ArrowRightOutlined className="text-xs text-[var(--text-tertiary)] opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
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
