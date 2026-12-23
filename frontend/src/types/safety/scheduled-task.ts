/**
 * 定时任务：响应/请求契约全部来自 @/types/generated/schema。
 */

import type { components } from '@/types/generated/schema'

export type HeaderColor = 'blue' | 'green' | 'red' | 'orange' | 'purple' | 'cyan' | 'yellow' | 'turquoise' | 'carmine' | 'indigo' | 'grey'

export type DataSourceItem = components['schemas']['DataSourceItem']

export type {
  ScheduledTask,
  ScheduledTaskFormData,
  ScheduledTaskLog,
  CardPreviewRequest,
  DataSourceOption,
  FeishuChat,
} from './contracts'

export const HEADER_COLOR_OPTIONS = [
  { value: 'blue', label: '蓝色', color: '#3370ff' },
  { value: 'green', label: '绿色', color: '#34a853' },
  { value: 'red', label: '红色', color: '#e03131' },
  { value: 'orange', label: '橙色', color: '#dd5b00' },
  { value: 'purple', label: '紫色', color: '#5645d4' },
  { value: 'cyan', label: '青色', color: '#0891b2' },
  { value: 'yellow', label: '黄色', color: '#d4b106' },
  { value: 'turquoise', label: '青绿色', color: '#0d9488' },
  { value: 'carmine', label: '胭脂红', color: '#c92a2a' },
  { value: 'indigo', label: '靛蓝色', color: '#4c51bf' },
  { value: 'grey', label: '灰色', color: '#787671' },
]

export const CRON_PRESETS = [
  { value: '0 9 * * *', label: '每天早上9点', desc: '每天上午9点执行' },
  { value: '0 9 * * 1', label: '每周一早9点', desc: '每周一上午9点执行' },
  { value: '0 9 1 * *', label: '每月1号早9点', desc: '每月1号上午9点执行' },
  { value: '0 9 * * 1-5', label: '工作日早9点', desc: '周一至周五上午9点执行' },
  { value: '0 14 * * *', label: '每天下午2点', desc: '每天下午2点执行' },
  { value: '0 */6 * * *', label: '每6小时', desc: '每6小时执行一次' },
]
