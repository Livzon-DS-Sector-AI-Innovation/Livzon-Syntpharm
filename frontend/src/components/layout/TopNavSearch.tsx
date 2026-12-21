'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { CloseOutlined } from '@ant-design/icons'
import { Empty, Modal } from 'antd'
import { ModuleIcon, SearchIcon } from '@/components/Icons'
import type { ResolvedModule } from '@/lib/menu/resolve'
import { buildSearchIndex, searchEntries, type SearchEntry } from '@/lib/menu/search'
import { MenuLockLabel } from './MenuLockLabel'

interface TopNavSearchProps {
  /** AppShell 统一解析后的权限菜单树：搜得到即进得去 */
  menus: ResolvedModule[]
  /** 色彩场景：default = 常规表面；on-dark = 深蓝品牌顶栏反白态 */
  tone?: 'default' | 'on-dark'
  /** 触发按钮形态：bar = 全宽搜索条；header = 顶栏响应式搜索框（小屏图标 / 桌面搜索框）；icon = 图标按钮 */
  layout?: 'bar' | 'header' | 'icon'
  /** 是否绑定全局 Ctrl+K / ⌘K 快捷键（同一视口仅由一个实例开启，避免重复弹窗） */
  enableShortcut?: boolean
  /** 选中结果跳转后的回调（用于移动端抽屉自动关闭） */
  onNavigate?: () => void
}

/**
 * 把命中的关键词标成主题色，其余原样输出。
 * 只做小写匹配，不重新归一化原文，避免 NFKC 改变长度后切错位置。
 */
function highlightLabel(label: string, query: string): ReactNode {
  const tokens = query
    .normalize('NFKC')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (tokens.length === 0) return label

  const lower = label.toLowerCase()
  const ranges: Array<[number, number]> = []
  for (const token of tokens) {
    let from = 0
    while (from < lower.length) {
      const index = lower.indexOf(token, from)
      if (index < 0) break
      ranges.push([index, index + token.length])
      from = index + token.length
    }
  }
  if (ranges.length === 0) return label

  ranges.sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) {
      last[1] = Math.max(last[1], range[1])
    } else {
      merged.push([range[0], range[1]])
    }
  }

  const nodes: ReactNode[] = []
  let cursor = 0
  merged.forEach(([start, end]) => {
    if (start > cursor) nodes.push(label.slice(cursor, start))
    nodes.push(
      <mark key={`${start}-${end}`} className="bg-transparent font-semibold text-[var(--brand-primary)]">
        {label.slice(start, end)}
      </mark>,
    )
    cursor = end
  })
  if (cursor < label.length) nodes.push(label.slice(cursor))
  return nodes
}

/**
 * 全局页面搜索：点击触发或按 Ctrl+K / ⌘K 呼出居中命令面板，输入即出匹配结果。
 * 纯前端匹配，不发请求。
 */
