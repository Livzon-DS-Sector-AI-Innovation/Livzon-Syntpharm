import type { QueryKey } from '@tanstack/react-query'

/**
 * React Query key 单一来源。
 *
 * 键名保持与各组件原有字面量一致，只做集中收敛，避免改变缓存结构。
 * 新增列表页时必须在此登记 key，并在写操作成功后用 `useListRefresh` 失效对应 key。
 * 存量组件仍保留字面量（与原 key 完全一致），后续改动时逐步收敛到本文件。
 */
export const queryKeys = {
  // 模块配置 · 部门联系人
  departmentContacts: ['quality-department-contacts'] as QueryKey,
  deviationStatistics: ['quality-deviation-statistics'] as QueryKey,
  deviationNotify: ['quality-deviation-notify'] as QueryKey,

  // 模块配置 · 试剂提醒
  reagentReminderConfig: ['reagent-reminder-config'] as QueryKey,
  reagentLowStock: ['reagent-reminder-low-stock'] as QueryKey,

  // 模块配置 · 仪器提醒
  reminderConfigs: ['reminder-configs'] as QueryKey,

  // 模块配置 · HR 系统设置
  hrSystemSettings: ['hr-system-settings'] as QueryKey,

  // 模块配置 · 权限 / 运行时配置
  permissionTree: ['permission-tree'] as QueryKey,
  moduleSettings: (moduleCode: string): QueryKey => ['module-settings', moduleCode],
  moduleRoles: (moduleCode: string): QueryKey => ['module-roles', moduleCode],
  moduleGrants: (moduleCode: string): QueryKey => ['module-grants', moduleCode],

  // 模块配置 · 设备人员
  equipmentRoles: ['equipment-roles'] as QueryKey,
  equipmentPersonnel: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-personnel', ...params] : ['equipment-personnel'],

  // 偏差 · AI 分析记录（按台账 + 筛选条件缓存）
  deviationAiAnalysisRecords: (ledgerId: string, analysisType?: string, version?: number): QueryKey => [
    'deviation-ai-analysis-records',
    ledgerId,
    analysisType ?? null,
    version ?? null,
  ],

  // 安全管理 · 风险分级管控台账（失效前缀与组件内查询首段一致）
  workActivityHazards: ['work-activity-hazards'] as QueryKey,
  equipmentFacilityHazards: ['equipment-facility-hazards'] as QueryKey,

  // 安全管理 · 隐患台账族（失效前缀与组件内查询首段一致）
  hazards: ['hazards'] as QueryKey,
  hazardStats: ['hazard-stats'] as QueryKey,
  hazardIdentificationsPanel: ['hazard-identifications-panel'] as QueryKey,
  hazardIdentificationsLedgerStats: ['hazard-identifications-ledger-stats'] as QueryKey,
  safetyHazard: ['safety-hazard'] as QueryKey,
  knowledgeArticle: ['knowledge-article'] as QueryKey,
} as const