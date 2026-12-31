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
  deviationDashboard: ['quality-deviation-dashboard'] as QueryKey,
  deviationNotify: ['quality-deviation-notify'] as QueryKey,

  // 模块配置 · 试剂提醒
  reagentReminderConfig: ['reagent-reminder-config'] as QueryKey,
  reagentLowStock: ['reagent-reminder-low-stock'] as QueryKey,

  // 模块配置 · 仪器提醒
  reminderConfigs: ['reminder-configs'] as QueryKey,

  // 质量 · QC 设备台账
  qcEquipmentList: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['qc-equipment-list', ...params] : ['qc-equipment-list'],
  qcEquipmentDetail: (id?: string | null): QueryKey =>
    id ? ['qc-equipment-detail', id] : ['qc-equipment-detail'],
  qcEquipmentDashboard: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['qc-equipment-dashboard', ...params] : ['qc-equipment-dashboard'],
  qcEquipmentAuditLogs: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['qc-equipment-audit-logs', ...params] : ['qc-equipment-audit-logs'],
  qcEquipmentReminderLogs: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['qc-equipment-reminder-logs', ...params] : ['qc-equipment-reminder-logs'],
  qcEquipmentRecipients: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['qc-equipment-recipients', ...params] : ['qc-equipment-recipients'],
  qcEquipmentView: ['qc-equipment-view'] as QueryKey,
  qcEquipmentLocations: ['qc-equipment-locations'] as QueryKey,
  qcEquipmentSettings: ['qc-equipment-settings'] as QueryKey,
  qcEquipmentImportBatch: (batchId?: string | null): QueryKey =>
    batchId ? ['qc-equipment-import-batch', batchId] : ['qc-equipment-import-batch'],
  qcEquipmentImportRows: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['qc-equipment-import-rows', ...params] : ['qc-equipment-import-rows'],
  qcEquipmentExportTask: (exportId?: string | null): QueryKey =>
    exportId ? ['qc-equipment-export-task', exportId] : ['qc-equipment-export-task'],

  // 模块配置 · HR 系统设置
  hrSystemSettings: ['hr-system-settings'] as QueryKey,
  hrDepartureRecords: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['hr-departure-records', ...params] : ['hr-departure-records'],
  hrOffboardingFlows: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['hr-offboarding-flows', ...params] : ['hr-offboarding-flows'],
  hrOffboardingFlowDetail: (flowId: string): QueryKey => ['hr-offboarding-flow-detail', flowId],
  hrOffboardingBoard: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['hr-offboarding-board', ...params] : ['hr-offboarding-board'],
  hrOffboardingReconciliation: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['hr-offboarding-reconciliation', ...params] : ['hr-offboarding-reconciliation'],
  hrOffboardingTodos: ['hr-offboarding-todos'] as QueryKey,
  hrMyOffboardingFlows: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['hr-my-offboarding-flows', ...params] : ['hr-my-offboarding-flows'],
  hrMyOffboardingFlowDetail: (flowId: string): QueryKey => ['hr-my-offboarding-flow-detail', flowId],
  hrOffboardingJob: (jobId: string): QueryKey => ['hr-offboarding-job', jobId],

  // 模块配置 · 权限 / 运行时配置
  permissionTree: ['permission-tree'] as QueryKey,
  permissionRoles: ['permission-roles'] as QueryKey,
  llmConfigs: ['llm-configs'] as QueryKey,
  platformSettings: ['platform-settings'] as QueryKey,
  moduleSettings: (moduleCode: string): QueryKey => ['module-settings', moduleCode],
  moduleLlmCatalog: (moduleCode: string): QueryKey => ['module-llm-catalog', moduleCode],
  moduleRoles: (moduleCode: string): QueryKey => ['module-roles', moduleCode],
  moduleGrants: (moduleCode: string): QueryKey => ['module-grants', moduleCode],

  // 模块配置 · 设备人员
  equipmentRoles: ['equipment-roles'] as QueryKey,
  equipmentSpareParts: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-spare-parts', ...params] : ['equipment-spare-parts'],

  // 装备 · 台账与维保列表
  equipmentClaimTimeoutConfig: ['equipment-claim-timeout-config'] as QueryKey,
  equipmentList: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-list', ...params] : ['equipment-list'],
  equipmentWorkOrders: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-work-orders', ...params] : ['equipment-work-orders'],
  equipmentCalibrationPlans: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-calibration-plans', ...params] : ['equipment-calibration-plans'],
  equipmentCalibrationRecords: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-calibration-records', ...params] : ['equipment-calibration-records'],
  equipmentMaintenancePlans: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-maintenance-plans', ...params] : ['equipment-maintenance-plans'],
  equipmentPersonnel: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-personnel', ...params] : ['equipment-personnel'],
  equipmentInspectionTasks: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['equipment-inspection-tasks', ...params] : ['equipment-inspection-tasks'],

  // 研发 · 统计与研究项
  researchStats: ['research-stats'] as QueryKey,
  researchTracks: (projectId?: string, trackTypeFilter?: string): QueryKey =>
    projectId === undefined
      ? ['research-tracks']
      : trackTypeFilter === undefined
        ? ['research-tracks', projectId]
        : ['research-tracks', projectId, trackTypeFilter],
  researchTrackDetail: (trackId?: string | null): QueryKey =>
    trackId ? ['track-detail', trackId] : ['track-detail'],

  // 质量 · 静态数据（标准品 / 培养基 / 液相对照品 / 色谱柱 / 贮存条件 / 总览）
  staticDataList: (tabKey?: string, ...params: unknown[]): QueryKey =>
    tabKey === undefined ? ['static-data-list'] : ['static-data-list', tabKey, ...params],
  staticDataDict: (moduleType: string): QueryKey => ['static-data-dict', moduleType],
  staticDataRecord: (moduleType: string, id: string | null): QueryKey => [
    'static-data-record',
    moduleType,
    id,
  ],
  standardList: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['standard-list', ...params] : ['standard-list'],
  standardStats: ['standard-stats'] as QueryKey,
  mediumList: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['medium-list', ...params] : ['medium-list'],
  mediumStats: ['medium-stats'] as QueryKey,
  hplcReferenceList: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['hplc-reference-list', ...params] : ['hplc-reference-list'],
  hplcReferenceStats: ['hplc-reference-stats'] as QueryKey,
  hplcReferenceRecalAlert: ['hplc-reference-recal-alert'] as QueryKey,
  hplcReferenceUsageHistory: (recordId?: string, page?: number): QueryKey =>
    recordId === undefined
      ? ['hplc-reference-usage-history']
      : ['hplc-reference-usage-history', recordId, page ?? 1],
  chromColumnList: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['chrom-column-list', ...params] : ['chrom-column-list'],
  chromColumnStats: (categoryFilter?: number | 'all'): QueryKey =>
    categoryFilter === undefined ? ['chrom-column-stats'] : ['chrom-column-stats', categoryFilter],
  storageConditionList: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['storage-condition-list', ...params] : ['storage-condition-list'],
  storageConditionStats: ['storage-condition-stats'] as QueryKey,

  // 注册 · 法规跟踪仪表盘
  regulationDashboard: ['regulation-dashboard'] as QueryKey,

  // 注册 · 项目列表 / KPI / 进展记录 / 品种候选
  registrationProjects: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['registration-projects', ...params] : ['registration-projects'],
  registrationProjectKpi: ['registration-projects-kpi'] as QueryKey,
  registrationProjectLogs: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['registration-project-logs', ...params] : ['registration-project-logs'],
  registrationDrugs: ['registration-drugs'] as QueryKey,
  registrationDossier: (dossierId: string): QueryKey => ['registration-dossier', dossierId],
  registrationDossierTree: (dossierId: string): QueryKey => ['registration-dossier-tree', dossierId],
  registrationLedgerSummary: ['registration-ledger-summary'] as QueryKey,
  registrationReviewNodes: ['registration-review-nodes'] as QueryKey,
  registrationDrugPrediction: (drugId?: string): QueryKey =>
    drugId === undefined ? ['registration-drug-prediction'] : ['registration-drug-prediction', drugId],
  registrationDrugProjects: (drugId?: string): QueryKey =>
    drugId === undefined ? ['registration-drug-projects'] : ['registration-drug-projects', drugId],

  // 生产 · 压差
  pressureDashboard: ['pressure-dashboard'] as QueryKey,
  pressurePointMappings: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['pressure-point-mappings', ...params] : ['pressure-point-mappings'],
  pressureRecordsMerged: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['pressure-records-merged', ...params] : ['pressure-records-merged'],
  /** 手动录入页的位点候选（原 key 前缀为 point-mappings，保持缓存结构不变） */
  pressureManualPointMappings: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['point-mappings', ...params] : ['point-mappings'],

  // 生产 · 看板
  productionDashboard: ['production-dashboard'] as QueryKey,

  // 生产 · 批次 / 计划 / 工艺
  productionBatches: (...filters: unknown[]): QueryKey =>
    filters.length > 0 ? ['production-batches', ...filters] : ['production-batches'],
  productionPlans: (...filters: unknown[]): QueryKey =>
    filters.length > 0 ? ['production-plans', ...filters] : ['production-plans'],
  productionProcessSpecs: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['production-process-specs', ...params] : ['production-process-specs'],
  materialBalance: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['material-balance', ...params] : ['material-balance'],

  // 生产 · 计划矩阵（M1）
  planHead: (planId: string): QueryKey => ['plan-head', planId],
  planMatrix: (planId: string, view = 'natural_month'): QueryKey => ['plan-matrix', planId, view],
  planValidation: (planId: string): QueryKey => ['plan-validation', planId],
  planStepSummary: (planId: string, view = 'natural_month'): QueryKey => ['plan-step-summary', planId, view],
  planAchievement: (planId: string, view = 'natural_month'): QueryKey => ['plan-achievement', planId, view],
  planLines: (planId: string): QueryKey => ['plan-lines', planId],
  planEvents: (lineId: string): QueryKey => ['plan-events', lineId],
  planOutsource: (lineId: string): QueryKey => ['plan-outsource', lineId],
  planChanges: (planId: string): QueryKey => ['plan-changes', planId],
  // 生产 · 销售计划（M2）
  salesPlans: (...filters: unknown[]): QueryKey =>
    filters.length > 0 ? ['sales-plans', ...filters] : ['sales-plans'],
  salesPlanHead: (planId: string): QueryKey => ['sales-plan-head', planId],
  salesVersions: (planId: string): QueryKey => ['sales-versions', planId],
  salesStockSnapshots: (planMonth?: string): QueryKey => ['sales-stock-snapshots', planMonth ?? null],
  salesLines: (planId: string): QueryKey => ['sales-lines', planId],
  salesSummaries: (planId: string): QueryKey => ['sales-summaries', planId],
  salesValidation: (planId: string): QueryKey => ['sales-validation', planId],
  salesPendingDeliveries: (planId?: string): QueryKey => ['sales-pending-deliveries', planId ?? null],
  salesOverdueDeliveries: (planId?: string): QueryKey => ['sales-overdue-deliveries', planId ?? null],
  salesDeliveryChanges: (lineId: string): QueryKey => ['sales-delivery-changes', lineId],
  // 生产 · 销售衔接（M3）
  salesGaps: (planId: string): QueryKey => ['sales-gaps', planId],
  salesAnalytics: (planMonth: string): QueryKey => ['sales-analytics', planMonth],

  // 生产 · 产品产量 / 标签复核
  annualReview: (year: number): QueryKey => ['annual-review', year],
  productOutputAllProducts: ['product-output-all-products'] as QueryKey,
  /** 产品管理 · 车间产品列表（写后失效） */
  workshopProducts: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['workshop-products', ...params] : ['workshop-products'],
  /** 产品产量 · 车间产品汇总（写后失效） */
  productSummaries: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['product-summaries', ...params] : ['product-summaries'],
  /** 产品产量 · 记录列表（写后失效） */
  productOutputs: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['product-outputs', ...params] : ['product-outputs'],
  /** 产品产量 · 汇总统计 */
  productOutputSummary: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['product-output-summary', ...params] : ['product-output-summary'],
  /** 产品同步配置（前缀保持 sync-config，写后失效） */
  productSyncConfig: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['sync-config', ...params] : ['sync-config'],
  /** 产品产量 · 飞书同步异步任务轮询 */
  productOutputSyncJob: (kind: string, jobId: string | null): QueryKey => [
    'product-output-sync-job',
    kind,
    jobId,
  ],
  /** 产品产量 · 导出异步任务轮询 */
  productOutputExportJob: (jobId: string | null): QueryKey => ['product-output-export-job', jobId],
  /** 产品产量 · 从飞书导入异步任务轮询 */
  productOutputImportJob: (jobId: string | null): QueryKey => ['product-output-import-job', jobId],
  labelVerifications: (...filters: unknown[]): QueryKey =>
    filters.length > 0 ? ['label-verifications', ...filters] : ['label-verifications'],
  labelVerificationStatistics: ['label-verification-statistics'] as QueryKey,

  // 权限 · 按人查授权
  userAccess: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['user-access', ...params] : ['user-access'],

  // 偏差 · AI 分析后台任务轮询
  deviationAiAnalysisJob: (jobId: string): QueryKey => ['deviation-ai-analysis-job', jobId],

  // 偏差 · AI 分析记录（按台账 + 筛选条件缓存）
  deviationAiAnalysisRecords: (ledgerId: string, analysisType?: string, version?: number): QueryKey => [
    'deviation-ai-analysis-records',
    ledgerId,
    analysisType ?? null,
    version ?? null,
  ],

  // 研发 · 反应安全评估项目总览（按搜索词 + 风险等级缓存）
  researchSafetyOverview: (keyword: string, grade: string): QueryKey => [
    'research-safety-assessment-overview',
    keyword || null,
    grade,
  ],

  // 系统运维 · 菜单管理 / 权限目录
  menuConfig: ['menu-config'] as QueryKey,
  permissionCatalog: ['permission-catalog'] as QueryKey,

  // 系统运维（设置页各 Tab）
  opsHealth: ['ops-health'] as QueryKey,
  opsInfo: ['ops-info'] as QueryKey,
  opsResources: ['ops-resources'] as QueryKey,
  opsRedis: ['ops-redis'] as QueryKey,
  opsRedisKeys: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['ops-redis-keys', ...params] : ['ops-redis-keys'],
  opsTasks: ['ops-tasks'] as QueryKey,
  opsApiRoutes: ['ops-api-routes'] as QueryKey,
  opsLogs: (...params: unknown[]): QueryKey => (params.length > 0 ? ['ops-logs', ...params] : ['ops-logs']),
  opsDbTables: ['ops-db-tables'] as QueryKey,
  opsDbColumns: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['ops-db-columns', ...params] : ['ops-db-columns'],

  // 安全管理 · 风险分级管控台账（失效前缀与组件内查询首段一致）
  workActivityHazards: ['work-activity-hazards'] as QueryKey,
  equipmentFacilityHazards: ['equipment-facility-hazards'] as QueryKey,

  // 安全管理 · 隐患台账族（失效前缀与组件内查询首段一致）
  hazards: ['hazards'] as QueryKey,
  hazardStats: ['hazard-stats'] as QueryKey,
  hazardIdentificationsPanel: ['hazard-identifications-panel'] as QueryKey,
  hazardIdentificationsLedgerStats: ['hazard-identifications-ledger-stats'] as QueryKey,
  safetyHazard: ['safety-hazard'] as QueryKey,
  safetyRegulations: ['safety-regulations'] as QueryKey,
  safetyRevisions: ['safety-revisions'] as QueryKey,
  safetyRegulationsForSelect: ['safety-regulations-for-select'] as QueryKey,
  specialOpsManagement: ['special-ops-management'] as QueryKey,
  specialOpsManagementStats: ['special-ops-mgmt-stats'] as QueryKey,
  safetySpecialOpsExportJob: (jobId: string | null): QueryKey => ['safety-special-ops-export-job', jobId],
  safetyScheduledTaskDataSourceOptions: ['safety-scheduled-task-data-source-options'] as QueryKey,
  safetyScheduledTaskFeishuChats: ['safety-scheduled-task-feishu-chats'] as QueryKey,
  safetyPptGenerationJob: (jobId: string | null): QueryKey => ['safety-ppt-generation-job', jobId],
  knowledgeArticle: ['knowledge-article'] as QueryKey,
  // 生产计划主数据（M0，模块配置 → 计划主数据页签）
  planMasterWorkshops: ['plan-master-workshops'] as QueryKey,
  planMasterSteps: ['plan-master-steps'] as QueryKey,
  planMasterWorkshopSteps: ['plan-master-workshop-steps'] as QueryKey,
  planMasterStepLinks: ['plan-master-step-links'] as QueryKey,
  planMasterProducts: ['plan-master-products'] as QueryKey,
  planMasterCustomers: ['plan-master-customers'] as QueryKey,
  planMasterSalespeople: ['plan-master-salespeople'] as QueryKey,
  planMasterBatchSizes: ['plan-master-batch-sizes'] as QueryKey,
  // 质量管理 · 持续工艺验证（CPV）与质量检验台账（QC）
  cppBatches: (productId: string, batchNo: string, startDate: string, endDate: string, page: number): QueryKey =>
    ['cpp-batches', productId, batchNo, startDate, endDate, page],
  cqaBatches: (productId: string, batchNo: string, startDate: string, endDate: string, page: number): QueryKey =>
    ['cqa-batches', productId, batchNo, startDate, endDate, page],
  cpvAttachProductOptions: ['cpv-attach-product-options'] as QueryKey,
  cpvQcProductSearch: (keyword: string): QueryKey => ['cpv-qc-product-search', keyword],
  cqaGroupRules: ['cqa-group-rules'] as QueryKey,
  qcHome: ['qc-home'] as QueryKey,
  qcItems: (productId: string, standardId: string | null): QueryKey => ['qc-items', productId, standardId],
  qcStandards: (productId: string): QueryKey => ['qc-standards', productId],
  qcStandardDeleteImpact: (standardId: string): QueryKey => ['qc-standard-delete-impact', standardId],
  qcProductDeleteImpact: (productId: string): QueryKey => ['qc-product-delete-impact', productId],
  qcItemAliases: (productId: string): QueryKey => ['qc-item-aliases', productId],

  // 环保管理
  envOverview: ['env-overview'] as QueryKey,
  envBatches: (reportType: string): QueryKey => ['env-batches', reportType],
  envBatch: (batchId: string | null): QueryKey => ['env-batch', batchId],
  envGasRecords: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['env-gas-records', ...params] : ['env-gas-records'],
  envGasFilterMeta: ['env-gas-filter-meta'] as QueryKey,
  envNmhcSummary: (year?: number, outlet?: string): QueryKey => ['env-nmhc-summary', year ?? null, outlet ?? null],
  envWaterRecords: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['env-water-records', ...params] : ['env-water-records'],
  envWaterFilterMeta: ['env-water-filter-meta'] as QueryKey,
  envLdarRecords: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['env-ldar-records', ...params] : ['env-ldar-records'],
  envWasteRecords: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['env-waste-records', ...params] : ['env-waste-records'],
  envWasteSyncStatus: ['env-waste-sync-status'] as QueryKey,
  envDictionaries: (dictType?: string): QueryKey => ['env-dictionaries', dictType ?? 'all'],
  envCarbonRecords: (...params: unknown[]): QueryKey =>
    params.length > 0 ? ['env-carbon-records', ...params] : ['env-carbon-records'],
  envCarbonHistories: (recordId: string | null): QueryKey => ['env-carbon-histories', recordId],
  envMonitoringPlan: (year?: number, type?: string, outlet?: string, month?: number, pendingOnly?: boolean): QueryKey => [
    'env-monitoring-plan',
    year ?? null,
    type ?? null,
    outlet ?? null,
    month ?? null,
    Boolean(pendingOnly),
  ],

} as const