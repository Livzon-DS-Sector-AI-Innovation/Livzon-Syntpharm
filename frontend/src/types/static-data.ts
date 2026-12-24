/**
 * 业务静态数据模块 TypeScript 类型定义
 * 后端已落地实体全部通过一行别名绑定 OpenAPI Generated Types。
 */

import type { components } from '@/types/generated/schema'

// ============ 通用响应结构与状态 ============

export type { ApiResponse } from '@/types/common'

/** 状态：0启用 1停用 */
export type Status0Or1 = 0 | 1

export interface PageParams {
  page?: number
  page_size?: number
  [key: string]: unknown
}

// ============ 已绑定后端 OpenAPI 契约的实体 ============

export type StorageCondition = components['schemas']['StorageConditionResponse']
export type ChromColumn = components['schemas']['ChromColumnResponse']
export type Medium = components['schemas']['MediumResponse']
export type Standard = components['schemas']['StandardResponse']
export type HplcReference = components['schemas']['HplcReferenceResponse']
export type HplcReferenceUsage = components['schemas']['HplcReferenceUsageResponse']

// ============ 历史未迁出前端标签页本地展示结构（无对应后端 OpenAPI 模型） ============

export interface Unit {
  id: number
  unit_code: string
  unit_name: string
  unit_type: '质量' | '体积' | '浓度' | '微生物' | '比率'
  base_value: number | null
  remark: string | null
  status: Status0Or1
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
  is_deleted: boolean
}

export interface TestItem {
  id: number
  item_code: string
  item_name: string
  item_category: '理化' | '仪器分析' | '微生物'
  unit_code: string
  method_desc: string | null
  sort_num: number | null
  status: Status0Or1
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
  is_deleted: boolean
}

export interface Equipment {
  id: number
  eq_code: string
  eq_name: string
  model: string
  serial_no: string
  manufacturer: string
  lab_id: number
  location: string
  eq_category: '色谱类' | '称量类' | '灭菌类' | '微生物类'
  cal_cycle: number
  last_cal_date: string
  next_cal_date: string
  verify_status: '已完成' | '待验证' | '过期'
  eq_status: 0 | 1 | 2 | 3
  manager_id: number
  attach_file: string | null
  remark: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
  is_deleted: boolean
}

export interface Reagent {
  id: number
  reagent_code: string
  reagent_name: string
  cas_no: string
  purity: string
  manufacturer: string
  batch_no: string
  spec: string
  danger_type: string
  storage_cond_code: string
  expire_date: string
  stock_num: number
  unit_code: string
  min_stock: number
  store_location: string
  attach_file: string | null
  status: Status0Or1
  remark: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
  is_deleted: boolean
}

export interface StandardMaterial {
  id: number
  std_code: string
  std_name: string
  cas_no: string | null
  manufacturer: string
  batch_no: string
  cert_no: string
  purity: number
  init_stock: number
  remain_stock: number
  unit_code: string
  storage_cond_code: string
  expire_date: string
  store_location: string
  std_type: '法定' | '工作' | '自制'
  recal_cycle: number | null
  min_stock: number
  attach_file: string | null
  status: 0 | 1 | 2
  remark: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
  is_deleted: boolean
}

export interface MaterialStandard {
  id: number
  material_code: string
  material_name: string
  material_type: '原料' | '辅料' | '包材' | '中间体'
  spec: string
  supplier_id: number | null
  standard_source: '中国药典' | 'USP' | '内控'
  standard_no: string
  version: string
  storage_cond_code: string
  status: 0 | 1 | 2 | 3
  draft_user: number
  audit_user: number | null
  audit_time: string | null
  effective_date: string | null
  attach_file: string | null
  remark: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
  is_deleted: boolean
}

export interface StaticDataProductStandard {
  id: number
  product_code: string
  product_name: string
  spec: string
  dosage_form: string
  standard_source: '中国药典' | 'USP' | '内控'
  standard_no: string
  version: string
  storage_cond_code: string
  status: 0 | 1 | 2 | 3
  draft_user: number
  audit_user: number | null
  audit_time: string | null
  effective_date: string | null
  attach_file: string | null
  remark: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string | null
  is_deleted: boolean
}

