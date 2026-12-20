'use client'

import { useSyncExternalStore } from 'react'
import { create } from 'zustand'

interface SidebarState {
  collapsed: boolean
  toggle: () => void
}

export const useSidebarStore = create<SidebarState>((set) => ({
  collapsed: false,
  toggle: () => set((s) => ({ collapsed: !s.collapsed })),
}))

/** 侧边栏是否显示全部页面（含未开放/占位页）的本地存储键；仅限当前浏览器，不区分账号 */
export const SIDEBAR_SHOW_ALL_STORAGE_KEY = 'intellione-sidebar-show-all'

const visibilityListeners = new Set<() => void>()
let memoryShowAll = false

function emitVisibilityChange(): void {
  visibilityListeners.forEach((listener) => listener())
}

function readStoredShowAll(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(SIDEBAR_SHOW_ALL_STORAGE_KEY) === 'true'
  } catch {
    return memoryShowAll
  }
}

function getServerVisibilitySnapshot(): boolean {
  return false
}

function subscribeVisibility(callback: () => void): () => void {
  visibilityListeners.add(callback)
  if (typeof window === 'undefined') {
    return () => {
      visibilityListeners.delete(callback)
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === SIDEBAR_SHOW_ALL_STORAGE_KEY || event.key === null) {
      callback()
    }
  }

  window.addEventListener('storage', handleStorage)
  return () => {
    visibilityListeners.delete(callback)
    window.removeEventListener('storage', handleStorage)
  }
}

/** 更新侧边栏显隐偏好（仅写本地 localStorage；存储受限时退回内存态） */
export function setSidebarShowAll(next: boolean): void {
  memoryShowAll = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SIDEBAR_SHOW_ALL_STORAGE_KEY, next ? 'true' : 'false')
    } catch {
      // 隐私模式或存储受限时仍允许当前会话实时切换
    }
  }
  emitVisibilityChange()
}

/** 在「隐藏未开放页面」与「显示全部页面」间切换 */
export function toggleSidebarShowAll(): void {
  setSidebarShowAll(!readStoredShowAll())
}

/**
 * 读取与切换侧边栏页面显隐偏好。
 * 基于 useSyncExternalStore 订阅 localStorage：SSR 默认隐藏、零水合错位、跨标签页同步。
 */
export function useSidebarVisibility(): {
  showAll: boolean
  setShowAll: (next: boolean) => void
  toggleShowAll: () => void
} {
  const showAll = useSyncExternalStore(
    subscribeVisibility,
    readStoredShowAll,
    getServerVisibilitySnapshot,
  )
  return {
    showAll,
    setShowAll: setSidebarShowAll,
    toggleShowAll: toggleSidebarShowAll,
  }
}
