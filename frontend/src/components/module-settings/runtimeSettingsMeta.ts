import type { ModuleSetting, ModuleSettingBatchUpdate } from '@/types/module-settings'

/**
 * 运行时配置列表的展示口径（纯函数，便于复用与单测）。
 *
 * 后端已下发 label / group_name / is_secret / value_hint；
 * 未回填的存量配置项在这里统一降级：标题用 key、分组归入「其他」，
 * 不在前端维护第二份业务字典。
 */

export const OTHER_GROUP = '其他'

/** 功能域固定排序；未列出的分组按中文名排在后面，`其他` 永远垫底 */
const GROUP_ORDER = [
  'AI 模型选择',
  'AI 模型',
  '飞书配置',
  '飞书集成',
  '功能开关',
  '调度任务',
  '维保配置',
  '外部数据源',
  '同步设置',
  '文件路径',
  '上传限制',
  '通知与提醒',
  '文档生成',
  '报告生成',
  '账号与身份',
  '视频讲稿',
]

export function settingTitle(setting: ModuleSetting): string {
  const label = setting.label?.trim()
  return label ? label : setting.key
}

export function settingGroup(setting: ModuleSetting): string {
  const group = setting.group_name?.trim()
  return group ? group : OTHER_GROUP
}

export function isBoolEnabled(setting: ModuleSetting): boolean {
  return (setting.value ?? '').trim().toLowerCase() === 'true'
}

