'use client'

import { useMemo, useState } from 'react'
import { Select, Space, Tooltip, Typography } from 'antd'
import { updateModuleSetting } from '@/actions/module-settings'
import { useAppError } from '@/components/common/AppErrorProvider'
import { StatusBadge } from '@/components/ui'
import { formatError } from '@/lib/errors'
import type { LLMCatalogItem, ModuleSetting } from '@/types/module-settings'
import { describeChange, formatFullTime } from './runtimeSettingsMeta'

const { Text } = Typography

const SEPARATOR = '::'

interface FeatureModelSelectorProps {
  setting: ModuleSetting
  llmCatalog: LLMCatalogItem[]
  canManage: boolean
  onSaved: () => void
}

interface ParsedChoice {
  configId: string
  modelName: string
}

function parseChoice(raw: string | null | undefined): ParsedChoice | null {
  if (!raw || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const configId = typeof parsed.config_id === 'string' ? parsed.config_id.trim() : ''
    const modelName = typeof parsed.model_name === 'string' ? parsed.model_name.trim() : ''
    if (configId && modelName) return { configId, modelName }
  } catch {
    return null
  }
  return null
}

/**
 * 业务功能显式 AI 模型选择器（`value_type === 'llm_choice'`）。
 *
 * - 只展示平台已配置供应商的 `config_name` 与 `available_models`（不暴露 URL 与密钥）；
 * - 清晰标示当前状态：已生效 / 未配置 / 所选模型不可用（供应商被删或模型被移除）。
 */
export default function FeatureModelSelector({
  setting,
  llmCatalog,
  canManage,
  onSaved,
}: FeatureModelSelectorProps) {
  const { message } = useAppError()
  const [saving, setSaving] = useState(false)

  const requiredType =
    setting.value_hint === 'vision' || setting.value_hint === 'text' ? setting.value_hint : null

  const filteredCatalog = useMemo(
    () =>
      llmCatalog.filter((item) => {
        if (requiredType && item.config_type !== requiredType) return false
        return item.available_models.length > 0
      }),
    [llmCatalog, requiredType],
  )

  const current = useMemo(() => parseChoice(setting.value), [setting.value])
  const selectedKey = current ? `${current.configId}${SEPARATOR}${current.modelName}` : undefined

  const options = useMemo(() => {
    const groups = filteredCatalog.map((cfg) => ({
      label: cfg.config_name,
      options: cfg.available_models.map((model) => ({
        label: `${cfg.config_name} / ${model}`,
        value: `${cfg.id}${SEPARATOR}${model}`,
      })),
    }))
    // 如果当前选中的配置或模型已被移除，仍保留一条失效占位以便回显，不被 Select 吞成空串
    if (current && selectedKey) {
      const exists = filteredCatalog.some(
        (cfg) => cfg.id === current.configId && cfg.available_models.includes(current.modelName),
      )
      if (!exists) {
        groups.unshift({
          label: '当前已失效选择',
          options: [
            {
              label: `${current.modelName}（已不可用）`,
              value: selectedKey,
            },
          ],
        })
      }
    }
    return groups
  }, [filteredCatalog, current, selectedKey])

  const handleChange = async (next: string | undefined) => {
    setSaving(true)
    try {
      if (!next) {
        await updateModuleSetting(setting.module, setting.key, {
          value: '',
          clear_secret: false,
        })
        message.success('已清空模型选择')
      } else {
        const idx = next.indexOf(SEPARATOR)
        const config_id = idx > 0 ? next.slice(0, idx) : ''
        const model_name = idx > 0 ? next.slice(idx + SEPARATOR.length) : ''
        await updateModuleSetting(setting.module, setting.key, {
          value: JSON.stringify({ config_id, model_name }),
          clear_secret: false,
        })
        message.success('模型配置已更新，立即生效')
      }
      onSaved()
    } catch (error) {
      message.error(formatError(error, '保存模型配置失败'))
    } finally {
      setSaving(false)
    }
  }

  const statusBadge =
    setting.model_status === 'unavailable' ? (
      <StatusBadge tone="error">所选模型不可用</StatusBadge>
    ) : setting.model_status === 'available' ? (
      <StatusBadge tone="success">已生效</StatusBadge>
    ) : (
      <StatusBadge tone="warning">未配置</StatusBadge>
    )

  return (
    <div className="flex flex-col items-start gap-1 md:items-end">
      <Space size={6} wrap>
        {statusBadge}
        <Select
          size="small"
          style={{ width: 280 }}
          value={selectedKey}
          options={options}
          loading={saving}
          disabled={!canManage}
          allowClear={canManage}
          showSearch
          optionFilterProp="label"
          placeholder={
            filteredCatalog.length === 0
              ? `暂无可用${requiredType === 'vision' ? '视觉' : '文本'}模型，请先在系统配置中添加`
              : `选择${requiredType === 'vision' ? '视觉' : '文本'}模型`
          }
          onChange={(val) => void handleChange(val)}
        />
      </Space>
      {setting.model_status === 'unavailable' && (
        <Text type="danger" className="text-[length:var(--fs-caption)]">
          原配置已删除或该模型已被移出可用清单，请重新选择
        </Text>
      )}
      <Tooltip title={formatFullTime(setting.updated_at)}>
        <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">
          {describeChange(setting)}
        </span>
      </Tooltip>
    </div>
  )
}
