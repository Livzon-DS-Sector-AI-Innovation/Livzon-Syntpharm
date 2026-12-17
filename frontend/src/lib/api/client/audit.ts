/**
 * 审计 / 操作记录导出（浏览器 GET，返回文件流）。
 *
 * 导出接口返回 CSV 附件而不是 JSON 信封，因此不经过 actions 层；
 * 按「浏览器 GET 放 lib/api/client」的约定集中在这里，组件不再各自拼 URL。
 */

function toQuery(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value) search.set(key, value)
  })
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

async function fetchCsv(path: string): Promise<Blob> {
  const res = await fetch(path, { cache: 'no-store' })
  if (!res.ok) throw new Error('EXPORT_FAILED')
  return res.blob()
}

/** 操作记录（审计日志）导出。 */
export function fetchAuditLogsExport(params: Record<string, string | undefined>): Promise<Blob> {
  return fetchCsv(`/api/v1/audit/logs/export${toQuery(params)}`)
}

/** 页面访问记录导出。 */
export function fetchAccessEventsExport(params: Record<string, string | undefined>): Promise<Blob> {
  return fetchCsv(`/api/v1/audit/access-events/export${toQuery(params)}`)
}
