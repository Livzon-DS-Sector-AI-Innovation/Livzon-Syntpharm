import type { components, operations } from '@/types/generated/schema'

/** 单条操作记录（对应后端 audit 模块 AuditLogItem）。 */
export type AuditLogItem = components['schemas']['AuditLogItem']

/** 操作记录分页数据（前端取的是信封内的 data，即 items/total/page/page_size）。 */
export type AuditLogListResponse = components['schemas']['AuditLogListData']

/** 操作记录查询参数（直接取自生成契约）。 */
export type AuditLogQuery = NonNullable<
  operations['list_audit_logs_api_v1_audit_logs_get']['parameters']['query']
>
