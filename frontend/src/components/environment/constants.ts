'use client'

import type { StatusTone } from '@/components/ui'

export const RECORD_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  pending_review: { label: '待核对', tone: 'warning' },
  confirmed: { label: '已入账', tone: 'success' },
  voided: { label: '已作废', tone: 'neutral' },
}

export const WASTE_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  pending: { label: '待确认', tone: 'warning' },
  confirmed: { label: '已确认', tone: 'success' },
  voided: { label: '已作废', tone: 'neutral' },
}

export const WASTE_SYNC_META: Record<string, { label: string; tone: StatusTone }> = {
  synced: { label: '已同步', tone: 'success' },
  pending_push: { label: '待推送', tone: 'info' },
  failed: { label: '同步失败', tone: 'error' },
  bitable_deleted_review: { label: '多维表已删·待核查', tone: 'error' },
}

export const CARBON_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  not_due: { label: '未到期', tone: 'success' },
  reminded_30d: { label: '已提醒(30天)', tone: 'warning' },
  reminded_15d: { label: '已提醒(15天)', tone: 'warning' },
  replaced: { label: '已换炭', tone: 'info' },
  overdue: { label: '已逾期', tone: 'error' },
  voided: { label: '已作废', tone: 'neutral' },
}

export const DOC_PARSE_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  pending: { label: '排队中', tone: 'neutral' },
  processing: { label: '识别中', tone: 'info' },
  parsed: { label: '已识别', tone: 'success' },
  failed: { label: '识别失败', tone: 'error' },
}

export const BATCH_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  queued: { label: '排队中', tone: 'neutral' },
  processing: { label: '识别中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
  partial_failed: { label: '部分失败', tone: 'warning' },
  failed: { label: '全部失败', tone: 'error' },
}

export const DICT_TYPE_OPTIONS = [
  { label: '危废名称对照', value: 'waste_name' },
  { label: '车间简称映射', value: 'workshop' },
  { label: '排放口标准名', value: 'outlet' },
  { label: '检测项目标准名', value: 'test_item' },
] as const

export const DICT_TYPE_LABEL: Record<string, string> = {
  waste_name: '危废名称对照',
  workshop: '车间简称映射',
  outlet: '排放口标准名',
  test_item: '检测项目标准名',
}

export const MISSING_FIELD_LABEL: Record<string, string> = {
  outlet_name: '排放口/点位',
  test_date: '检测日期',
  item_name: '检测项目',
  raw_value: '检测数值',
  pre_repair_emission_kg: '维修前排放量',
  post_repair_emission_kg: '维修后排放量',
}

export const VALUE_TYPE_LABEL: Record<string, string> = {
  measured: '实测浓度',
  converted: '折算浓度',
  rate: '排放速率',
}

export function formatMissingFields(fields?: string[] | null): string {
  if (!fields || fields.length === 0) return ''
  return fields.map((f) => MISSING_FIELD_LABEL[f] ?? f).join('、')
}
