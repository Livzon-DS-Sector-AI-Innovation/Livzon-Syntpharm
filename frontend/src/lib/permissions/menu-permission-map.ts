/**
 * 菜单树 ↔ 权限资源映射（权限目录树与侧边栏菜单树对齐的唯一手工维护点）。
 *
 * 规则：
 * - key 为权限资源（`<module>:<resource>`），与后端 registry.py 的
 *   `PermissionDef.module` / `PermissionDef.resource` 对齐；
 * - value 为 `menu-config.ts` 中的菜单 key；模块根节点用 `@module`（如
 *   `<module>:module:read` 模块访问码直接挂在模块节点下）；无对应菜单的
 *   权限资源统一填 `@other`，后端会归到该模块的「其他权限」分组；
 * - `MENU_NO_PERMISSION`：没有独立权限码的叶子菜单，必须显式登记原因，
 *   否则导出脚本会失败 —— 新增菜单必须二选一（绑资源或登记无独立权限），
 *   这样权限树不会悄悄漏掉新菜单。
 *
 * 修改本文件或 `menu-config.ts` 后，需重新生成后端快照：
 *   cd frontend && node --experimental-strip-types scripts/export-menu-tree.mjs
 */

export const RESOURCE_TO_MENU: Record<string, string> = {
  // ── 平台管理（对应侧边栏「系统管理」模块，模块码仍为 platform）──
  'platform:user': 'users',
  'platform:role': 'permission',
  'platform:permission': 'permission',
  'platform:grant': 'permission',
  'platform:config': 'platform',
  'platform:audit': 'audit',
  'platform:api-binding': 'permission',
  'platform:ops': 'ops',
  'platform:llm-config': 'platform',
  'platform:module-setting': 'platform',

  // ── 生产管理 ──
  'production:module': '@module',
  'production:admin': 'production-settings',
  'production:setting': 'production-settings',
  'production:batches': 'batches',
  'production:materials': 'batches',
  'production:plans': 'plan',
  'production:plan-lines': 'plan',
  'production:plan-cells': 'plan',
  'production:plan-changes': 'plan',
  'production:plan-events': 'plan',
  'production:plan-outsource': 'plan',
  'production:pressure-audit': 'pressure-audit',
  'production:pressure-dashboard': 'pressure',
  'production:pressure-data-master': 'pressure',
  'production:pressure-notifications': 'pressure',
  'production:pressure-ocr-tasks': 'pressure-ocr',
  'production:pressure-point-mappings': 'pressure-points',
  'production:pressure-records': 'pressure-records',
  'production:product-catalog': 'product-output',
  'production:product-output': 'product-output',
  'production:product-sync-config': 'product-output',
  'production:products': 'product-output',
  'production:sales-plans': 'sales-plan',
  'production:sales-lines': 'sales-plan',
  'production:sales-summaries': 'sales-plan',
  'production:sales-deliveries': 'sales-plan',
  'production:sales-gaps': 'sales-plan',
  'production:stock-snapshots': 'sales-plan',
  'production:sales-imports': 'sales-plan',
  'production:plan-analytics': 'sales-plan',
  // 生产主数据配置（车间/工序/客户/业务员/批量上限等）统一挂在「模块配置」页
  'production:batch-sizes': 'production-settings',
  'production:customers': 'production-settings',
  'production:salespeople': 'production-settings',
  'production:plan-steps': 'production-settings',
  'production:step-links': 'production-settings',
  'production:workshops': 'production-settings',
  'production:workshop-steps': 'production-settings',

  // ── 设备管理 ──
  'equipment:module': '@module',
  'equipment:admin': 'equipment-settings',
  'equipment:setting': 'equipment-settings',
  'equipment:equipment': 'assets',
  'equipment:batch-import': 'assets',
  'equipment:spare-part': 'spare-parts',
  'equipment:work-order': 'maintenance',
  'equipment:calibration': 'maintenance',
  'equipment:maintenance-plan': 'maintenance',
  'equipment:inspection-template': 'equipment-inspection',
  'equipment:failure-code': 'maintenance',
  'equipment:personnel': 'maintenance',
  'equipment:inspection': 'equipment-inspection',
  'equipment:maintenance-config': 'equipment-settings',
  'equipment:maintenance-staff': 'maintenance',

  // ── 安全管理 ──
  'safety:module': '@module',
  'safety:admin': 'safety-settings',
  'safety:setting': 'safety-settings',
  'safety:feishu': 'safety-settings',
  'safety:accident': 'accident-ledger',
  'safety:ai-workflow-config': 'safety-settings',
  'safety:check': 'safety-check',
  'safety:contractor': 'contractor',
  'safety:daily-risk-report': 'daily-risk-report',
  'safety:ehs-change': 'ehs-change-apply',
  'safety:hazard-identification': 'hazard-inspection-ledger',
  'safety:hazard': 'hazard-inspection-ledger',
  'safety:hazard-category': 'hazard-inspection-ledger',
  'safety:knowledge-article': 'knowledge-base',
  'safety:knowledge-graph': 'knowledge-base',
  'safety:oh-hazard-monitor': 'oh-monitor',
  'safety:oh-health-exam': 'oh-monitor',
  'safety:regulation': 'safety-regulation-list',
  'safety:regulation-revision': 'safety-regulation-list',
  'safety:scheduled-task': 'safety-settings',
  'safety:special-operation-ledger': 'special-ops-mgmt',
  'safety:special-operation-permit': 'special-ops-mgmt',
  'safety:special-operation-personnel': 'special-ops-personnel',
  'safety:special-operation-report': 'special-ops-mgmt',
  'safety:training': 'safety-training',
  'safety:training-certificate': 'safety-training',
  'safety:training-record': 'safety-training',
  'safety:equipment-facility-hazard': 'equipment-ledger',
  'safety:work-activity-hazard': 'work-activity-ledger',

  // ── 环保管理 ──
  'environment:module': '@module',
  'environment:overview': 'environment-overview',
  'environment:gas': 'environment-gas',
  'environment:water': 'environment-water',
  'environment:ldar': 'environment-ldar',
  'environment:hazardous-waste': 'environment-hazardous-waste',
  'environment:activated-carbon': 'environment-activated-carbon',
  'environment:monitoring-plan': 'environment-monitoring-plan',
  'environment:dictionary': 'environment-settings',
  'environment:admin': 'environment-settings',
  'environment:setting': 'environment-settings',

  // ── 能源管理 ──
  'energy:module': '@module',
  'energy:admin': 'energy-settings',
  'energy:setting': 'energy-settings',
  'energy:platform': 'overview',
  'energy:overview': 'overview',
  'energy:sync': 'overview',
  'energy:job': 'devices',
  'energy:target': 'monthly',
  'energy:analysis': 'ai-analysis',
  'energy:device': 'devices',
  'energy:data': 'overview',
  'energy:collect': 'collect-logs',
  'energy:alert-rule': 'alerts',
  'energy:alert-record': 'alerts',
  'energy:workshop': 'devices',
  'energy:monthly-record': 'monthly',

  // ── 仓储管理 ──
  'warehouse:module': '@module',
  'warehouse:admin': 'warehouse-settings',
  'warehouse:setting': 'warehouse-settings',
  'warehouse:raw-material': 'raw-material',
  'warehouse:packaging-material': 'packaging',
  'warehouse:product': 'product',
  'warehouse:feishu-config': 'warehouse-settings',
  'warehouse:feishu-table': 'warehouse-settings',
  'warehouse:feishu-record': 'warehouse-settings',
  'warehouse:feishu-ws': 'warehouse-settings',
  'warehouse:inbound': 'inbound',
  'warehouse:tanker': 'inbound',
  'warehouse:tanker-rule': 'inbound',
  'warehouse:material-master': 'raw-material',

  // ── 采购管理 ──
  'procurement:module': '@module',
  'procurement:admin': 'procurement-settings',
  'procurement:setting': 'procurement-settings',
  'procurement:invoice': 'invoice-recognition',
  'procurement:supplier': 'supplier',
  'procurement:invoice-record': 'invoice-recognition',
  'procurement:purchase-order': 'order',
  'procurement:purchase-request': 'order',
  'procurement:contract': 'contract-summary',

  // ── 行政管理 ──
  'administration:module': '@module',
  'administration:admin': 'administration-settings',
  'administration:setting': 'administration-settings',

  // ── 人事管理 ──
  'hr:module': '@module',
  'hr:admin': 'hr-settings',
  'hr:setting': 'hr-settings',
  'hr:ai-exam': 'training-ai-exam',
  'hr:annual-training-plans': 'training-annual-plan',
  'hr:candidates': 'recruitment',
  'hr:departments': 'departments',
  'hr:departure-records': 'offboarding',
  'hr:offboarding': 'offboarding',
  'hr:employees': 'profile',
  'hr:onboarding-evaluation': 'onboarding-training',
  'hr:onboarding-records': 'onboarding',
  'hr:personnel': 'profile',
  'hr:prejob-training-templates': 'hr-settings',
  'hr:system-settings': 'hr-settings',
  'hr:training-evaluation': 'evaluation-form',
  'hr:training-ledgers': 'training-ledger',
  'hr:training-notification': 'training-notification',
  'hr:training-notifications': 'training-notification',
  'hr:training-select-tasks': 'training-select-tasks',
  'hr:training-sessions': 'training-records',
  'hr:training-sign-in-sheet': 'training-ledger',
  'hr:training-specialists': 'training-specialists',
  'hr:training-teams': 'trainers',
  'hr:turnover-analysis': 'hr-overview',
  'hr:webhook': 'hr-settings',

  // ── 研发管理 ──
  'research:module': '@module',
  'research:admin': 'research-settings',
  'research:setting': 'research-settings',
  'research:deliverable-template': 'deliverable-templates',
  'research:experiment-log': '@other',
  'research:ich': 'ich-analysis',
  'research:initiation': 'initiations',
  'research:literature': '@other',
  'research:optimization': 'process-optimization',
  'research:pilot-study': 'pilot-study',
  'research:pilot-workflow': 'pilot-study',
  'research:process-validation': 'process-validation',
  'research:project': 'research-projects',
  'research:registration-filing': 'registration-filing',
  'research:report': 'reports',
  'research:route': 'route-development',
  'research:sa-regulatory-list': 'safety-assessment',
  'research:safety-assessment': 'safety-assessment',
  'research:stage-deliverable': 'deliverable-templates',
  'research:track': 'research-tracks',

  // ── 注册管理 ──
  'registration:module': '@module',
  'registration:admin': 'registration-settings',
  'registration:setting': 'registration-settings',
  'registration:project': 'registration-projects',
  'registration:drug': 'review',
  'registration:certificate': 'ledger',
  'registration:authorization-letter': 'authorization-letter',
  'registration:reference-standard': 'reference-standard',
  'registration:reference-substance': 'reference-standard',
  'registration:holiday': 'registration-settings',
  'registration:dossier': 'dossier-writer',
  'registration:docx-translator': 'docx-translator',
  'registration:regulatory-tracker': 'regulation-dashboard',
  'registration:dashboard': 'registration-overview',
  'registration:approval-record': 'ledger',

  // ── 质量管理 ──
  'quality:module': '@module',
  'quality:admin': 'quality-settings',
  'quality:setting': 'quality-settings',
  'quality:ai-log': 'ai-log',
  'quality:capa': '@other',
  'quality:cpv': 'cpv',
  'quality:qc-equipment': 'qc-equipment',
  'quality:qc-report': 'quality-inspection',
  'quality:deviation': 'deviation-ledger',
  'quality:doc-check': 'doc-check-list',
  'quality:export': '@other',
  'quality:fqc': 'fqc',
  'quality:instrument': 'instrument',
  'quality:ipqc': 'ipqc',
  'quality:iqc': 'iqc',
  'quality:label-verification': '@other',
  'quality:material-report': 'material-report',
  'quality:problem': '@other',
  'quality:reagent-reminder': 'quality-settings',
  'quality:reagent': 'reagent',
  'quality:record': 'sop-ai-records',
  'quality:sampling': 'sampling',
  'quality:sop-ai': 'sop-ai-batch',
  'quality:stability': 'stability-overview',
  'quality:standard': 'inspection-standards',
  'quality:static-data': 'static-data-overview',

  // ── 智能体 ──
  'agent:module': '@module',
  'agent:admin': 'agent-settings',
  'agent:setting': 'agent-settings',
  'agent:ppt-video': 'ppt-videos',
}

