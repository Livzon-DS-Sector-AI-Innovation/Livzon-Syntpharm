'use client'
import { useAppError } from '@/components/common/AppErrorProvider'

import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { Button,
  Card,
  Form,
  Input,
  Divider,
} from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { updateSystemSettings } from '@/actions/admin'
import { apiGet } from '@/lib/api/client'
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
      <span style={{ color: 'var(--color-stone)', fontSize: 12, marginLeft: 8 }}>
        （保存后需重启服务生效）
      </span>
    </span>
  )

  return (
    <Card loading={loading}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginBottom: 24 }}>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSave} loading={saving}>
          保存设置
        </Button>
      </div>

      <Form form={form} layout="vertical">
        <Divider>飞书 - HR Bot（招聘 / 人事）</Divider>
        <Form.Item label={feishuLabel('HR Bot App ID')} name="FEISHU__HR__CREDENTIALS__APP_ID">
          <Input placeholder="cli_xxxx..." />
        </Form.Item>
        <Form.Item label={feishuLabel('HR Bot App Secret')} name="FEISHU__HR__CREDENTIALS__APP_SECRET">
          <Input.Password placeholder="飞书 HR App Secret" />
        </Form.Item>

        <Divider>飞书 - 车辆 Bot</Divider>
        <Form.Item label={feishuLabel('车辆 Bot App ID')} name="FEISHU__VEHICLE__CREDENTIALS__APP_ID">
          <Input placeholder="cli_xxxx..." />
        </Form.Item>
        <Form.Item label={feishuLabel('车辆 Bot App Secret')} name="FEISHU__VEHICLE__CREDENTIALS__APP_SECRET">
          <Input.Password placeholder="飞书 Vehicle App Secret" />
        </Form.Item>

        <Divider>飞书 - 培训 Bot</Divider>
        <Form.Item label={feishuLabel('培训 Bot App ID')} name="FEISHU__TRAINING__CREDENTIALS__APP_ID">
          <Input placeholder="cli_xxxx..." />
        </Form.Item>
        <Form.Item label={feishuLabel('培训 Bot App Secret')} name="FEISHU__TRAINING__CREDENTIALS__APP_SECRET">
          <Input.Password placeholder="飞书 Training App Secret" />
        </Form.Item>
      </Form>
    </Card>
  )
}
