/**
 * 偏差台账前端展示常量。
 *
 * 只保留**纯展示**内容：路由、原因分类候选与分级候选。
 * 状态/分级的文案与语义色统一放 `status.ts`（defineStatusMap），标签文本仍以后端
 * 随行返回的 status_label / level_label 为准，避免前后端各维护一份 12 态中文。
 */

/** 台账路由：看盘、表格、表单三处共用同一地址 */
export const DEVIATION_LEDGER_PATH = '/quality/deviation/ledger'

/** 台账详情路由（整页，不再使用抽屉） */
export function deviationDetailPath(id: string): string {
  return `/quality/deviation/${id}`
}

/** 原因分类选项（与后端 REASON_CATEGORIES 对齐） */
export const DEVIATION_REASON_CATEGORIES = ['人员', '设施设备', '产品物料', '文件', '环境', '其它'] as const

/** 偏差来源选项（与后端 DEVIATION_SOURCES 对齐，所属QA审核通过前必选） */
export const DEVIATION_SOURCE_OPTIONS = [
  '偏差',
  'OOS/OOT',
  '风险评估',
  '自检',
  '外部审计结果',
  '拒收',
  '投诉',
  '召回',
  '工艺性能和质量监测趋势分析结果',
  '质量管理评审',
  '其他',
] as const

/** 偏差分级选项（与后端 DEVIATION_LEVELS 对齐） */
export const DEVIATION_LEVEL_OPTIONS = [
  { value: 'minor', label: '微小' },
  { value: 'moderate', label: '中等' },
  { value: 'major', label: '严重' },
] as const

/** 偏差描述图片类别（与后端 _ATTACHMENT_KIND_DESCRIPTION_IMAGE 对齐） */
export const DEVIATION_DESCRIPTION_IMAGE_KIND = 'description_image'
/** 偏差描述图片限制：仅图片、最多 9 张、单张不超过 10MB（与后端一致） */
export const DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT = 9
export const DEVIATION_DESCRIPTION_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export const DEVIATION_DESCRIPTION_IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/bmp'
export const DEVIATION_DESCRIPTION_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']