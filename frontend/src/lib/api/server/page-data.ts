import { normalizeError, type DisplayableError } from '@/lib/errors'

/**
 * 页面取数结果：成功带数据，失败带「可直接上屏」的错误。
 *
 * 为什么不在页面里直接 try/catch 再拼文案：
 * 各页面之前各自 `error.message` 上屏，英文/状态码随之泄露；权限类错误也退化成
 * 通用 500。集中到这里后，页面只决定「成功渲染什么」，失败形态交给 `PageBoundary`。
 */
export type PageData<T> = { ok: true; data: T } | { ok: false; error: DisplayableError }

/**
 * 执行页面取数，把任何异常归一为中文错误。
 *
 * 注意：只用于**渲染前的数据准备**。若是 Server Action 里的写操作，
 * 请用 `lib/actions/result.ts`，不要把异常吞掉（否则前端收不到失败信号）。
 */
export async function loadPageData<T>(loader: () => Promise<T>): Promise<PageData<T>> {
  try {
    return { ok: true, data: await loader() }
  } catch (error) {
    return { ok: false, error: normalizeError(error) }
  }
}