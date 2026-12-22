/**
 * 质量检验台账的前端类型。
 *
 * 契约类型一律从生成产物派生（禁止手写 API 类型）；本文件只保留
 * 三个 UI 枚举与展示用常量。
 */

import type { components } from '@/types/generated/schema'

type Schemas = components['schemas']

export type QcLevel = 'oos' | 'internal' | 'trend' | 'normal' | 'skip' | 'pending'

/** 本台账只管理成品；`raw` / `intermediate` 仅用于历史数据反序列化兼容。 */
export type QcCategory = 'raw' | 'intermediate' | 'finished'

export type QcValueType = 'quant' | 'qual' | 'grade'

export type QcProductListItem = Required<Schemas['QcProductListItem']>
export type QcProduct = Required<Schemas['QcProductResponse']>
export type QcItem = Required<Schemas['QcItemResponse']>
export type QcBatchRow = Schemas['QcBatchRow']
export type QcBatchPageData = Required<Schemas['QcBatchPageData']>
export type QcStats = Required<Schemas['QcStatsResponse']>
export type QcAttentionBatch = Required<Schemas['QcAttentionBatch']>
export type QcBatchImportResult = Required<Schemas['QcBatchImportResult']>
export type QcStandardSourceItem = Schemas['QcStandardSourceItem']
export type QcUnmatchedCandidate = Schemas['QcUnmatchedCandidate']
export type QcUnmatchedItem = Required<Schemas['QcUnmatchedItem']>
export type QcStandardConflict = Schemas['QcStandardConflict']
export type QcImportSummary = Required<Schemas['QcImportSummary']>
export type QcImportPreviewItem = Required<Schemas['QcImportPreviewItem']>
export type QcImportExtraColumn = Schemas['QcImportExtraColumn']
export type QcImportPreview = Required<Schemas['QcImportPreviewResponse']>
export type QcImportCommitResult = Required<Schemas['QcImportCommitResponse']>
export type QcRejudgeResult = Schemas['QcRejudgeResponse']

/** 请求体：直接复用后端 schema（含 sigma_basis_period / is_enabled） */
export type QcItemUpdatePayload = Schemas['QcItemUpdate']

/** 品种下的质量标准 */
export type QcStandard = Required<Schemas['QcStandardResponse']>
export type QcStandardCreateInput = Schemas['QcStandardCreate']
export type QcStandardUpdateInput = Schemas['QcStandardUpdate']

/** 删除标准前的影响面 */
export type QcStandardDeleteImpact = Required<Schemas['QcStandardDeleteImpact']>

/** 删除品种前的影响面 */
export type QcProductDeleteImpact = Required<Schemas['QcProductDeleteImpact']>

/** 新增标准前的成套比对结果 */
export type QcStandardBundlePreview = Required<Schemas['QcStandardBundlePreview']>
export type QcStandardBundleMapping = Required<Schemas['QcStandardBundleMapping']>

/** 标准表项目名 → 台账项目名的对应关系（本品种） */
export type QcItemAlias = Required<Schemas['QcItemAliasResponse']>

export type QcBatchCreateInput = Schemas['QcBatchCreate']
export type QcProductCreateInput = Schemas['QcProductCreate']

/** 等级 → 展示文案。 */
export const QC_LEVEL_LABEL: Record<string, string> = {
  oos: '超法定',
  internal: '超内控',
  trend: '超趋势',
  normal: '正常',
  skip: '仅记录',
  pending: '待检',
}

/**
 * 等级 → 判定色（对齐视觉基准稿，值与设计 token 逐值一致）。
 *
 * 判定色只用在这里，绝不与品牌紫混用。
 * `dot` 用于胶囊小方块、表格行左侧竖条、分布条分段；
 * `bg`/`border` 只用于「判定有颜色」的三档，normal 以下在表格里不铺底色。
 */
export const QC_LEVEL_STYLE: Record<
  string,
  { text: string; bg: string; border: string; dot: string }
> = {
  oos: { text: '#D64545', bg: '#FDECEA', border: '#F5CDC8', dot: '#D64545' },
  internal: { text: '#D97A0B', bg: '#FDF3E7', border: '#F3D9B4', dot: '#D97A0B' },
  trend: { text: '#9A7B0A', bg: '#FBF6DE', border: '#EDE0A8', dot: '#C9A227' },
  normal: { text: '#1E8E5A', bg: '#E9F7EF', border: '#BFE6D2', dot: '#1E8E5A' },
  skip: { text: '#9CA3AF', bg: 'transparent', border: 'transparent', dot: '#C4C9D1' },
  pending: { text: '#9CA3AF', bg: 'transparent', border: 'transparent', dot: '#C4C9D1' },
}

export const QC_CATEGORY_LABEL: Record<string, string> = {
  raw: '原料',
  intermediate: '中间体',
  finished: '成品',
}

export const QC_LEVEL_OPTIONS: { value: QcLevel; label: string }[] = [
  { value: 'oos', label: '超法定' },
  { value: 'internal', label: '超内控' },
  { value: 'trend', label: '超趋势' },
  { value: 'normal', label: '正常' },
  { value: 'pending', label: '待检' },
]

/** 空值统一显示为短横线；表格里用它区分「没检」和「漏导」。 */
export const QC_EMPTY = '—'

/** Excel 列号（1=A）→ 列字母，用于区分同名项目。 */
export function qcColumnLetter(index: number): string {
  let n = index
  let text = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    text = String.fromCharCode(65 + rem) + text
    n = Math.floor((n - 1) / 26)
  }
  return text
}

export type QcItemAliasCreateInput = Schemas['QcItemAliasCreate']
