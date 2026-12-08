'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { CloseOutlined } from '@ant-design/icons'
import { Empty } from 'antd'
import { ModuleIcon, SearchIcon } from '@/components/Icons'
import type { ResolvedModule } from '@/lib/menu/resolve'
import { buildSearchIndex, searchEntries, type SearchEntry } from '@/lib/menu/search'
import { MenuLockLabel } from './MenuLockLabel'

interface TopNavSearchProps {
  /** AppShell 统一解析后的权限菜单树：搜得到即进得去 */
  menus: ResolvedModule[]
  /** 色彩场景：default = 常规表面；on-dark = 深蓝品牌顶栏反白态 */
  tone?: 'default' | 'on-dark'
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
      <mark key={`${start}-${end}`} className="bg-transparent text-[var(--color-primary)]">
        {label.slice(start, end)}
      </mark>,
    )
    cursor = end
  })
  if (cursor < label.length) nodes.push(label.slice(cursor))
  return nodes
}

/**
 * 顶栏内联搜索：点图标展开输入框，输入即出下拉结果。
 *
 * 桌面端内联在顶栏右侧；移动端顶栏空间不足，展开为覆盖顶栏的输入行。
 * 纯前端匹配，不发请求。
 */
export function TopNavSearch({ menus, tone = 'default' }: TopNavSearchProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const containerRef = useRef<HTMLDivElement>(null)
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
  }, [open, openSearch, closeSearch])

  // 外部点击关闭：用 mousedown 而非 blur，避免点结果时先触发 blur 导致点不中
  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) closeSearch()
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [open, closeSearch])

  // 高亮项滚动进可视区（结果超出 320px 时）
  useEffect(() => {
    if (active < 0) return
    itemRefs.current[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const navigate = useCallback(
    (entry: SearchEntry) => {
      closeSearch()
      router.push(entry.path)
    },
    [closeSearch, router],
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
    <div
      ref={containerRef}
      className={open ? 'fixed inset-x-3 top-2 z-50 md:static md:inset-auto' : 'relative'}
    >
      {!open ? (
        <button
          type="button"
          onClick={openSearch}
          aria-label="搜索页面 (Ctrl+K)"
          title="搜索页面 / 功能 (Ctrl+K)"
          className={`flex h-8 items-center justify-center gap-2 rounded-[var(--radius-ctrl)] border px-2 transition-colors xl:px-2.5 cursor-pointer ${
            tone === 'on-dark'
              ? 'border-transparent text-white/80 hover:border-white/25 hover:bg-white/12 hover:text-white xl:border-white/20 xl:bg-white/10'
              : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] xl:border-[var(--border-default)] xl:bg-[var(--bg-subtle)]'
          }`}
        >
          <SearchIcon className="h-[16px] w-[16px] shrink-0" />
          <span
            className={`hidden xl:inline text-[12.5px] ${
              tone === 'on-dark' ? 'text-white/75' : 'text-[var(--color-text-tertiary)]'
            }`}
          >
            搜索页面...
          </span>
          <kbd
            className={`hidden xl:inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium mono-code ${
              tone === 'on-dark'
                ? 'border-white/25 bg-white/12 text-white/85'
                : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-tertiary)]'
            }`}
          >
            ⌘K
          </kbd>
        </button>
      ) : (
        <div className="relative" onKeyDown={handleKeyDown}>
          <div className="flex h-10 items-center gap-2 rounded-[var(--radius-ctrl)] border border-[var(--accent-primary)] bg-[var(--color-bg-surface)] px-2.5 shadow-[0_0_0_3px_var(--accent-focus-ring)] md:h-9 md:w-[230px] lg:w-[270px]">
            <SearchIcon className="h-[16px] w-[16px] shrink-0 text-[var(--accent-primary)]" />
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
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--color-text-primary)] outline-none placeholder:text-[var(--color-text-tertiary)]"
            />
            <button
              type="button"
              onClick={closeSearch}
              aria-label="关闭搜索"
              className="shrink-0 text-[12px] text-[var(--color-text-secondary)] transition-colors hover:text-[var(--color-text-primary)] cursor-pointer"
            >
              <CloseOutlined />
            </button>
          </div>

          <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-[12px] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-float)] md:left-auto md:right-0 md:w-[420px]">
            {trimmedQuery === '' ? (
              <p className="px-3 py-4 text-[12px] leading-5 text-[var(--color-stone)]">
                输入模块名或页面名，如「偏差」「菜单管理」「deviation」
                <br />
                ↑↓ 选择，回车打开，Esc 关闭
              </p>
            ) : results.length === 0 ? (
              <div className="px-3 py-3">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到匹配页面" />
              </div>
            ) : (
              <div
                id="topnav-search-results"
                role="listbox"
                aria-label="搜索结果"
                className="max-h-[320px] overflow-y-auto p-1"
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
                      'flex w-full items-center gap-2.5 rounded-[var(--radius-ctrl)] px-2.5 py-2 text-left transition-colors',
                      entryIndex === active ? 'bg-[var(--accent-tint)]' : '',
                    ].join(' ')}
                  >
                    <ModuleIcon name={entry.icon} className="h-4 w-4 shrink-0 text-[var(--color-steel)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-[var(--color-ink)]">
                        {entry.noAccess ? (
                          <MenuLockLabel label={entry.label} />
                        ) : (
                          highlightLabel(entry.label, trimmedQuery)
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-[var(--color-steel)]">
                        {entry.breadcrumb}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}