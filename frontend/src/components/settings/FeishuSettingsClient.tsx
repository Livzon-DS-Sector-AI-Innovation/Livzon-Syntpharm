'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useEffect,
  useMemo,
  useState } from 'react'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  List,
  Space,
  Switch,
} from 'antd'
import {
  ApiOutlined,
  CloudSyncOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
} from '@ant-design/icons'
import { FieldHint, StatusBadge } from '@/components/ui'
import { DIAGNOSTIC_STATUS } from './statusMeta'
import {
  getLivzonFeishuConfig,
  saveLivzonFeishuConfig,
  syncLivzonFeishuContacts,
  testLivzonFeishuConfig,
} from '@/actions/settings'
import type {
  FeishuConfigUpsert,
  FeishuDiagnosticResult,
} from '@/types/settings'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'

type DiagnosticStep = NonNullable<FeishuDiagnosticResult['steps']>[number]

const DEFAULT_VALUES: FeishuConfigUpsert = {
  config_name: 'Livzon 助手飞书设置',
  app_id: '',
  app_secret: '',
  card_callback_verification_token: '',
  card_callback_encrypt_key: '',
  sync_root_department_id: '0',
  sync_member_department_id: '0',
  is_active: true,
}

function normalizePayload(values: FeishuConfigUpsert): FeishuConfigUpsert {
  return {
    config_name: values.config_name?.trim() || 'Livzon 助手飞书设置',
    app_id: values.app_id?.trim() || '',
    app_secret: values.app_secret?.trim() || undefined,
    card_callback_verification_token: values.card_callback_verification_token?.trim() || undefined,
    card_callback_encrypt_key: values.card_callback_encrypt_key?.trim() || undefined,
    sync_root_department_id: values.sync_root_department_id?.trim() || '0',
    sync_member_department_id: values.sync_member_department_id?.trim() || '0',
    is_active: values.is_active ?? true,
  }
}

