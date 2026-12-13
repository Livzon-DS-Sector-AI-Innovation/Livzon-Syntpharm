'use client'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'

import { useState, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query/keys'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import {
  Card,
  Form,
  Input,
  InputNumber,
  Switch,
  Button,
  Space,
  Tag,
  Divider,
  Typography,
  Row,
  Col,
  Alert,
  Spin,
} from 'antd'
import {
  BellOutlined,
  SendOutlined,
  SaveOutlined,
  SyncOutlined,
  ClockCircleOutlined,
  SettingOutlined,
  EyeOutlined,
  RobotOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons'
import { saveReagentReminderConfig, triggerReagentReminderCheck, setReagentItemReminder } from '@/actions/quality-reagent'
import { fetchReagentLowStock, fetchReagentReminderConfig } from '@/lib/api/client/quality'
import { useIsMobile } from '@/hooks/useMediaQuery'
import type { components } from '@/types/generated/schema'

const { Title: _Title, Text } = Typography


/** 低库存项：直接使用生成的 OpenAPI 契约（quality.reagent-reminder），不手工维护字段子集。 */
type LowStockItem = components['schemas']['LowStockItem']

export default function ReagentReminderPage({ embedded = false }: { embedded?: boolean }) {
  const { message } = useAppError()
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [settingItem, setSettingItem] = useState<string | null>(null)
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()

  // 加载配置
  const { data: configData, isLoading: loading } = useQuery({
    queryKey: queryKeys.reagentReminderConfig,
    queryFn: fetchReagentReminderConfig,
  })

  useEffect(() => {
    if (configData) {
      form.setFieldsValue({
        feishu_app_id: configData.feishu_app_id,
        feishu_app_secret: configData.feishu_app_secret,
        feishu_chat_id: configData.feishu_chat_id,
        low_stock_threshold: configData.low_stock_threshold,
        is_enabled: configData.is_enabled,
      })
    }
  }, [configData, form])

  // 加载库存不足列表：阈值参与 key，配置变化后自动按新阈值重取，避免首屏用默认值误取
  const lowStockThreshold = configData?.low_stock_threshold ?? 2
  const { data: lowStockList = [], isLoading: lowStockLoading, refetch: refetchLowStock } = useQuery({
    queryKey: [...queryKeys.reagentLowStock, lowStockThreshold],
    queryFn: () => fetchReagentLowStock(lowStockThreshold),
    enabled: configData != null,
  })

  // 保存配置
  const handleSave = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const data = await saveReagentReminderConfig(values)
      if (data.code === 200) {
        queryClient.invalidateQueries({ queryKey: queryKeys.reagentReminderConfig })
        queryClient.invalidateQueries({ queryKey: queryKeys.reagentLowStock })
        message.success('保存成功')
      } else {
        message.error(formatError({ message: data.message }, '保存失败'))
      }
    } catch (_error) {
      message.error('保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleCheck = async () => {
    setChecking(true)
    try {
      await handleSave()
      const data = await triggerReagentReminderCheck()
      if (data.code === 200) {
        message.success(data.message || '检查完成')
        refetchLowStock()
      } else {
        message.error(formatError({ message: data.message }, '检查失败'))
      }
    } catch (_error) {
      message.error('检查失败')
    } finally {
      setChecking(false)
    }
  }

  const handleSetItemReminder = async (reagentName: string, isEnabled: boolean) => {
    setSettingItem(reagentName)
    try {
      const data = await setReagentItemReminder(reagentName, isEnabled)
      if (data.code === 200) {
        message.success(isEnabled ? '已开启提醒' : '已关闭提醒')
        queryClient.invalidateQueries({ queryKey: queryKeys.reagentLowStock })
      } else {
        message.error(formatError({ message: data.message }, '设置失败'))
      }
    } catch (_error) {
      message.error('设置失败')
    } finally {
      setSettingItem(null)
    }
  }



  const columns: DataTableColumn<LowStockItem>[] = [
    { title: '试剂名称', dataIndex: 'reagent_name', key: 'reagent_name', ellipsis: true },
    { title: '数量', dataIndex: 'count', key: 'count', width: 80, align: 'right' as const, mono: true },
    { title: '状态', dataIndex: 'statuses', key: 'statuses', render: (v: string) => <StatusBadge tone="warning">{v}</StatusBadge> },
    { title: '单位', dataIndex: 'units', key: 'units', width: 80 },
    {
      title: '提醒开关',
      dataIndex: 'is_enabled',
      key: 'is_enabled',
      width: 100,
      render: (isEnabled: boolean, record: LowStockItem) => (
        <Switch
          checked={isEnabled !== false}
          loading={settingItem === record.reagent_name}
          onChange={(checked) => handleSetItemReminder(record.reagent_name, checked)}
          checkedChildren="开"
          unCheckedChildren="关"
        />
      )
    },
  ]

  return (
    <div className="reminder-page" style={embedded ? { padding: 0 } : undefined}>
      {/* 页面标题：嵌入「模块配置」页签时由外层页头承担，不再重复 */}
      {embedded ? null : (
        <div className="reminder-header">
          <BellOutlined className="reminder-icon" />
          <div>
            <h1>试剂库存提醒</h1>
            <p>飞书机器人自动提醒配置</p>
          </div>
        </div>
      )}

      <Spin spinning={loading}>
        <Row gutter={[20, 20]}>
          {/* 配置区 */}
          <Col xs={24} lg={12}>
            <Card className="reminder-card settings-region-card" styles={{ body: { padding: isMobile ? 16 : 20 } }}>
              <div className="card-title-area">
                <SettingOutlined className="card-icon" />
                <span>提醒配置</span>
              </div>

              <Alert
                type="info"
                icon={<ClockCircleOutlined />}
                title="自动提醒：每天早上 8:30 自动检查库存并发送飞书提醒"
                className="reminder-alert"
              />

              <Form form={form} layout="vertical">
                <div className="settings-subregion-head">飞书机器人配置</div>

                <Form.Item name="feishu_app_id" label="App ID" rules={[{ required: true }]}>
                  <Input placeholder="请输入飞书应用的 App ID" />
                </Form.Item>

                <Form.Item name="feishu_app_secret" label="App Secret" rules={[{ required: true }]}>
                  <Input.Password placeholder="请输入飞书应用的 App Secret" />
                </Form.Item>

                <Form.Item
                  name="feishu_chat_id"
                  label="群 ID"
                  rules={[{ required: true }]}
                  extra={<Text type="secondary" style={{ fontSize: 12 }}>在飞书群设置中获取群机器人，将机器人加入群后获取群 ID</Text>}
                >
                  <Input placeholder="请输入飞书群 ID" />
                </Form.Item>

                <div className="settings-subregion-head">提醒规则</div>

                <Form.Item
                  name="low_stock_threshold"
                  label="库存不足阈值"
                  extra={<Text type="secondary" style={{ fontSize: 12 }}>当相同名称的试剂数量低于此值时，将发送提醒</Text>}
                >
                  <InputNumber min={1} max={100} style={{ width: '100%' }} />
                </Form.Item>

                <Form.Item name="is_enabled" label="启用提醒" valuePropName="checked">
                  <Switch checkedChildren="开启" unCheckedChildren="关闭" />
                </Form.Item>

                <Divider />

                <Space style={{ width: '100%', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
                  <Button type="primary" icon={<SaveOutlined />} onClick={handleSave} loading={saving}>
                    保存配置
                  </Button>
                  <Button icon={<SendOutlined />} onClick={handleCheck} loading={checking}>
                    手动发送提醒
                  </Button>
                </Space>
              </Form>
            </Card>
          </Col>

          {/* 预览区 */}
          <Col xs={24} lg={12}>
            <Card
              className="reminder-card settings-region-card"
              styles={{ body: { padding: isMobile ? 16 : 20 } }}
              title={
                <div className="card-title-area">
                  <EyeOutlined className="card-icon" />
                  <span>库存不足预览</span>
                  {lowStockList.length > 0 && <Tag color="orange">{lowStockList.length}</Tag>}
                </div>
              }
            >
              <div className="mb-3 flex items-center justify-end">
                <Button size="small" icon={<SyncOutlined spin={lowStockLoading} />} onClick={() => refetchLowStock()}>
                  刷新
                </Button>
              </div>
              <DataTable<LowStockItem>
                tableId="module-settings-reagent-low-stock"
                showTools={false}
                columns={columns}
                dataSource={lowStockList}
                rowKey="reagent_name"
                loading={lowStockLoading}
                pagination={false}
                scroll={{ x: isMobile ? 400 : undefined }}
              />
              {lowStockList.length === 0 && !lowStockLoading && (
                <div className="empty-reminder">
                  <RobotOutlined style={{ fontSize: 40, color: 'var(--sem-success)' }} />
                  <Text type="secondary">所有试剂库存充足，暂无提醒项</Text>
                </div>
              )}
              <div className="reminder-tip">
                <InfoCircleOutlined style={{ color: 'var(--sem-neutral)' }} />
                <span>关闭单个试剂的提醒开关后，该试剂将不会收到库存不足提醒</span>
              </div>
            </Card>
          </Col>
        </Row>
      </Spin>

      {/* 页面样式 */}
      <style jsx>{`
        .reminder-page {
          padding: 12px;
          min-height: 100%;
        }

        @media (min-width: 768px) {
          .reminder-page {
            padding: 24px;
          }
        }

        .reminder-header {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 16px;
        }

        @media (min-width: 768px) {
          .reminder-header {
            margin-bottom: 24px;
          }
        }

        .reminder-icon {
          font-size: 28px;
          color: var(--sem-warning);
        }

        @media (min-width: 768px) {
          .reminder-icon {
            font-size: 36px;
          }
        }

        .reminder-header h1 {
          font-size: 20px;
          font-weight: 700;
          margin: 0;
          color: var(--text-primary);
        }

        @media (min-width: 768px) {
          .reminder-header h1 {
            font-size: 24px;
          }
        }

        .reminder-header p {
          font-size: 13px;
          color: var(--text-secondary);
          margin: 2px 0 0 0;
        }

        .reminder-card {
          border-radius: 12px;
          border: 1px solid var(--border-subtle);
        }

        .card-title-area {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 15px;
          font-weight: 600;
        }

        @media (min-width: 768px) {
          .card-title-area {
            font-size: 16px;
          }
        }

        .card-icon {
          color: var(--brand-primary);
        }

        .reminder-alert {
          margin-bottom: 16px;
          border-radius: 8px;
        }

        .empty-reminder {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 24px;
        }

        .reminder-tip {
          display: flex;
          align-items: flex-start;
          gap: 6px;
          margin-top: 12px;
          padding: 8px 10px;
          background: var(--bg-subtle);
          border-radius: 6px;
          font-size: 12px;
          color: var(--text-secondary);
        }

        @media (min-width: 768px) {
          .reminder-tip {
            font-size: 13px;
          }
        }
      `}</style>
    </div>
  )
}