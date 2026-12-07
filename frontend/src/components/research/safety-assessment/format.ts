/** 安全评估页面共用的时间格式化：只到分钟，避免表格里出现毫秒与时区噪音。 */

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '暂无'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}