/**
 * 安全评估页面共用的时间格式化。
 *
 * 必须固定按北京时间格式化：服务端渲染跑在 UTC 容器里、浏览器在用户本地时区，
 * 用 `new Date().getHours()` 这类本地方法会让两侧输出不同（差 8 小时），
 * 进而触发 React hydration mismatch。
 */
import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'

dayjs.extend(utc)
dayjs.extend(timezone)

/** 业务时区：厂区统一按北京时间展示 */
export const DISPLAY_TIME_ZONE = 'Asia/Shanghai'

/** 后端返回的字符串是否自带时区信息（带 Z 或 ±08:00 这类偏移） */
const HAS_ZONE = /([zZ]|[+-]\d{2}:?\d{2})$/

function parse(value: string): dayjs.Dayjs {
  // 不带时区的时间按 UTC 解释：后端存的是 UTC，按本地时间解析会再偏一次
  return HAS_ZONE.test(value) ? dayjs(value) : dayjs.utc(value)
}

/** 日期时间，精确到分钟 */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '暂无'
  const time = parse(value)
  if (!time.isValid()) return value
  return time.tz(DISPLAY_TIME_ZONE).format('YYYY-MM-DD HH:mm')
}

/** 仅日期 */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '暂无'
  const time = parse(value)
  if (!time.isValid()) return value
  return time.tz(DISPLAY_TIME_ZONE).format('YYYY-MM-DD')
}