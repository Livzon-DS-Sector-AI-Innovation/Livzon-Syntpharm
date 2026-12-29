import type { components, operations } from '@/types/generated/schema'

/** 单条访问记录（对应后端 AccessEventItem）。 */
export type AccessRecordItem = components['schemas']['AccessEventItem']

/** 访问记录分页数据（信封内的 data）。 */
export type AccessRecordListResponse = components['schemas']['AccessEventListData']

/** 事件类型：页面访问 / 数据导出 / 拒绝访问 / 外部跳转 */
export type AccessEventType = 'page_view' | 'download' | 'denied' | 'external_link'

/** 时间范围预设（前端换算成 start_time / end_time） */
export type AccessTimeRange = 'all' | 'today' | '7d' | '30d'

/** 访问记录查询参数（直接取自生成契约）。 */
export type AccessRecordQuery = NonNullable<
  operations['list_access_events_api_v1_audit_access_events_get']['parameters']['query']
>