export function TopNavSearch({
  menus,
  tone = 'default',
  layout = 'icon',
  enableShortcut = true,
  onNavigate,
}: TopNavSearchProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const inputRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])

  const index = useMemo(() => buildSearchIndex(menus), [menus])
  const results = useMemo(() => searchEntries(index, query), [index, query])
  const trimmedQuery = query.trim()
  const active = results.length > 0 ? Math.min(activeIndex, results.length - 1) : -1

  const closeSearch = useCallback(() => {
    setOpen(false)
    setQuery('')
    setActiveIndex(0)
  }, [])

  const openSearch = useCallback(() => {
    setOpen(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  // 路由变化（含点击结果跳转、侧栏跳转）后自动收起。
  // 渲染期比对而非 effect 内 setState：避免级联渲染（react-hooks/set-state-in-effect）。
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (prevPathname !== pathname) {
    setPrevPathname(pathname)
    if (open) {
      setOpen(false)
      setQuery('')
      setActiveIndex(0)
    }
  }

  // 全局 ⌘K / Ctrl+K 快捷键唤起搜索（跳过正在输入表单控件的场景）
  useEffect(() => {
    if (!enableShortcut) return
    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        const target = event.target as HTMLElement | null
        const tag = target?.tagName?.toLowerCase()
        if (!open && (tag === 'input' || tag === 'textarea' || target?.isContentEditable)) {
          return
        }
        event.preventDefault()
        if (open) {
          closeSearch()
        } else {
          openSearch()
        }
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [enableShortcut, open, openSearch, closeSearch])

  // 高亮项滚动进可视区（结果超出最大高度时）
  useEffect(() => {
    if (active < 0) return
    itemRefs.current[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const navigate = useCallback(
    (entry: SearchEntry) => {
      closeSearch()
      router.push(entry.path)
      onNavigate?.()
    },
    [closeSearch, onNavigate, router],
  )

  /**
   * 键盘处理挂在展开容器上而非 input 上：焦点移到结果按钮时 Esc 仍生效。
   * 注意不能用 document 级监听兜底：Next 的 React 根容器就是 document，
   * 同节点上的监听器无法被 `stopPropagation` 拦截，会导致「Esc 只清空」变成直接关闭。
   */
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (query) {
        setQuery('')
        setActiveIndex(0)
      } else {
        closeSearch()
      }
      return
    }
    // 以下按键只对输入框生效；结果按钮上的 Enter 交给原生 click
    if (event.target !== inputRef.current) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (results.length > 0) setActiveIndex((current) => (current + 1) % results.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length > 0) setActiveIndex((current) => (current - 1 + results.length) % results.length)
      return
    }
    if (event.key === 'Enter' && active >= 0) {
      event.preventDefault()
      navigate(results[active])
    }
  }

  return (
    <>
      {layout === 'bar' ? (
        <button
          type="button"
          onClick={openSearch}
          aria-label="搜索页面 (Ctrl+K)"
          title="搜索页面 / 功能 (Ctrl+K)"
          className="inline-flex items-center justify-center rounded-md flex h-8 w-full gap-2 rounded-[var(--radius-ctrl)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <SearchIcon className="h-[15px] w-[15px] shrink-0" />
          <span className="flex-1 truncate text-left text-xs text-[var(--text-tertiary)]">
            搜索页面...
          </span>
          <kbd className="inline-flex items-center rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-tertiary)] font-mono">
            ⌘K
          </kbd>
        </button>
      ) : layout === 'header' ? (
        <button
          type="button"
          onClick={openSearch}
          aria-label="搜索页面 (Ctrl+K)"
          title="搜索页面 / 功能 (Ctrl+K)"
          className={`inline-flex items-center justify-center rounded-md flex h-8 items-center justify-center gap-2 rounded-[var(--radius-ctrl)] border px-2 sm:w-[200px] sm:justify-start sm:px-2.5 lg:w-[240px] cursor-pointer ${
            tone === 'on-dark'
              ? 'border-transparent text-[var(--brand-on-primary)]/80 hover:border-white/25 hover:bg-[var(--bg-surface)]/12 hover:text-[var(--brand-on-primary)] sm:border-white/20 sm:bg-[var(--bg-surface)]/10'
              : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:border-[var(--border-default)] sm:bg-[var(--bg-subtle)]'
          }`}
        >
          <SearchIcon className="h-[15px] w-[15px] shrink-0" />
          <span
            className={`hidden flex-1 truncate text-left text-xs sm:inline ${
              tone === 'on-dark' ? 'text-[var(--brand-on-primary)]/75' : 'text-[var(--text-tertiary)]'
            }`}
          >
            搜索页面...
          </span>
          <kbd
            className={`hidden items-center rounded border px-1.5 py-0.5 text-xs font-medium font-mono sm:inline-flex ${
              tone === 'on-dark'
                ? 'border-white/25 bg-[var(--bg-surface)]/12 text-[var(--brand-on-primary)]/85'
                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-tertiary)]'
            }`}
          >
            ⌘K
          </kbd>
        </button>
      ) : (
        <button
          type="button"
          onClick={openSearch}
          aria-label="搜索页面 (Ctrl+K)"
          title="搜索页面 / 功能 (Ctrl+K)"
          className={`inline-flex items-center justify-center rounded-md flex h-8 w-8 items-center justify-center rounded-[var(--radius-ctrl)] cursor-pointer ${
            tone === 'on-dark'
              ? 'text-[var(--brand-on-primary)]/80 hover:bg-[var(--bg-surface)]/12 hover:text-[var(--brand-on-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <SearchIcon className="h-[16px] w-[16px] shrink-0" />
        </button>
      )}

      <Modal
        open={open}
        onCancel={closeSearch}
        footer={null}
        closable={false}
        keyboard={false}
        width={520}
        centered={false}
        style={{ top: 88 }}
        styles={{ body: { padding: 0 } }}
        afterOpenChange={(visible) => {
          if (visible) inputRef.current?.focus()
        }}
        destroyOnHidden
      >
        <div onKeyDown={handleKeyDown}>
          <div className="flex h-12 items-center gap-2.5 border-b border-[var(--border-default)] px-3.5">
            <SearchIcon className="h-[17px] w-[17px] shrink-0 text-[var(--brand-primary)]" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
              placeholder="搜索页面 / 功能"
              role="combobox"
              aria-label="搜索页面"
              aria-expanded
              aria-controls="topnav-search-results"
              aria-autocomplete="list"
              aria-activedescendant={active >= 0 ? `topnav-search-option-${active}` : undefined}
              className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            <button
              type="button"
              onClick={closeSearch}
              aria-label="关闭搜索"
              className="shrink-0 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
            >
              <CloseOutlined />
            </button>
          </div>

          <div>
            {trimmedQuery === '' ? (
              <p className="m-0 px-4 py-4 text-xs leading-6 text-[var(--text-tertiary)]">
                输入模块名或页面名，如「偏差」「菜单管理」「deviation」
                <br />
                ↑↓ 选择，回车打开，Esc 关闭
              </p>
            ) : results.length === 0 ? (
              <div className="px-3 py-4">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到匹配页面" />
              </div>
            ) : (
              <div
                id="topnav-search-results"
                role="listbox"
                aria-label="搜索结果"
                className="max-h-[360px] overflow-y-auto p-1.5"
              >
                {results.map((entry, entryIndex) => (
                  <button
                    key={entry.key}
                    id={`topnav-search-option-${entryIndex}`}
                    ref={(node) => {
                      itemRefs.current[entryIndex] = node
                    }}
                    type="button"
                    role="option"
                    aria-selected={entryIndex === active}
                    onMouseEnter={() => setActiveIndex(entryIndex)}
                    onClick={() => navigate(entry)}
                    className={[
                      'flex w-full items-center gap-2.5 rounded-[var(--radius-ctrl)] px-2.5 py-2 text-left transition-colors cursor-pointer',
                      entryIndex === active ? 'bg-[var(--brand-tint)]' : '',
                    ].join(' ')}
                  >
                    <ModuleIcon name={entry.icon} className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-[var(--text-primary)]">
                        {entry.noAccess ? (
                          <MenuLockLabel label={entry.label} />
                        ) : (
                          highlightLabel(entry.label, trimmedQuery)
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-[var(--text-tertiary)]">
                        {entry.breadcrumb}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </>
  )
}