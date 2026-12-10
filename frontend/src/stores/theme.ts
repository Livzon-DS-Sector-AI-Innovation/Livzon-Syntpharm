'use client'

import { useSyncExternalStore } from 'react'
import {
  DEFAULT_THEME_MODE,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  isThemeMode,
  type ResolvedTheme,
  type ThemeMode,
} from '@/lib/theme-tokens'

const listeners = new Set<() => void>()

function emitChange() {
  listeners.forEach((listener) => listener())
}

function readStoredMode(): ThemeMode {
  if (typeof window === 'undefined') return DEFAULT_THEME_MODE
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemeMode(raw) ? raw : DEFAULT_THEME_MODE
  } catch {
    return DEFAULT_THEME_MODE
  }
}

function readSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  if (mode === 'dark') return 'dark'
  if (mode === 'light') return 'light'
  return systemDark ? 'dark' : 'light'
}

// 缓存快照对象，确保 useSyncExternalStore 返回稳定引用（避免无限重渲染）
interface ThemeSnapshot {
  mode: ThemeMode
  resolved: ResolvedTheme
}

const SERVER_SNAPSHOT: ThemeSnapshot = {
  mode: DEFAULT_THEME_MODE,
  resolved: 'light',
}

let cachedSnapshot: ThemeSnapshot = SERVER_SNAPSHOT

function getClientSnapshot(): ThemeSnapshot {
  const mode = readStoredMode()
  const resolved = resolveTheme(mode, readSystemDark())
  if (cachedSnapshot.mode === mode && cachedSnapshot.resolved === resolved) {
    return cachedSnapshot
  }
  cachedSnapshot = { mode, resolved }
  return cachedSnapshot
}

function getServerSnapshot(): ThemeSnapshot {
  return SERVER_SNAPSHOT
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback)
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(callback)
    }
  }

  const mql = window.matchMedia('(prefers-color-scheme: dark)')
  const handleSystemChange = () => {
    const next = getClientSnapshot()
    applyThemeToDocument(next.resolved)
    callback()
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      const next = getClientSnapshot()
      applyThemeToDocument(next.resolved)
      callback()
    }
  }

  mql.addEventListener('change', handleSystemChange)
  window.addEventListener('storage', handleStorage)

  return () => {
    listeners.delete(callback)
    mql.removeEventListener('change', handleSystemChange)
    window.removeEventListener('storage', handleStorage)
  }
}

/** 切换主题模式（跟随系统 / 浅色 / 深色） */
export function setThemeMode(mode: ThemeMode): void {
  const safeMode: ThemeMode = isThemeMode(mode) ? mode : DEFAULT_THEME_MODE
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, safeMode)
    } catch {
      // 隐私模式或存储受限时仍允许当前会话实时切换
    }
    applyThemeToDocument(resolveTheme(safeMode, readSystemDark()))
  }
  emitChange()
}

/**
 * 读取全站外观模式与解析后的亮/暗状态。
 * SSR 首帧返回稳定快照，水合后与首屏脚本保持完全一致。
 */
export function useThemeMode(): {
  mode: ThemeMode
  resolved: ResolvedTheme
  isDark: boolean
  setMode: (mode: ThemeMode) => void
  toggle: () => void
} {
  const snapshot = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot)
  const isDark = snapshot.resolved === 'dark'
  return {
    mode: snapshot.mode,
    resolved: snapshot.resolved,
    isDark,
    setMode: setThemeMode,
    toggle: () => setThemeMode(isDark ? 'light' : 'dark'),
  }
}
