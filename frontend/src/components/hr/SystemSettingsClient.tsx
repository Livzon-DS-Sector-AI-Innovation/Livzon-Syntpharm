'use client'

import { useState } from 'react'
import { Button, Card, Divider, Form, Input } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { updateSystemSettings } from '@/actions/admin'
import { useAppError } from '@/components/common/AppErrorProvider'
import { apiGet } from '@/lib/api/client'
import { formatError } from '@/lib/errors'
import { queryKeys } from '@/lib/query/keys'
import type { components } from '@/types/generated/schema'

type HrSystemSettingsValues = components['schemas']['HrSystemSettingsApiResponse']['data']

export default function SystemSettingsClient() {
  const { message } = useAppError()
  const queryClient = useQueryClient()
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  const { isLoading: loading } = useQuery({
    queryKey: queryKeys.hrSystemSettings,
    queryFn: async () => {
      const data = await apiGet<HrSystemSettingsValues>('/api/v1/hr/system-settings')
      form.setFieldsValue(data)
      return data
    },
  })

  const handleSave = async () => {
    try {
      await form.validateFields()
    } catch {
      return
    }
    const values = form.getFieldsValue()
    setSaving(true)
    try {
      const json = await updateSystemSettings(values)
      if (json.code === 200) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.hrSystemSettings })
        message.success(json.message || '已保存')
      } else {
        message.error(formatError({ message: json.message }, '保存失败'))
      }
    } catch (err: unknown) {
      message.error(formatError(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const feishuLabel = (name: string) => (
    <span>
      {name}
      <span className="ml-2 text-[length:var(--fs-caption)] text-[var(--color-stone)]">
        （加密保存，立即生效）
      </span>
    </span>
  )

  return (
    <Card loading={loading}>
      <div className="mb-6 flex items-center justify-end">
        <Button type="primary" icon={<SaveOutlined />} onClick={() => void handleSave()} loading={saving}>
          保存设置
        </Button>
      </div>

      <Form form={form} layout="vertical">
        <Divider>飞书 - HR Bot（招聘 / 人事）</Divider>
        <Form.Item label={feishuLabel('HR Bot App ID')} name="FEISHU__HR__CREDENTIALS__APP_ID">
          <Input placeholder="cli_xxxx..." />
        </Form.Item>
        <Form.Item label={feishuLabel('HR Bot App Secret')} name="FEISHU__HR__CREDENTIALS__APP_SECRET">
          <Input.Password placeholder="飞书 HR App Secret（留空或保持掩码则不修改）" autoComplete="new-password" />
        </Form.Item>

        <Divider>飞书 - 培训 Bot</Divider>
        <Form.Item label={feishuLabel('培训 Bot App ID')} name="FEISHU__TRAINING__CREDENTIALS__APP_ID">
          <Input placeholder="cli_xxxx..." />
        </Form.Item>
        <Form.Item label={feishuLabel('培训 Bot App Secret')} name="FEISHU__TRAINING__CREDENTIALS__APP_SECRET">
          <Input.Password placeholder="飞书 Training App Secret（留空或保持掩码则不修改）" autoComplete="new-password" />
        </Form.Item>
      </Form>
    </Card>
  )
}
