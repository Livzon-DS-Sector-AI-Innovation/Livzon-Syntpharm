'use client'

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { TRACE_LABEL, normalizeError, type DisplayableError } from '@/lib/errors'
import { BoundaryResult } from './BoundaryResult'

interface AppErrorBoundaryProps {
  children: ReactNode
  /**
   * 路由标识（通常是 pathname）。变化时自动清空错误态，
   * 避免一次渲染崩溃后用户点击其它菜单仍停留在错误页。
   */
  resetKey?: string
  /** 自定义兜底渲染；默认渲染统一的「服务出错了」整页边界 */
  fallback?: (error: DisplayableError, reset: () => void) => ReactNode
}

interface AppErrorBoundaryState {
  error: DisplayableError | null
}

/**
 * 客户端子树渲染崩溃的兜底。
 *
 * 此前缺失这一层：组件渲染抛错会一路冒到 Next 路由级 error.tsx，
 * 那里跨边界后拿不到结构化文案，只能显示通用 500。这里在 dashboard 内容区就近拦截，
 * 用同一套中文文案 + 编号展示，并可「重试」局部恢复，不必刷新整页。
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return { error: normalizeError(error) }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[AppErrorBoundary]', error, info.componentStack)
  }

  componentDidUpdate(prevProps: AppErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  private readonly reset = (): void => {
    this.setState({ error: null })
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    if (this.props.fallback) return this.props.fallback(error, this.reset)

    return (
      <div className="p-6">
        <BoundaryResult
          kind="error"
          detail={error.traceId ? `${TRACE_LABEL}：${error.traceId}` : undefined}
          onRetry={this.reset}
        />
      </div>
    )
  }
}