/** 已人工调整：后端按 updated_by 判定，初次生成/新建也计入 */
export function isManuallyAdjusted(setting: ModuleSetting): boolean {
  return setting.manually_adjusted === true
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 列表内的紧凑时间：`11-18 17:02`；无值时返回空串 */
export function formatShortTime(iso?: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 悬浮提示用的完整时间 */
export function formatFullTime(iso?: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const hms = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hms}`
}

/** 「张三 · 11-18 17:02 修改」；未调整过显示「初始值」 */
export function describeChange(setting: ModuleSetting): string {
  if (!isManuallyAdjusted(setting)) return '初始值'
  const who = setting.updated_by_name?.trim() || '未知账号'
  const when = formatShortTime(setting.updated_at)
  return when ? `${who} · ${when} 修改` : `${who} 修改`
}

export interface SettingQuery {
  keyword: string
  onlyAdjusted: boolean
}

export const DEFAULT_QUERY: SettingQuery = {
  keyword: '',
  onlyAdjusted: false,
}

function matchesKeyword(setting: ModuleSetting, keyword: string): boolean {
  const needle = keyword.trim().toLowerCase()
  if (!needle) return true
  return [setting.key, setting.label, setting.description, setting.group_name]
    .filter((item): item is string => Boolean(item))
    .some((item) => item.toLowerCase().includes(needle))
}

export function filterSettings(settings: ModuleSetting[], query: SettingQuery): ModuleSetting[] {
  return settings.filter((setting) => {
    if (!matchesKeyword(setting, query.keyword)) return false
    if (query.onlyAdjusted && !isManuallyAdjusted(setting)) return false
    return true
  })
}

/** 列表内按中文名稳定排序；导出与分组共用同一口径 */
function sortByName(settings: ModuleSetting[]): ModuleSetting[] {
  return [...settings].sort((a, b) => settingTitle(a).localeCompare(settingTitle(b), 'zh-CN'))
}

export interface SettingGroupView {
  name: string
  items: ModuleSetting[]
}

function groupRank(name: string): [number, string] {
  if (name === OTHER_GROUP) return [GROUP_ORDER.length + 1, name]
  const index = GROUP_ORDER.indexOf(name)
  return index === -1 ? [GROUP_ORDER.length, name] : [index, name]
}

/** 过滤 + 分组（组内按名称排序）；空分组不产出 */
export function buildGroupedSettings(settings: ModuleSetting[], query: SettingQuery): SettingGroupView[] {
  const filtered = sortByName(filterSettings(settings, query))
  const buckets = new Map<string, ModuleSetting[]>()
  for (const setting of filtered) {
    const name = settingGroup(setting)
    const bucket = buckets.get(name)
    if (bucket) bucket.push(setting)
    else buckets.set(name, [setting])
  }
  return [...buckets.entries()]
    .map(([name, items]) => ({ name, items }))
    .sort((a, b) => {
      const [rankA, nameA] = groupRank(a.name)
      const [rankB, nameB] = groupRank(b.name)
      if (rankA !== rankB) return rankA - rankB
      return nameA.localeCompare(nameB, 'zh-CN')
    })
}

/** 本模块可批量启停的项（只有布尔项） */
export function boolSettings(settings: ModuleSetting[]): ModuleSetting[] {
  return settings.filter((setting) => setting.value_type === 'bool')
}

/** 构造批量更新请求体 */
export function buildBatchPayload(
  settings: ModuleSetting[],
  value: 'true' | 'false'
): ModuleSettingBatchUpdate {
  return {
    items: settings.map((setting) => ({
      key: setting.key,
      value,
      clear_secret: false,
    })),
  }
}

export interface ExportItem {
  module: string
  key: string
  label: string | null
  group: string
  value: string
  value_type: string
  is_secret: boolean
  note: string
}

export interface ExportMeta {
  moduleCode: string
  moduleName?: string
  appLabel?: string
}

/**
 * 导出载荷：密钥类不写明文（服务端本来也没下发），只标 is_secret 方便对照。
 * 顶层带模块名与条数，业务方交接文件时不必再翻代码猜是哪一页导出的。
 */
export function buildExportPayload(settings: ModuleSetting[], meta?: ExportMeta): string {
  const items: ExportItem[] = sortByName(settings).map((setting) => ({
    module: setting.module,
    key: setting.key,
    label: setting.label ?? null,
    group: settingGroup(setting),
    value: setting.is_secret ? '' : setting.value,
    value_type: setting.value_type,
    is_secret: setting.is_secret === true,
    note: setting.is_secret ? '密钥类配置已隐藏明文，请到系统配置中查看' : '',
  }))
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      module: meta?.moduleCode ?? null,
      module_name: meta?.moduleName ?? null,
      app: meta?.appLabel ?? null,
      count: items.length,
      settings: items,
    },
    null,
    2
  )
}

/** 导出文件名：带模块中文名与日期，避免多个模块的备份文件混成一堆 `settings.json` */
export function exportFileName(moduleCode: string, moduleName: string | undefined, now = new Date()): string {
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const name = (moduleName ?? moduleCode).replace(/[\\/:*?"<>|\s]+/g, '')
  return `${name}-配置-${stamp}.json`
}

// ── 导入 ────────────────────────────────────────────────────────

export type ImportAction = 'update' | 'same' | 'skip' | 'invalid'

export interface ImportRow {
  key: string
  label: string
  current: string
  incoming: string
  action: ImportAction
  reason: string
}

export interface ImportPlan {
  rows: ImportRow[]
  updateCount: number
  sameCount: number
  skipCount: number
  invalidCount: number
}

const BOOL_TRUE = new Set(['true', '1', 'yes', 'on', '启用', '是', '开'])
const BOOL_FALSE = new Set(['false', '0', 'no', 'off', '禁用', '停用', '否', '关'])

interface RawEntry {
  module?: string
  key: string
  label?: string
  value: string
}

function entryRawValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * 兼容三种导入文件：导出原样（`{settings:[...]}`）、裸数组、以及 `{KEY: "value"}` 简表。
 * 找不到任何可导入条目时抛中文错误，交给界面直接提示。
 */
function parseImportEntries(text: string): RawEntry[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('文件内容不是合法的 JSON，请确认选的是本系统导出的配置文件')
  }

  const rows: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { settings?: unknown }).settings)
      ? ((parsed as { settings: unknown[] }).settings as unknown[])
      : parsed && typeof parsed === 'object'
        ? Object.entries(parsed as Record<string, unknown>).map(([key, value]) => ({ key, value }))
        : []

  const entries: RawEntry[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const item = row as Record<string, unknown>
    const key = typeof item.key === 'string' ? item.key.trim() : ''
    if (!key) continue
    entries.push({
      module: typeof item.module === 'string' ? item.module.trim() : undefined,
      key,
      label: typeof item.label === 'string' ? item.label : undefined,
      value: entryRawValue(item.value),
    })
  }

  if (entries.length === 0) throw new Error('文件里没有可导入的配置项')
  return entries
}

/** 按后端同一套规则做客户端预校验，尽量让非法值在预览阶段就被拦下 */
export function normalizeImportValue(
  valueType: string,
  raw: string,
  label: string
): { value: string } | { error: string } {
  if (valueType === 'bool') {
    const text = raw.trim().toLowerCase()
    if (BOOL_TRUE.has(text)) return { value: 'true' }
    if (BOOL_FALSE.has(text)) return { value: 'false' }
    return { error: `「${label}」只能填启用或停用` }
  }
  if (valueType === 'int') {
    const text = raw.trim()
    if (!/^[+-]?\d+$/.test(text)) return { error: `「${label}」要求整数，当前是「${raw}」` }
    return { value: String(Number(text)) }
  }
  if (valueType === 'float') {
    const text = raw.trim()
    const num = Number(text)
    if (!text || Number.isNaN(num)) return { error: `「${label}」要求数字，当前是「${raw}」` }
    return { value: String(num) }
  }
  if (valueType === 'json') {
    try {
      JSON.parse(raw)
    } catch {
      return { error: `「${label}」格式不正确（高级配置），建议先在界面里改好再导出` }
    }
    return { value: raw }
  }
  return { value: raw }
}

/**
 * 把导入文件换算成逐条处置结果：只有 `action==='update'` 的会被提交。
 *
 * 规则：跨模块项、本模块不存在的键、密钥类、格式非法的值一律不写入，
 * 并在预览里给出中文原因，普通用户据此就能判断哪几条没导进去。
 */
export function planImport(text: string, settings: ModuleSetting[], moduleCode: string): ImportPlan {
  const entries = parseImportEntries(text)
  const byKey = new Map(settings.map((setting) => [setting.key, setting]))
  const rows: ImportRow[] = []
  const seen = new Map<string, number>()

  for (const entry of entries) {
    const setting = byKey.get(entry.key)
    const label = setting?.label?.trim() || entry.label || entry.key
    const row: ImportRow = {
      key: entry.key,
      label,
      current: setting && !setting.is_secret ? setting.value : '',
      incoming: entry.value,
      action: 'skip',
      reason: '',
    }

    if (setting && entry.module && entry.module !== moduleCode) {
      row.action = 'skip'
      row.reason = `属于「${entry.module}」模块，本页不导入`
    } else if (!setting) {
      row.action = 'skip'
      row.reason = '本模块没有这个配置项'
    } else if (setting.is_secret === true) {
      row.action = 'skip'
      row.current = setting.has_value ? '已配置' : '未配置'
      row.incoming = '—'
      row.reason = '密钥类配置不随文件导入，请单独重新设置'
    } else {
      const result = normalizeImportValue(setting.value_type, entry.value, label)
      if ('error' in result) {
        row.action = 'invalid'
        row.reason = result.error
      } else {
        row.incoming = result.value
        row.current = setting.value ?? ''
        row.action = row.current === result.value ? 'same' : 'update'
        row.reason = row.action === 'same' ? '与原值一致' : '将覆盖为导入值'
      }
    }

    rows.push(row)
    // 只有真正会参与比对的条目才计入去重：跨模块/不存在/密钥类的同键项不得挤掉有效项
    if (row.action !== 'skip') {
      const previous = seen.get(entry.key)
      if (previous !== undefined) {
        rows[previous].action = 'skip'
        rows[previous].reason = '文件里重复出现，以最后一条为准'
      }
      seen.set(entry.key, rows.length - 1)
    }
  }

  return {
    rows,
    updateCount: rows.filter((row) => row.action === 'update').length,
    sameCount: rows.filter((row) => row.action === 'same').length,
    skipCount: rows.filter((row) => row.action === 'skip').length,
    invalidCount: rows.filter((row) => row.action === 'invalid').length,
  }
}

/** 导入要提交的批量载荷（分片由调用方按后端上限处理） */
export function buildImportItems(plan: ImportPlan, _moduleCode?: string): ModuleSettingBatchUpdate {
  return {
    items: plan.rows
      .filter((row) => row.action === 'update')
      .map((row) => ({ key: row.key, value: row.incoming, clear_secret: false })),
  }
}

/** 面包屑式摘要，例如「6 项」「3 行」——高级配置在列表里只给这个，不铺原始 JSON */
export function summarizeJsonValue(value: string): string | null {
  if (!value.trim()) return null
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return `${parsed.length} 行`
    if (parsed && typeof parsed === 'object') return `${Object.keys(parsed as object).length} 项`
  } catch {
    return null
  }
  return null
}