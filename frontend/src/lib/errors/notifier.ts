/**
 * 全局错误通知桥。
 *
 * React Query 的 cache 级 onError 在 Provider 创建时就要注册，
 * 而 antd 的 message 实例只能通过 `App.useApp()` 在组件内获取。
 * 这里用模块级注册表把两者接起来：Provider 挂载时注册真实实现，
 * 未挂载（SSR、登录页极早期）时静默丢弃，不抛错。
 */

export type GlobalErrorSource = 'query' | 'mutation'

type GlobalErrorListener = (error: unknown, source: GlobalErrorSource) => void

let listener: GlobalErrorListener | null = null

export function setGlobalErrorListener(next: GlobalErrorListener): () => void {
  listener = next
  return () => {
    if (listener === next) listener = null
  }
}

export function notifyGlobalError(error: unknown, source: GlobalErrorSource): void {
  try {
    listener?.(error, source)
  } catch {
    // 通知失败不得影响查询/变更本身的错误传播
  }
}