/**
 * 没有独立权限码的叶子菜单（key 为菜单 key，value 为原因，展示在权限树说明里）。
 * 新增菜单若没有对应权限资源，必须登记在这里，否则快照导出脚本报错。
 */
export const MENU_NO_PERMISSION: Record<string, string> = {
  // 系统管理
  'settings-overview': '概览页按既有权限渲染入口，无需独立权限码',
  'login-logs': '复用「操作记录」权限（platform:audit:read）',
  'access-records': '复用「操作记录」权限（platform:audit:read）',
  'settings-menus': '菜单管理由系统运维权限（platform:ops:read）守卫',

  // 生产管理
  'label-verification': '复用质量管理标签复核权限（quality:label-verification）',
  'pressure-manual': '复用压差记录权限',

  // 设备管理
  stats: '设备仪表盘无需独立权限码',

  // 安全管理
  'regulation-generator': '复用安全操规台账权限',
  'emergency-plan': '功能开发中占位菜单',

  // 质量管理
  'deviation-new': '复用偏差台账权限',
  'doc-check-new': '复用文档检查权限',
  'inspection-table': '复用质量检验权限',
  'instrument-list': '复用仪器校准权限',
  'instrument-records': '复用仪器校准权限',
  'material-report-template': '复用物料报告权限',
  retention: '留样管理暂未绑定独立权限码',
  'sop-ai-preview': '复用 SOP 批量巡检权限',
  'stability-plan': '复用稳定性试验权限',
  'stability-report': '复用稳定性试验权限',
  'stability-result': '复用稳定性试验权限',
  'static-data-chrom-column': '复用静态数据权限',
  'static-data-hplc-reference': '复用静态数据权限',
  'static-data-medium': '复用静态数据权限',
  'static-data-standard': '复用静态数据权限',
  'static-data-storage-condition': '复用静态数据权限',
  calculator: '计算器页面无需独立权限码',

  // 研发管理
  'research-overview': '研发概览无需独立权限码',
  bayesian: '贝叶斯优化暂未绑定独立权限码',

  // 注册管理
  'registration-regulation-list': '复用法规看板权限',

  // 人事管理
  attendance: '考勤管理暂未绑定独立权限码',
  'training-overview': '培训概览无需独立权限码',
  'training-annual-plan-new': '复用年度培训计划权限',
  'training-ledger-new': '复用培训台账权限',
  'sop-catalog': 'SOP 目录复用培训相关权限',

  // 行政管理
  'administration-overview': '行政概览无需独立权限码',
  notice: '功能开发中占位菜单',
  meeting: '会议管理暂未绑定独立权限码',
  'meeting-ledger': '功能开发中占位菜单',
  'meeting-requests': '领用记录暂未绑定独立权限码',
  'meeting-requisitions': '功能开发中占位菜单',
  'administration-approval': '文件审批暂未绑定独立权限码',
  'it-tickets': 'IT 工单暂未绑定独立权限码',
  'vehicle-requests': '用车数据暂未绑定独立权限码',
  vehicles: '功能开发中占位菜单',

  // 采购管理
  'procurement-overview': '采购概览无需独立权限码',

  // 仓储管理
  'warehouse-overview': '仓储概览无需独立权限码',
  inventory: '功能开发中占位菜单',
  outbound: '出库管理暂未绑定独立权限码',
  stocktake: '功能开发中占位菜单',

  // 环保管理（所有子菜单均已绑定独立权限资源）

  // 智能体
  'agent-overview': '能力概览无需独立权限码',
}