export interface WarningsResponse {
  equipment_cal: Array<Record<string, unknown>>
  medium_expire: Array<Record<string, unknown>>
  reagent_expire: Array<Record<string, unknown>>
  std_mat_expire: Array<Record<string, unknown>>
  std_mat_low_stock: Array<Record<string, unknown>>
  chrom_column_usage: Array<Record<string, unknown>>
  total: number
}

export interface UploadResponse {
  file_id: string
  original_name: string
  stored_name: string
  url: string
  size: number
  content_type: string
}

// ============ 字典选项常量 ============

export const CHROM_COLUMN_CATEGORY_OPTIONS = [
  { value: 0, label: '液相色谱柱' },
  { value: 1, label: '气相色谱柱' },
]

export const MEDIUM_TYPE_OPTIONS = [
  { label: '干粉培养基', value: '干粉培养基' },
  { label: '颗粒培养基', value: '颗粒培养基' },
  { label: '液体培养基', value: '液体培养基' },
  { label: '显色培养基', value: '显色培养基' },
  { label: '环境监测培养基', value: '环境监测培养基' },
]

export const MEDIUM_VERIFY_STATUS_OPTIONS = [
  { label: '待验证', value: '待验证' },
  { label: '已验证', value: '已验证' },
  { label: '验证失败', value: '验证失败' },
]

export const STANDARD_STATUS_OPTIONS = [
  { value: 0, label: '在用', color: '#10b981' },
  { value: 1, label: '用完', color: '#6b7280' },
  { value: 2, label: '过期', color: '#ef4444' },
  { value: 3, label: '停用', color: '#f59e0b' },
]

export const STANDARD_TYPE_OPTIONS = [
  { label: '国家标准品', value: 'national' },
  { label: '工作标准品', value: 'working' },
  { label: '国际标准品', value: 'international' },
]

export const EQ_STATUS_OPTIONS = [
  { label: '在用', value: 0 },
  { label: '维修', value: 1 },
  { label: '封存', value: 2 },
  { label: '报废', value: 3 },
]

export const CHROM_COLUMN_STATUS_OPTIONS = [
  { label: '在用', value: 0 },
  { label: '待清洗', value: 1 },
  { label: '封存', value: 2 },
  { label: '报废', value: 3 },
]

export const YES_NO_OPTIONS = [
  { label: '否', value: 0 },
  { label: '是', value: 1 },
]

export const MATERIAL_TYPE_OPTIONS = [
  { label: '原料', value: '原料' },
  { label: '辅料', value: '辅料' },
  { label: '包材', value: '包材' },
  { label: '中间体', value: '中间体' },
]

export const STANDARD_SOURCE_OPTIONS = [
  { label: '中国药典', value: '中国药典' },
  { label: 'USP', value: 'USP' },
  { label: '内控', value: '内控' },
]

export const LIMIT_TYPE_OPTIONS = [
  { label: '上限', value: '上限' },
  { label: '下限', value: '下限' },
  { label: '区间', value: '区间' },
  { label: '不得检出', value: '不得检出' },
]

export const VERIFY_STATUS_OPTIONS = [
  { label: '已完成', value: '已完成' },
  { label: '待验证', value: '待验证' },
  { label: '过期', value: '过期' },
]

export const STD_TYPE_OPTIONS = [
  { label: '法定', value: '法定' },
  { label: '工作', value: '工作' },
  { label: '自制', value: '自制' },
]

export const HPLC_REF_STATUS_OPTIONS = [
  { label: '在用', value: 0 },
  { label: '用完', value: 1 },
  { label: '过期', value: 2 },
  { label: '报废', value: 3 },
]

export const HPLC_REF_SPEC_UNIT_OPTIONS = [
  { label: 'mg', value: 'mg' },
  { label: 'g', value: 'g' },
]
