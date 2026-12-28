'use client'

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Empty, Input, Skeleton, Switch, Tooltip } from 'antd'
import {
  DownloadOutlined,
  ReloadOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import {
  batchUpdateModuleSettings,
  getModuleLLMCatalog,
  getModuleSettings,
} from '@/actions/module-settings'
import { useAppError } from '@/components/common/AppErrorProvider'
import { BatchResultModal, type BatchResult } from '@/components/settings'
import { FieldHint, PageContainer, PageHeader, SectionCard } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import { formatError } from '@/lib/errors'
import { MODULE_SETTING_PERM, type PermissionCode } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { ModuleSetting } from '@/types/module-settings'
import BatchToggleModal from './BatchToggleModal'
import ImportSettingsModal from './ImportSettingsModal'
import RuntimeSettingGroups from './RuntimeSettingGroups'
import {
  DEFAULT_QUERY,
  boolSettings,
  buildBatchPayload,
  buildExportPayload,
  buildGroupedSettings,
  exportFileName,
  isManuallyAdjusted,
  type SettingQuery,
} from './runtimeSettingsMeta'

const MODULE_UPDATE_PERM_MAP: Record<string, PermissionCode> = {
  production: MODULE_SETTING_PERM.productionSettingUpdate,
  equipment: MODULE_SETTING_PERM.equipmentSettingUpdate,
  safety: MODULE_SETTING_PERM.safetySettingUpdate,
  environment: MODULE_SETTING_PERM.environmentSettingUpdate,
  energy: MODULE_SETTING_PERM.energySettingUpdate,
  warehouse: MODULE_SETTING_PERM.warehouseSettingUpdate,
  procurement: MODULE_SETTING_PERM.procurementSettingUpdate,
  administration: MODULE_SETTING_PERM.administrationSettingUpdate,
  hr: MODULE_SETTING_PERM.hrSettingUpdate,
  research: MODULE_SETTING_PERM.researchSettingUpdate,
  registration: MODULE_SETTING_PERM.registrationSettingUpdate,
  quality: MODULE_SETTING_PERM.qualitySettingUpdate,
  agent: MODULE_SETTING_PERM.agentSettingUpdate,
}

interface ModuleSettingsClientProps {
  moduleCode: string
  moduleName: string
  moduleDescription: string
  /**
   * 作为「模块配置」页签内容嵌入时传 true：
   * 外层页面已有页头与容器留白，这里不再重复渲染。
   */
  embedded?: boolean
}

/**
 * 业务模块运行时配置清单（13 个业务模块共用）。
 *
 * 后端读写各自模块自有 `{schema}.module_settings`（`/api/v1/{module}/settings`），
 * 权限严格受本模块 `{module}:setting:read` / `{module}:setting:update` 管控。
 */
export default function ModuleSettingsClient({
  moduleCode,
  moduleName,
  moduleDescription,
  embedded = false,
}: ModuleSettingsClientProps) {
  const { message } = useAppError()
  const invalidateKeys = useListRefresh()

  const { can, loading: permissionLoading } = usePermission()
  const updatePerm = MODULE_UPDATE_PERM_MAP[moduleCode]
  const canManage = !permissionLoading && Boolean(updatePerm && can(updatePerm))

  const [query, setQuery] = useState<SettingQuery>(DEFAULT_QUERY)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchLoading, setBatchLoading] = useState(false)
  const [result, setResult] = useState<BatchResult | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const { data: settings = [], isLoading } = useQuery({
    queryKey: queryKeys.moduleSettings(moduleCode),
    queryFn: async () => {
      const res = await getModuleSettings(moduleCode)
      return res || []
    },
  })

  const hasLlmChoices = useMemo(
    () => settings.some((item) => item.value_type === 'llm_choice'),
    [settings],
  )

  const { data: llmCatalog = [] } = useQuery({
    queryKey: queryKeys.moduleLlmCatalog(moduleCode),
    queryFn: () => getModuleLLMCatalog(moduleCode),
    enabled: hasLlmChoices,
  })

  const groups = useMemo(() => buildGroupedSettings(settings, query), [settings, query])
  const visibleCount = groups.reduce((total, group) => total + group.items.length, 0)
  const adjustedCount = settings.filter(isManuallyAdjusted).length
  const switches = boolSettings(settings)
  const filtering = query.keyword.trim() !== '' || query.onlyAdjusted

  const labelByKey = useMemo(
    () => new Map(settings.map((item) => [item.key, item.label?.trim() || item.key])),
    [settings],
  )

  const refresh = () =>
    invalidateKeys([
      queryKeys.moduleSettings(moduleCode),
      ...(hasLlmChoices ? [queryKeys.moduleLlmCatalog(moduleCode)] : []),
    ])

  const runBatch = async (targets: ModuleSetting[], value: 'true' | 'false') => {
    if (targets.length === 0) return
    setBatchLoading(true)
    try {
      const data = await batchUpdateModuleSettings(moduleCode, buildBatchPayload(targets, value))
      const failedKeys = new Set(data.failed.map((f) => f.key))
      const succeededKeys = targets.map((t) => t.key).filter((k) => !failedKeys.has(k))
      setResult({
        succeeded: succeededKeys,
        failed: data.failed.map((item) => ({
          key: item.key,
          label: labelByKey.get(item.key) ?? item.key,
          reason: item.reason,
        })),
      })
      await refresh()
    } catch (error) {
      message.error(formatError(error, '批量保存失败'))
    } finally {
      setBatchLoading(false)
    }
  }

  const exportJson = () => {
    const payload = buildExportPayload(settings, { moduleCode, moduleName })
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = exportFileName(moduleCode, moduleName)
    link.click()
    URL.revokeObjectURL(url)
    message.success('已导出配置（密钥类不含明文），可用于备份或导入到其它环境')
  }

  const countMeta = `共 ${settings.length} 项${filtering ? ` · 筛选出 ${visibleCount} 项` : ''}${
    adjustedCount > 0 ? ` · ${adjustedCount} 项已调整` : ''
  }`

  const body = (
    <>
      {embedded ? null : <PageHeader title={`${moduleName}配置`} subtitle={moduleDescription} />}

      <SectionCard
        title="可调参数与 AI 模型"
        meta={countMeta}
        className="settings-region-card"
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={<ReloadOutlined />} onClick={() => void refresh()} aria-label="刷新配置" />
            <Tooltip title="导出为文件，可备份或拿到其它环境导入（密钥类不含明文）">
              <Button icon={<DownloadOutlined />} onClick={exportJson} disabled={settings.length === 0}>
                导出配置
              </Button>
            </Tooltip>
            {canManage && (
              <Tooltip title="从导出文件恢复，导入前会先逐条比对">
                <Button
                  icon={<UploadOutlined />}
                  disabled={settings.length === 0}
                  onClick={() => setImportOpen(true)}
                >
                  导入配置
                </Button>
              </Tooltip>
            )}
            {canManage && (
              <Button
                icon={<ThunderboltOutlined />}
                disabled={switches.length === 0}
                onClick={() => setBatchOpen(true)}
              >
                批量启停
              </Button>
            )}
          </div>
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Input
            allowClear
            prefix={<SearchOutlined className="text-[var(--color-stone)]" />}
            placeholder="搜索配置名称、键名或说明"
            value={query.keyword}
            onChange={(event) => setQuery((prev) => ({ ...prev, keyword: event.target.value }))}
            style={{ width: 260 }}
          />
          <span className="flex items-center gap-2 text-[length:var(--fs-caption)] text-[var(--color-steel)]">
            <Switch
              size="small"
              checked={query.onlyAdjusted}
              onChange={(checked) => setQuery((prev) => ({ ...prev, onlyAdjusted: checked }))}
            />
            只看已调整
          </span>
        </div>

        {isLoading ? (
          <Skeleton active paragraph={{ rows: 6 }} className="py-4" />
        ) : settings.length === 0 ? (
          <Empty
            className="py-10"
            description={
              <div className="text-[length:var(--fs-body)] text-[var(--color-steel)]">
                <div className="text-[var(--color-charcoal)]">本模块当前暂无可调运行参数</div>
                <div className="mt-1">模块接入新的运行参数或 AI 功能后会自动呈现在此处。</div>
              </div>
            }
          />
        ) : visibleCount === 0 ? (
          <Empty
            className="py-10"
            description={
              <div className="text-[length:var(--fs-body)] text-[var(--color-steel)]">
                <div className="text-[var(--color-charcoal)]">没有符合条件的配置项</div>
                <div className="mt-1">试试换一个关键词，或清空搜索条件。</div>
              </div>
            }
          >
            <Button onClick={() => setQuery(DEFAULT_QUERY)}>清空搜索条件</Button>
          </Empty>
        ) : (
          <RuntimeSettingGroups
            groups={groups}
            llmCatalog={llmCatalog}
            canManage={canManage}
            batchLoading={batchLoading}
            onSaved={() => void refresh()}
            onGroupBatch={(targets, value) => void runBatch(targets, value)}
          />
        )}
      </SectionCard>

      <FieldHint className="mt-4">
        改完保存立即生效，不确定的项建议先「导出配置」备份；密钥类只显示掩码，需要时单独重新填写。
      </FieldHint>

      {batchOpen && (
        <BatchToggleModal
          moduleCode={moduleCode}
          settings={switches}
          onClose={() => setBatchOpen(false)}
          onSaved={() => void refresh()}
        />
      )}

      {importOpen && (
        <ImportSettingsModal
          moduleCode={moduleCode}
          moduleName={moduleName}
          settings={settings}
          onClose={() => setImportOpen(false)}
          onImported={() => void refresh()}
        />
      )}

      <BatchResultModal result={result} onClose={() => setResult(null)} />
    </>
  )

  return embedded ? body : <PageContainer variant="list" className="settings-scope">{body}</PageContainer>
}