export default function FeishuSettingsClient() {
  const { message } = useAppError()

  // 权限：无「配置管理」权限时隐藏保存 / 诊断 / 同步入口
  // （前端隐藏只是体验优化，后端 require_permission 仍会拦截绕过前端的调用）
  // 注意：必须放在任何 early return 之前
  const { can, loading: permissionLoading } = usePermission()
  const canManage = !permissionLoading && can(PERM.configManage)
  const [form] = Form.useForm<FeishuConfigUpsert>()
  const queryClient = useQueryClient()
  const { data: config = null, isLoading: loading } = useQuery({
    queryKey: ['livzon-feishu-config'],
    queryFn: async () => {
      const data = await getLivzonFeishuConfig()
      return data
    },
  })

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const configuredSecret = !!config?.app_secret_configured

  // Sync config to form and parse diagnostic
  const diagnostic: FeishuDiagnosticResult | null = config?.last_diagnostic_result
    ? (() => {
        try {
          return JSON.parse(config.last_diagnostic_result) as FeishuDiagnosticResult
        } catch {
          return null
        }
      })()
    : null

  useEffect(() => {
    if (config) {
      form.setFieldsValue({
        config_name: config.config_name || DEFAULT_VALUES.config_name,
        app_id: config.app_id || '',
        app_secret: '',
        card_callback_verification_token: '',
        card_callback_encrypt_key: '',
        sync_root_department_id: config.sync_root_department_id || '0',
        sync_member_department_id: config.sync_member_department_id || '0',
        is_active: config.is_active ?? true,
      })
    }
  }, [config, form])

  const lastSyncText = useMemo(() => {
    if (!config?.last_synced_at) return '尚未同步'
    return `${config.last_synced_at}${config.last_sync_message ? ` · ${config.last_sync_message}` : ''}`
  }, [config])

  const handleSave = async () => {
    try {
      const values = normalizePayload(await form.validateFields())
      setSaving(true)
      await saveLivzonFeishuConfig(values)
      queryClient.invalidateQueries({ queryKey: ['livzon-feishu-config'] })
      form.setFieldValue('app_secret', '')
      form.setFieldValue('card_callback_verification_token', '')
      form.setFieldValue('card_callback_encrypt_key', '')
      message.success('Livzon 助手飞书设置已保存')
    } catch (error) {
      console.error('Save Livzon Feishu config failed:', error)
      message.error(error instanceof Error ? (error.message || '保存失败') : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    try {
      const values = normalizePayload(await form.validateFields())
      setTesting(true)
      const result = await testLivzonFeishuConfig(values)
      if (result.status === 'ok') {
        message.success('Livzon 助手飞书权限诊断通过')
      } else if (result.status === 'warning') {
        message.warning('诊断完成，部分通讯录字段不可见')
      } else {
        message.error('诊断失败，请检查应用凭证和权限')
      }
      queryClient.invalidateQueries({ queryKey: ['livzon-feishu-config'] })
    } catch (error) {
      console.error('Test Livzon Feishu config failed:', error)
      message.error(error instanceof Error ? (error.message || '诊断失败') : '诊断失败')
    } finally {
      setTesting(false)
    }
  }

  const handleSync = async () => {
    setSyncing(true)
    try {
      const result = await syncLivzonFeishuContacts()
      const syncMessage = result.message || 'Livzon 助手通讯录同步完成'
      if (result.status === 'warning') {
        message.warning(syncMessage)
      } else {
        message.success(syncMessage)
      }
      queryClient.invalidateQueries({ queryKey: ['livzon-feishu-config'] })
    } catch (error) {
      console.error('Sync Livzon Feishu contacts failed:', error)
      message.error(error instanceof Error ? (error.message || '同步失败') : '同步失败')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="settings-stagger">
      <div className="mb-5">
        <h2 className="m-0 text-[length:var(--fs-title)] font-semibold text-[var(--color-charcoal)]">
          <SafetyCertificateOutlined className="mr-2" />
          Livzon 助手飞书设置
        </h2>
        <FieldHint className="m-0 mt-1">
          此配置仅用于 Livzon 助手通讯录同步和权限诊断，不影响仓储、安全、设备等模块的飞书应用配置。
        </FieldHint>
      </div>

      <Alert
        className="mb-4"
        type="info"
        showIcon
        title="仅针对 Livzon 助手"
        description={`这里保存的 App ID、App Secret 和卡片回调配置只会用于 Livzon 助手通讯录、消息发送和权限诊断，不影响其他模块。生产环境可配置 HTTP 回调地址：${config?.card_callback_url || '/api/v1/identity/feishu/card-callback'}；开发环境可在后端开启 LIVZON_FEISHU_CARD_CALLBACK_WS_ENABLED=true，并在飞书开放平台选择使用长连接接收回调。`}
      />

      <Card title="Livzon 助手专用飞书应用">
        <Form
          form={form}
          layout="vertical"
          initialValues={DEFAULT_VALUES}
          disabled={loading}
        >
          <Form.Item
            name="config_name"
            label="配置名称"
            rules={[{ required: true, message: '请输入配置名称' }]}
          >
            <Input placeholder="Livzon 助手飞书设置" />
          </Form.Item>

          <Form.Item
            name="app_id"
            label="App ID"
            rules={[{ required: true, message: '请输入飞书自建应用 App ID' }]}
          >
            <Input placeholder="cli_xxx" />
          </Form.Item>

          <Form.Item
            name="app_secret"
            label="App Secret"
            extra={
              configuredSecret
                ? `已配置：${config?.app_secret_masked || '******'}；留空则不修改。`
                : '首次保存必须填写。'
            }
            rules={[{ required: !configuredSecret, message: '请输入 App Secret' }]}
          >
            <Input.Password placeholder={configuredSecret ? '••••••••' : '请输入 App Secret'} />
          </Form.Item>

          <Space size="large" wrap align="start" className="w-full">
            <Form.Item
              name="card_callback_verification_token"
              label="卡片回调 Verification Token"
              style={{ width: '100%', maxWidth: 360 }}
              extra={
                config?.card_callback_verification_token_configured
                  ? `已配置：${config.card_callback_verification_token_masked || '******'}；留空则不修改。`
                  : 'HTTP 回调模式用于校验请求；长连接模式可留空。'
              }
            >
              <Input.Password style={{ width: '100%' }} placeholder="••••••••" />
            </Form.Item>

            <Form.Item
              name="card_callback_encrypt_key"
              label="卡片回调 Encrypt Key"
              style={{ width: '100%', maxWidth: 360 }}
              extra={
                config?.card_callback_encrypt_key_configured
                  ? `已配置：${config.card_callback_encrypt_key_masked || '******'}；留空则不修改。`
                  : '可选。配置后后端会进行回调签名校验，密钥加密入库。'
              }
            >
              <Input.Password style={{ width: '100%' }} placeholder="••••••••" />
            </Form.Item>
          </Space>

          <Space size="large" wrap className="w-full">
            <Form.Item
              name="sync_root_department_id"
              label="组织架构同步根部门 ID"
              style={{ width: '100%', maxWidth: 260 }}
              tooltip="默认为 0，表示从飞书根部门开始读取子部门。"
            >
              <Input style={{ width: '100%' }} placeholder="0 或 open_department_id" />
            </Form.Item>

            <Form.Item
              name="sync_member_department_id"
              label="成员同步部门 ID"
              style={{ width: '100%', maxWidth: 260 }}
              tooltip="默认为 0，建议填写 Livzon 助手可访问的成员根部门。"
            >
              <Input style={{ width: '100%' }} placeholder="0 或 open_department_id" />
            </Form.Item>

            <Form.Item name="is_active" label="启用状态" valuePropName="checked">
              <Switch checkedChildren="启用" unCheckedChildren="停用" />
            </Form.Item>
          </Space>

          <Space wrap>
            {canManage && (
              <>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  onClick={handleSave}
                >
                  保存设置
                </Button>
                <Button icon={<ApiOutlined />} loading={testing} onClick={handleTest}>
                  诊断权限
                </Button>
                <Button icon={<CloudSyncOutlined />} loading={syncing} onClick={handleSync}>
                  同步通讯录
                </Button>
              </>
            )}
          </Space>
        </Form>
      </Card>

      <Card className="mt-4" title="同步与权限状态">
        <Descriptions size="small" column={1}>
          <Descriptions.Item label="配置范围">仅用于 Livzon 助手</Descriptions.Item>
          <Descriptions.Item label="最近同步">{lastSyncText}</Descriptions.Item>
          <Descriptions.Item label="最近诊断">
            {config?.last_diagnostic_status ? (
              <Space>
                <StatusBadge tone={DIAGNOSTIC_STATUS[config.last_diagnostic_status as keyof typeof DIAGNOSTIC_STATUS]?.tone ?? 'neutral'}>
                  {DIAGNOSTIC_STATUS[config.last_diagnostic_status as keyof typeof DIAGNOSTIC_STATUS]?.label ?? config.last_diagnostic_status}
                </StatusBadge>
                <span>{config.last_diagnostic_message}</span>
              </Space>
            ) : (
              '尚未诊断'
            )}
          </Descriptions.Item>
        </Descriptions>

        {diagnostic && (
          <div className="mt-4">
            <Alert
              className="mb-3"
              type={diagnostic.status === 'ok' ? 'success' : diagnostic.status}
              showIcon
              title={diagnostic.message}
              description={`部门 ${diagnostic.department_count || 0} 个，抽样用户 ${diagnostic.sample_user_count || 0} 名。`}
            />
            <List<DiagnosticStep>
              dataSource={(diagnostic.steps || []) as DiagnosticStep[]}
              renderItem={(item: DiagnosticStep) => (
                <List.Item>
                  <List.Item.Meta
                    title={
                      <Space>
                        <StatusBadge tone={DIAGNOSTIC_STATUS[item.status as keyof typeof DIAGNOSTIC_STATUS]?.tone ?? 'neutral'}>
                          {DIAGNOSTIC_STATUS[item.status as keyof typeof DIAGNOSTIC_STATUS]?.label ?? item.status}
                        </StatusBadge>
                        <span className="font-medium text-[var(--color-charcoal)]">{item.name}</span>
                      </Space>
                    }
                    description={
                      <div>
                        <div>{item.message}</div>
                        {item.suggestion && (
                          <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                            {item.suggestion}
                          </span>
                        )}
                      </div>
                    }
                  />
                </List.Item>
              )}
            />
          </div>
        )}
      </Card>
    </div>
  )
}
