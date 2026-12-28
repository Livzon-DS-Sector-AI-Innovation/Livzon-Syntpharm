'use client'

import { useMemo, useState } from 'react'
import { Alert, Button, Input, Modal, Space, Upload, Typography } from 'antd'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import { IMPORT_ACTION } from './statusMeta'
import { InboxOutlined } from '@ant-design/icons'
import { batchUpdateModuleSettings } from '@/actions/module-settings'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import type { ModuleSetting } from '@/types/module-settings'
import { buildImportItems, planImport, type ImportPlan, type ImportRow } from './runtimeSettingsMeta'

/** 与后端 `_BATCH_LIMIT` 对齐：超过就分片提交，避免整包被 422 挡回 */
const BATCH_LIMIT = 100



interface ImportSettingsModalProps {
  moduleCode: string
  moduleName: string
  settings: ModuleSetting[]
  onClose: () => void
  onImported: () => void
}

interface SubmitFailure {
  key: string
  label: string
  reason: string
}

/**
 * 导入配置：先比对再写入。
 *
 * 面向业务用户的设计取舍：
 * - 只接受当前模块的配置项，跨模块/不存在的键直接跳过并说明原因；
 * - 密钥类不导入（导出本来就没有明文），避免把空值覆盖成空串；
 * - 提交前必须看到「原值 → 导入值」的逐条预览；
 * - 写入复用批量接口，逐条独立校验，失败项单独回报。
 */
