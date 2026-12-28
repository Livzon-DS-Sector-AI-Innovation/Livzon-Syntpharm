'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  RadarChartOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import {
  createLLMConfig,
  deleteLLMConfig,
  getLLMConfigReferences,
  getLLMConfigs,
  probeLLMModels,
  updateLLMConfig,
} from '@/actions/settings'
import { useAppError } from '@/components/common/AppErrorProvider'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataTable, FieldHint, StatusBadge, type DataTableColumn } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import { formatError } from '@/lib/errors'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { LLMConfig, LLMConfigReferenceItem } from '@/types/settings'

const { TextArea } = Input
const { Text } = Typography

const CONFIG_TYPE_OPTIONS = [
  { value: 'text', label: '文本模型' },
  { value: 'vision', label: '视觉模型' },
]

interface LLMConfigClientProps {
  embedded?: boolean
}

interface ProbeDialogState {
  config: LLMConfig
  probedModels: string[]
  selectedModels: string[]
}

interface DeleteDialogState {
  config: LLMConfig
  references: LLMConfigReferenceItem[]
}

function normalizeModelList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    const val = String(item ?? '').trim()
    if (val && !seen.has(val)) {
      seen.add(val)
      result.push(val)
    }
  }
  return result
}

export default function LLMConfigClient({ embedded = false }: LLMConfigClientProps) {
  const { message } = useAppError()
  const invalidateKeys = useListRefresh()

  // 权限：LLM 配置写操作由 platform:llm-config:manage 控制
  const { can, loading: permissionLoading } = usePermission()
  const canManage = !permissionLoading && can(PERM.llmConfigManage)

  const router = useRouter()
  const [modalOpen, setModalOpen] = useState(false)
  const [editingConfig, setEditingConfig] = useState<LLMConfig | null>(null)
  const [saving, setSaving] = useState(false)
  const [probingId, setProbingId] = useState<string | null>(null)
  const [probeDialog, setProbeDialog] = useState<ProbeDialogState | null>(null)
  const [savingProbe, setSavingProbe] = useState(false)
  const [checkingDeleteId, setCheckingDeleteId] = useState<string | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [form] = Form.useForm()

  const { data: configs = [], isLoading: loading } = useQuery({
    queryKey: queryKeys.llmConfigs,
    queryFn: async () => {
      const res = await getLLMConfigs()
      return res.data || []
    },
  })

  const refresh = () => invalidateKeys([queryKeys.llmConfigs])

  const handleCreate = () => {
    setEditingConfig(null)
    form.resetFields()
    form.setFieldsValue({
      config_type: 'text',
      available_models: [],
      temperature: 0.1,
      timeout_seconds: 120,
    })
    setModalOpen(true)
  }

  const handleEdit = (record: LLMConfig) => {
    setEditingConfig(record)
    form.setFieldsValue({
      config_name: record.config_name,
      config_type: record.config_type,
      api_base_url: record.api_base_url,
      api_key: '',
      available_models: record.available_models ?? [],
      temperature: record.temperature,
      timeout_seconds: record.timeout_seconds,
      notes: record.notes,
    })
    setModalOpen(true)
  }

  const handleSave = async () => {
    try {
      const values = await form.validateFields()
      const models = normalizeModelList(values.available_models)
      setSaving(true)
      if (editingConfig) {
        const updatePayload: Record<string, unknown> = {
          config_name: values.config_name,
          config_type: values.config_type,
          api_base_url: values.api_base_url,
          available_models: models,
          model_name: models[0] ?? '',
          temperature: values.temperature,
          timeout_seconds: values.timeout_seconds,
          notes: values.notes ?? null,
        }
        if (values.api_key && String(values.api_key).trim()) {
          updatePayload.api_key = String(values.api_key).trim()
        }
        await updateLLMConfig(editingConfig.id, updatePayload)
        message.success('更新成功')
      } else {
        await createLLMConfig({
          config_name: values.config_name,
          config_type: values.config_type,
          api_base_url: values.api_base_url,
          api_key: String(values.api_key).trim(),
          available_models: models,
          model_name: models[0] ?? '',
          temperature: values.temperature ?? 0.1,
          timeout_seconds: values.timeout_seconds ?? 120,
          notes: values.notes ?? null,
        })
        message.success('创建成功')
      }
      setModalOpen(false)
      await refresh()
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleProbeModels = async (record: LLMConfig) => {
    setProbingId(record.id)
    try {
      const res = await probeLLMModels(record.id)
      const models = res.data?.models ?? []
      if (models.length === 0) {
        message.warning('该接口未返回模型列表，请手动编辑模型清单')
        return
      }
      const existing = new Set(record.available_models ?? [])
      const initialSelected =
        existing.size > 0
          ? models.filter((m) => existing.has(m))
          : models.slice(0, Math.min(models.length, 10))
      setProbeDialog({
        config: record,
        probedModels: models,
        selectedModels: initialSelected.length > 0 ? initialSelected : [models[0]],
      })
    } catch (error) {
      message.error(formatError(error, '探测模型失败，请检查地址与 API 密钥'))
    } finally {
      setProbingId(null)
    }
  }

  const handleApplyProbedModels = async () => {
    if (!probeDialog) return
    const merged = normalizeModelList([
      ...(probeDialog.config.available_models ?? []),
      ...probeDialog.selectedModels,
    ])
    setSavingProbe(true)
    try {
      await updateLLMConfig(probeDialog.config.id, {
        available_models: merged,
        model_name: merged[0] ?? '',
      })
      message.success(`已更新「${probeDialog.config.config_name}」可用模型清单（共 ${merged.length} 个）`)
      setProbeDialog(null)
      await refresh()
    } catch (error) {
      message.error(formatError(error, '保存探测结果失败'))
    } finally {
      setSavingProbe(false)
    }
  }

  const handleRequestDelete = async (record: LLMConfig) => {
    setCheckingDeleteId(record.id)
    try {
      const res = await getLLMConfigReferences(record.id)
      setDeleteDialog({
        config: record,
        references: res.data?.references ?? [],
      })
    } catch (error) {
      message.error(formatError(error, '查询配置引用失败'))
    } finally {
      setCheckingDeleteId(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteDialog) return
    setDeleting(true)
    try {
      await deleteLLMConfig(deleteDialog.config.id)
      message.success('删除成功')
      setDeleteDialog(null)
      await refresh()
    } catch (error) {
      message.error(formatError(error, '删除失败'))
    } finally {
      setDeleting(false)
    }
  }

  const columns: DataTableColumn<LLMConfig>[] = [
    {
      title: '配置名称',
      dataIndex: 'config_name',
      key: 'config_name',
      width: 180,
      render: (name: string) => <span className="font-medium text-[var(--color-charcoal)]">{name}</span>,
    },
    {
      title: '类型',
      dataIndex: 'config_type',
      key: 'config_type',
      width: 100,
      render: (type: string) => {
        const opt = CONFIG_TYPE_OPTIONS.find((o) => o.value === type)
        return <Tag color={type === 'text' ? 'blue' : 'purple'}>{opt?.label || type}</Tag>
      },
    },
    {
      title: 'API 地址',
      dataIndex: 'api_base_url',
      key: 'api_base_url',
      ellipsis: true,
      width: 240,
    },
    {
      title: 'API 密钥',
      dataIndex: 'api_key_masked',
      key: 'api_key_masked',
      width: 150,
      render: (masked: string) =>
        masked.includes('密钥异常') ? (
          <StatusBadge tone="error">{masked}</StatusBadge>
        ) : (
          <Text code className="text-[length:var(--fs-caption)]">
            {masked || '****'}
          </Text>
        ),
    },
    {
      title: '可用模型',
      dataIndex: 'available_models',
      key: 'available_models',
      width: 260,
      render: (models: string[] | undefined) => {
        const list = models ?? []
        if (list.length === 0) {
          return <StatusBadge tone="warning">未配置模型</StatusBadge>
        }
        return (
          <Space size={[4, 4]} wrap>
            {list.slice(0, 4).map((model) => (
              <Tag key={model} color="geekblue" className="mr-0">
                {model}
              </Tag>
            ))}
            {list.length > 4 && (
              <Tooltip title={list.join('、')}>
                <Tag className="mr-0">+{list.length - 4}</Tag>
              </Tooltip>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Temperature',
      dataIndex: 'temperature',
      key: 'temperature',
      width: 110,
      align: 'right' as const,
      render: (value: number) => <span className="tabular-nums">{value}</span>,
    },
    {
      title: '超时(秒)',
      dataIndex: 'timeout_seconds',
      key: 'timeout_seconds',
      width: 96,
      align: 'right' as const,
      render: (value: number) => <span className="tabular-nums">{value}</span>,
    },
    {
      title: '最近修改人',
      dataIndex: 'updated_by_name',
      key: 'updated_by_name',
      width: 130,
      render: (name: string | null | undefined) =>
        name ? <UserLabel name={name} /> : <Text type="secondary">—</Text>,
    },
    ...(canManage
      ? [
          {
            title: '操作',
            key: 'actions',
            width: 180,
            fixed: 'right' as const,
            render: (_: unknown, record: LLMConfig) => (
              <Space size={4}>
                <Tooltip title="探测该已保存配置支持的模型列表">
                  <Button
                    type="link"
                    size="small"
                    icon={<RadarChartOutlined />}
                    loading={probingId === record.id}
                    onClick={() => void handleProbeModels(record)}
                  >
                    探测模型
                  </Button>
                </Tooltip>
                <Tooltip title="编辑">
                  <Button
                    type="link"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => handleEdit(record)}
                  />
                </Tooltip>
                <Tooltip title="删除">
                  <Button
                    type="link"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    loading={checkingDeleteId === record.id}
                    onClick={() => void handleRequestDelete(record)}
                  />
                </Tooltip>
              </Space>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className={embedded ? '' : 'p-6'}>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="m-0 text-[length:var(--fs-title)] font-semibold text-[var(--color-charcoal)]">
            <SettingOutlined className="mr-2" />
            LLM 模型配置目录
          </h2>
          <FieldHint className="m-0 mt-1">
            在此集中维护多套供应商连接与可用模型清单；各业务模块在各自「模块配置」中按功能显式选择所需模型。
          </FieldHint>
        </div>
        {!embedded && (
          <Button icon={<ArrowLeftOutlined />} onClick={() => router.back()} className="shrink-0">
            返回
          </Button>
        )}
      </div>

      <DataTable<LLMConfig>
        tableId="settings-llm-configs"
        columns={columns}
        dataSource={configs}
        rowKey="id"
        loading={loading}
        pagination={false}
        scroll={{ x: 1260 }}
        toolbarExtra={
          canManage ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
              新建配置
            </Button>
          ) : null
        }
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="还没有 LLM 模型配置，先新建一条再供各业务模块选择使用"
            />
          ),
        }}
      />

      {/* 新建 / 编辑配置 */}
      <Modal
        title={editingConfig ? '编辑 LLM 配置' : '新建 LLM 配置'}
        open={modalOpen}
        onOk={() => void handleSave()}
        onCancel={() => setModalOpen(false)}
        confirmLoading={saving}
        width="min(640px, calc(100vw - 24px))"
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item
            name="config_name"
            label="配置名称"
            rules={[{ required: true, message: '请输入配置名称' }]}
          >
            <Input placeholder="例如：DeepSeek 生产网关 / 视觉模型供应商" />
          </Form.Item>

          <Form.Item
            name="config_type"
            label="配置类型"
            rules={[{ required: true, message: '请选择配置类型' }]}
          >
            <Select options={CONFIG_TYPE_OPTIONS} placeholder="选择配置类型" />
          </Form.Item>

          <Form.Item
            name="api_base_url"
            label="API 基础 URL"
            rules={[{ required: true, message: '请输入 API 地址' }]}
          >
            <Input placeholder="https://api.openai.com/v1" />
          </Form.Item>

          <Form.Item
            name="api_key"
            label="API 密钥"
            rules={[{ required: !editingConfig, message: '请输入 API 密钥' }]}
            extra={editingConfig ? '留空则不修改已加密保存的密钥' : '保存后加密落库，列表仅展示掩码'}
          >
            <Input.Password placeholder="sk-..." autoComplete="new-password" />
          </Form.Item>

          <Form.Item
            name="available_models"
            label="可用模型清单"
            extra="输入模型名按回车添加，支持多个；也可先保存后在列表点击「探测模型」自动拉取。"
          >
            <Select
              mode="tags"
              tokenSeparators={[',', '\n']}
              placeholder="例如：gpt-4o、deepseek-chat、qwen-vl-max"
              open={false}
            />
          </Form.Item>

          <Space size="large" wrap>
            <Form.Item name="temperature" label="Temperature（统一生效）">
              <InputNumber min={0} max={2} step={0.1} style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="timeout_seconds" label="超时（秒）">
              <InputNumber min={10} max={600} style={{ width: 140 }} />
            </Form.Item>
          </Space>

          <Form.Item name="notes" label="备注">
            <TextArea rows={2} placeholder="供应商说明、配额或适用场景" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 探测模型选择弹窗（仅针对已保存配置） */}
      <Modal
        title={probeDialog ? `探测到 ${probeDialog.probedModels.length} 个模型 · ${probeDialog.config.config_name}` : '探测模型'}
        open={Boolean(probeDialog)}
        onOk={() => void handleApplyProbedModels()}
        onCancel={() => setProbeDialog(null)}
        confirmLoading={savingProbe}
        okText="加入可用模型清单"
        cancelText="取消"
        width="min(640px, calc(100vw - 24px))"
      >
        {probeDialog && (
          <>
            <Alert
              type="info"
              showIcon
              className="mb-3"
              title="勾选要向业务模块开放的模型"
              description="勾选的模型将与该配置当前已保存的可用模型合并保存；业务模块只能从开放清单中选择。"
            />
            <div className="mb-2 flex items-center gap-2">
              <Button
                size="small"
                onClick={() =>
                  setProbeDialog((prev) =>
                    prev ? { ...prev, selectedModels: [...prev.probedModels] } : null,
                  )
                }
              >
                全选
              </Button>
              <Button
                size="small"
                onClick={() =>
                  setProbeDialog((prev) => (prev ? { ...prev, selectedModels: [] } : null))
                }
              >
                清空勾选
              </Button>
              <Text type="secondary" className="text-[length:var(--fs-caption)]">
                已勾选 {probeDialog.selectedModels.length} / {probeDialog.probedModels.length}
              </Text>
            </div>
            <div className="max-h-[45vh] overflow-auto rounded border border-[var(--color-hairline-soft)] p-3">
              <Checkbox.Group
                value={probeDialog.selectedModels}
                onChange={(vals) =>
                  setProbeDialog((prev) =>
                    prev ? { ...prev, selectedModels: vals.map(String) } : null,
                  )
                }
                className="flex flex-col gap-2"
              >
                {probeDialog.probedModels.map((model) => (
                  <Checkbox key={model} value={model}>
                    <Text code>{model}</Text>
                  </Checkbox>
                ))}
              </Checkbox.Group>
            </div>
          </>
        )}
      </Modal>

      {/* 删除前影响面确认弹窗 */}
      <Modal
        title={deleteDialog ? `确认删除「${deleteDialog.config.config_name}」？` : '确认删除'}
        open={Boolean(deleteDialog)}
        onOk={() => void handleConfirmDelete()}
        onCancel={() => setDeleteDialog(null)}
        confirmLoading={deleting}
        okText="确认删除"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        width="min(600px, calc(100vw - 24px))"
      >
        {deleteDialog &&
          (deleteDialog.references.length > 0 ? (
            <>
              <Alert
                type="warning"
                showIcon
                className="mb-3"
                title={`当前有 ${deleteDialog.references.length} 处业务配置正在引用此供应商`}
                description="删除后，以下功能在调用 AI 时将立即返回「所选模型不可用」，直到对应模块管理员重新选择其他模型。"
              />
              <ul className="max-h-[36vh] space-y-1.5 overflow-auto pl-5 text-[length:var(--fs-body)]">
                {deleteDialog.references.map((ref) => (
                  <li key={`${ref.module_code}:${ref.setting_key}`}>
                    <span className="font-medium">{ref.module_name}</span> · {ref.feature_label}
                    {ref.model_name ? (
                      <Tag className="ml-2 mr-0" color="geekblue">
                        {ref.model_name}
                      </Tag>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Text>当前没有任何业务模块或项目引用此配置，删除后不会影响现有 AI 功能。</Text>
          ))}
      </Modal>
    </div>
  )
}
