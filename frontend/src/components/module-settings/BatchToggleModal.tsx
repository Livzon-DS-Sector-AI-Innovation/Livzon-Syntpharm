'use client'

import { useState } from 'react'
import { Alert, Button, Empty, Modal, Switch, Tag, Typography } from 'antd'
import { batchUpdateModuleSettings } from '@/actions/module-settings'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import type { ModuleSetting, ModuleSettingBatchResult } from '@/types/module-settings'
import { isBoolEnabled, settingGroup, settingTitle } from './runtimeSettingsMeta'

const { Text } = Typography

interface BatchToggleModalProps {
  moduleCode: string
  settings: ModuleSetting[]
  onClose: () => void
  onSaved: () => void
}

/**
 * 批量启停布尔配置：一次请求提交所有改动项，失败项逐条返回原因。
 */
export default function BatchToggleModal({
  moduleCode,
  settings,
  onClose,
  onSaved,
}: BatchToggleModalProps) {
  const { message } = useAppError()
  const [draft, setDraft] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    for (const setting of settings) initial[setting.key] = isBoolEnabled(setting)
    return initial
  })
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<ModuleSettingBatchResult | null>(null)

  const changed = settings.filter(
    (setting) => (draft[setting.key] ?? isBoolEnabled(setting)) !== isBoolEnabled(setting),
  )

  const submit = async () => {
    if (changed.length === 0) {
      message.info('没有需要保存的改动')
      return
    }
    setSaving(true)
    try {
      const outcome = await batchUpdateModuleSettings(moduleCode, {
        items: changed.map((setting) => ({
          key: setting.key,
          value: draft[setting.key] ? 'true' : 'false',
          clear_secret: false,
        })),
      })
      setResult(outcome)
      onSaved()
    } catch (error) {
      message.error(formatError(error, '批量保存失败'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="批量启停配置项"
      open
      onCancel={onClose}
      destroyOnHidden
      footer={
        result
          ? [
              <Button key="close" type="primary" onClick={onClose}>
                知道了
              </Button>,
            ]
          : [
              <Button key="cancel" onClick={onClose}>
                取消
              </Button>,
              <Button
                key="ok"
                type="primary"
                loading={saving}
                disabled={changed.length === 0}
                onClick={() => void submit()}
              >
                {changed.length > 0 ? `保存 ${changed.length} 项改动` : '保存'}
              </Button>,
            ]
      }
      width="min(720px, calc(100vw - 24px))"
    >
      {result ? (
        <BatchOutcome result={result} settings={settings} />
      ) : settings.length === 0 ? (
        <Empty description="本模块没有开关类配置" />
      ) : (
        <>
          <Text type="secondary" className="text-[length:var(--fs-caption)]">
            只提交被改动的项；保存后逐条返回结果，失败项不会影响其他配置。
          </Text>
          <div className="mt-3 max-h-[50vh] overflow-auto">
            {settings.map((setting) => {
              const value = draft[setting.key] ?? isBoolEnabled(setting)
              const dirty = value !== isBoolEnabled(setting)
              return (
                <div
                  key={setting.key}
                  className="flex items-center justify-between gap-3 border-b border-[var(--color-hairline-soft)] py-2 last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[length:var(--fs-body)] text-[var(--color-charcoal)]">
                        {settingTitle(setting)}
                      </span>
                      <Tag className="mr-0">{settingGroup(setting)}</Tag>
                      {dirty && (
                        <Tag color="gold" className="mr-0">
                          待保存
                        </Tag>
                      )}
                    </div>
                    <div className="truncate font-mono text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                      {setting.key}
                    </div>
                  </div>
                  <Switch
                    checked={value}
                    onChange={(next) => setDraft((prev) => ({ ...prev, [setting.key]: next }))}
                  />
                </div>
              )
            })}
          </div>
        </>
      )}
    </Modal>
  )
}

/** 批量结果：成功数 + 失败项逐条原因 */
function BatchOutcome({
  result,
  settings,
}: {
  result: ModuleSettingBatchResult
  settings: ModuleSetting[]
}) {
  const labelByKey = new Map(settings.map((s) => [s.key, settingTitle(s)]))
  return (
    <>
      <Alert
        type={result.failed.length ? 'warning' : 'success'}
        showIcon
        title={
          result.failed.length
            ? `成功 ${result.updated} 项，失败 ${result.failed.length} 项`
            : `成功 ${result.updated} 项`
        }
        className="mb-3"
      />
      {result.failed.length > 0 && (
        <ul className="max-h-[300px] space-y-1 overflow-auto text-[length:var(--fs-body)]">
          {result.failed.map((item) => (
            <li key={item.key}>
              <Text code>{labelByKey.get(item.key) || item.key}</Text>：{item.reason}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