export default function ImportSettingsModal({
  moduleCode,
  moduleName,
  settings,
  onClose,
  onImported,
}: ImportSettingsModalProps) {
  const { message } = useAppError()
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [failures, setFailures] = useState<SubmitFailure[]>([])

  const parsed = useMemo((): { plan: ImportPlan } | { error: string } | null => {
    if (!text.trim()) return null
    try {
      return { plan: planImport(text, settings, moduleCode) }
    } catch (error) {
      // planImport 抛的都是我们自己写的中文提示，直接用，别再套一层错误标题
      return { error: error instanceof Error ? error.message : '文件内容无法解析' }
    }
  }, [text, settings, moduleCode])

  const plan = parsed && 'plan' in parsed ? parsed.plan : null
  const parseError = parsed && 'error' in parsed ? parsed.error : null

  const handleFile = async (file: File) => {
    try {
      const content = await file.text()
      setText(content)
      setFailures([])
    } catch {
      message.error('读取文件失败，请重新选择或直接粘贴内容')
    }
    return false
  }

  const submit = async () => {
    if (!plan) return
    const items = buildImportItems(plan, moduleCode).items
    if (items.length === 0) return

    setSubmitting(true)
    const labelByKey = new Map(settings.map((s) => [s.key, s.label?.trim() || s.key]))
    const collected: SubmitFailure[] = []
    let succeeded = 0
    try {
      for (let index = 0; index < items.length; index += BATCH_LIMIT) {
        const chunk = items.slice(index, index + BATCH_LIMIT)
        const data = await batchUpdateModuleSettings(moduleCode, { items: chunk })
        succeeded += data.updated
        collected.push(
          ...data.failed.map((item) => ({
            key: item.key,
            label: labelByKey.get(item.key) ?? item.key,
            reason: item.reason,
          })),
        )
      }
    } catch (error) {
      collected.push({ key: '-', label: '提交过程中断', reason: formatError(error, '批量保存失败') })
    } finally {
      setSubmitting(false)
    }

    if (collected.length === 0) {
      message.success(`已导入 ${succeeded} 项配置`)
      onImported()
      onClose()
      return
    }

    setFailures(collected)
    message.warning(`已导入 ${succeeded} 项，${collected.length} 项未能写入`)
    if (succeeded > 0) onImported()
  }

  const columns: DataTableColumn<ImportRow>[] = [
    {
      title: '配置项',
      dataIndex: 'label',
      key: 'label',
      width: 200,
      render: (_: unknown, row: ImportRow) => (
        <div className="min-w-0">
          <div className="truncate text-[length:var(--fs-body)] text-[var(--color-charcoal)]" title={row.label}>
            {row.label}
          </div>
          <div className="truncate font-mono text-[length:var(--fs-caption)] text-[var(--color-steel)]" title={row.key}>
            {row.key}
          </div>
        </div>
      ),
    },
    {
      title: '当前值',
      dataIndex: 'current',
      key: 'current',
      width: 180,
      render: (value: string, row: ImportRow) =>
        row.action === 'update' ? (
          <Typography.Text type="secondary" className="text-[length:var(--fs-caption)] break-all">
            {value || '（空）'}
          </Typography.Text>
        ) : (
          <span className="text-[length:var(--fs-caption)] break-all text-[var(--color-steel)]">{value || '—'}</span>
        ),
    },
    {
      title: '导入值',
      dataIndex: 'incoming',
      key: 'incoming',
      width: 180,
      render: (value: string, row: ImportRow) => (
        <span className={`text-[length:var(--fs-caption)] break-all ${row.action === 'update' ? 'text-[var(--color-primary-deep)]' : 'text-[var(--color-steel)]'}`}>
          {value || '—'}
        </span>
      ),
    },
    {
      title: '处理结果',
      key: 'action',
      render: (_: unknown, row: ImportRow) => {
        const meta = IMPORT_ACTION[row.action]
        return (
          <Space size={6} wrap>
            <StatusBadge tone={meta.tone} className="mr-0">
              {meta.label}
            </StatusBadge>
            {row.reason && <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">{row.reason}</span>}
          </Space>
        )
      },
    },
  ]

  return (
    <Modal
      title={`导入「${moduleName}」配置`}
      open
      onCancel={onClose}
      width="min(920px, calc(100vw - 24px))"
      destroyOnHidden
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
            {plan
              ? `将修改 ${plan.updateCount} 项 · 无需修改 ${plan.sameCount} 项 · 跳过 ${plan.skipCount} 项 · 格式问题 ${plan.invalidCount} 项`
              : '选择文件后会自动比对，确认前不会写入任何内容'}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button onClick={onClose}>取消</Button>
            <Button
              type="primary"
              loading={submitting}
              disabled={!plan || plan.updateCount === 0}
              onClick={() => void submit()}
            >
              {plan && plan.updateCount > 0 ? `确认导入 ${plan.updateCount} 项` : '确认导入'}
            </Button>
          </div>
        </div>
      }
    >
      <Alert
        type="info"
        showIcon
        className="mb-3"
        message="导入只覆盖本模块里已登记的配置项"
        description="密钥类配置（App Secret、API Key 等）不会随文件导入，需要单独重新填写；导入前请核对下方「当前值 → 导入值」。"
      />

      <Upload.Dragger
        accept=".json,application/json"
        multiple={false}
        maxCount={1}
        showUploadList={false}
        beforeUpload={(file) => handleFile(file as File)}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">点击或拖拽配置文件到这里</p>
        <p className="ant-upload-hint">支持本系统「导出」生成的 .json 文件</p>
      </Upload.Dragger>

      <div className="mt-3">
        <div className="mb-1 text-[length:var(--fs-caption)] text-[var(--color-steel)]">也可以直接粘贴文件内容：</div>
        <Input.TextArea
          rows={4}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setFailures([])
          }}
          placeholder='{"settings": [{"key": "...", "value": "..."}]}'
          className="font-mono text-[length:var(--fs-caption)]"
        />
      </div>

      {parseError && <Alert type="error" showIcon className="mt-3" message={parseError} />}

      {failures.length > 0 && (
        <Alert
          type="warning"
          showIcon
          className="mt-3"
          message={`${failures.length} 项未能写入`}
          description={
            <ul className="m-0 pl-4">
              {failures.slice(0, 5).map((failure) => (
                <li key={`${failure.key}-${failure.reason}`} className="text-[length:var(--fs-caption)]">
                  {failure.label}：{failure.reason}
                </li>
              ))}
              {failures.length > 5 && <li className="text-[length:var(--fs-caption)]">…另有 {failures.length - 5} 项</li>}
            </ul>
          }
        />
      )}

      {plan && (
        <div className="mt-3">
          <DataTable<ImportRow>
            tableId="module-settings-import-plan"
            showTools={false}
            rowKey={(row: ImportRow) => row.key}
            columns={columns}
            dataSource={plan.rows}
            pagination={plan.rows.length > 10 ? { pageSize: 10 } : false}
            scroll={{ y: 300 }}
          />
        </div>
      )}
    </Modal>
  )
}