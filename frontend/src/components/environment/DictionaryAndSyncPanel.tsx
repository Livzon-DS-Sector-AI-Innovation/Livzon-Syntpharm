'use client'

import { useState } from 'react'
import { Alert, Button, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { PlusOutlined, SyncOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import {
  createDictionaryAliasAction,
  deleteDictionaryAliasAction,
  triggerWasteSyncAction,
  updateDictionaryAliasAction,
} from '@/actions/environment'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import DepartmentTreeSelect, { type PickedDepartment } from '@/components/common/DepartmentTreeSelect'
import { SectionCard, StatCard, StatRow, StatusBadge } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import { fetchDictionaryAliases, fetchWasteSyncStatus } from '@/lib/api/client/environment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { EnvDictType, EnvDictionaryAliasItem, EnvWasteSyncTriggerResultData } from '@/types/environment'
import { DICT_TYPE_LABEL, DICT_TYPE_OPTIONS } from './constants'

interface AliasFormValues {
  dict_type: EnvDictType
  alias_name: string
  standard_name: string
  standard_code?: string
  is_active: boolean
  remark?: string
}

interface DictionaryAndSyncPanelProps {
  embedded?: boolean
  defaultDictType?: EnvDictType
  showSyncCard?: boolean
}

export default function DictionaryAndSyncPanel({
  defaultDictType,
  showSyncCard = true,
}: DictionaryAndSyncPanelProps) {
  const { message } = useAppError()
  const { can } = usePermission()
  const refresh = useListRefresh()
  const [form] = Form.useForm<AliasFormValues>()

  const canWriteDict = can(PERM.envDictWrite)
  const canSyncWaste = can(PERM.envWasteSync)

  const [dictType, setDictType] = useState<string | undefined>(defaultDictType)
  const [keyword, setKeyword] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<EnvDictionaryAliasItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [deptIdSnapshot, setDeptIdSnapshot] = useState<string | null>(null)
  const [deptLabelSnapshot, setDeptLabelSnapshot] = useState<string | null>(null)

  const dictQuery = useQuery({
    queryKey: queryKeys.envDictionaries(`${dictType ?? 'all'}:${keyword}`),
    queryFn: () => fetchDictionaryAliases(dictType, keyword.trim() || undefined),
  })

  const syncQuery = useQuery({
    queryKey: queryKeys.envWasteSyncStatus,
    queryFn: fetchWasteSyncStatus,
    enabled: showSyncCard,
  })

  const watchedDictType = Form.useWatch('dict_type', form)

  const openCreate = () => {
    setEditing(null)
    setDeptIdSnapshot(null)
    setDeptLabelSnapshot(null)
    form.setFieldsValue({
      dict_type: (dictType as EnvDictType) || 'waste_name',
      alias_name: '',
      standard_name: '',
      standard_code: '',
      is_active: true,
      remark: '',
    })
    setModalOpen(true)
  }

  const openEdit = (row: EnvDictionaryAliasItem) => {
    setEditing(row)
    setDeptIdSnapshot(null)
    setDeptLabelSnapshot(row.standard_name)
    form.setFieldsValue({
      dict_type: row.dict_type as EnvDictType,
      alias_name: row.alias_name,
      standard_name: row.standard_name,
      standard_code: row.standard_code ?? '',
      is_active: row.is_active,
      remark: row.remark ?? '',
    })
    setModalOpen(true)
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      if (editing) {
        await updateDictionaryAliasAction(editing.id, {
          alias_name: values.alias_name.trim(),
          standard_name: values.standard_name.trim(),
          standard_code: values.standard_code?.trim() || null,
          is_active: values.is_active,
          remark: values.remark?.trim() || null,
        })
        message.success('已更新映射')
      } else {
        await createDictionaryAliasAction({
          dict_type: values.dict_type,
          alias_name: values.alias_name.trim(),
          standard_name: values.standard_name.trim(),
          standard_code: values.standard_code?.trim() || null,
          is_active: values.is_active,
          remark: values.remark?.trim() || null,
        })
        message.success('已添加映射')
      }
      setModalOpen(false)
      await refresh([queryKeys.envDictionaries()])
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteDictionaryAliasAction(id)
      message.success('已删除映射')
      await refresh([queryKeys.envDictionaries()])
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除失败')
    }
  }

  const handleSync = async () => {
    setSyncing(true)
    try {
      const res = (await triggerWasteSyncAction()) as { data?: EnvWasteSyncTriggerResultData }
      const d = res?.data
      if (d?.errors && d.errors.length > 0) {
        message.warning(`同步完成但有告警：${d.errors.join('；')}`)
      } else {
        message.success(
          `同步完成：扫描群消息 ${d?.messages_scanned ?? 0} 条，新增 ${d?.messages_created ?? 0} 条，回拉 ${d?.bitable_pulled ?? 0} 条，回推 ${d?.bitable_pushed ?? 0} 条`,
        )
      }
      await refresh([queryKeys.envWasteSyncStatus, queryKeys.envWasteRecords(), queryKeys.envOverview])
    } catch (err) {
      message.error(err instanceof Error ? err.message : '触发同步失败')
    } finally {
      setSyncing(false)
    }
  }

  const syncData = syncQuery.data

  return (
    <div className="space-y-4">
      {showSyncCard && (
        <SectionCard
          title="危废飞书群与多维表格同步状态"
          extra={
            canSyncWaste && (
              <Button icon={<SyncOutlined />} loading={syncing} onClick={handleSync}>
                立即对账同步
              </Button>
            )
          }
        >
          {syncData && !syncData.feishu_configured && (
            <Alert
              type="info"
              showIcon
              className="mb-3"
              message="环保模块飞书应用凭证尚未配置（环境变量 FEISHU__ENVIRONMENT__*），当前可正常使用平台台账与手工录入，配置凭证后自动开启群消息采集与多维表格双向同步。"
            />
          )}
          <StatRow>
            <StatCard
              label="WS 长连接"
              value={syncData?.ws_connected ? '已连接' : '未连接'}
              tone={syncData?.ws_connected ? 'success' : 'default'}
              hint={syncData?.ws_enabled ? '已开启 WS' : 'WS 未开启'}
            />
            <StatCard
              label="待推送多维表"
              value={syncData?.pending_push_count ?? 0}
              tone={(syncData?.pending_push_count ?? 0) > 0 ? 'warning' : 'success'}
            />
            <StatCard
              label="同步失败"
              value={syncData?.failed_sync_count ?? 0}
              tone={(syncData?.failed_sync_count ?? 0) > 0 ? 'error' : 'success'}
            />
            <StatCard
              label="多维表已删·待核查"
              value={syncData?.deleted_review_count ?? 0}
              tone={(syncData?.deleted_review_count ?? 0) > 0 ? 'error' : 'success'}
            />
          </StatRow>
        </SectionCard>
      )}

      <SectionCard
        title="环保标准名称与简称对照表"
        extra={
          <Space wrap>
            <Select
              allowClear
              className="w-40"
              placeholder="全部字典类型"
              value={dictType}
              onChange={(v) => setDictType(v)}
              options={[...DICT_TYPE_OPTIONS]}
            />
            <Input.Search
              allowClear
              className="w-48"
              placeholder="搜索简称或标准名"
              onSearch={setKeyword}
            />
            {canWriteDict && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                新增映射
              </Button>
            )}
          </Space>
        }
      >
        {dictQuery.isError ? (
          <DataUnavailable error={dictQuery.error} onRetry={() => dictQuery.refetch()} />
        ) : (
          <Table<EnvDictionaryAliasItem>
            rowKey="id"
            size="small"
            loading={dictQuery.isLoading}
            dataSource={dictQuery.data?.items ?? []}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            columns={[
              {
                title: '字典类型',
                dataIndex: 'dict_type',
                width: 140,
                render: (v) => DICT_TYPE_LABEL[String(v)] ?? String(v),
              },
              { title: '简称 / 别名', dataIndex: 'alias_name', width: 160 },
              { title: '标准名称', dataIndex: 'standard_name', width: 180 },
              { title: '标准编码（车间编码/危废代码）', dataIndex: 'standard_code', width: 180, render: (v) => v || '-' },
              {
                title: '状态',
                dataIndex: 'is_active',
                width: 90,
                render: (active: boolean) =>
                  active ? <StatusBadge tone="success">启用</StatusBadge> : <StatusBadge tone="neutral">停用</StatusBadge>,
              },
              { title: '备注', dataIndex: 'remark', render: (v) => v || '-' },
              ...(canWriteDict
                ? [
                    {
                      title: '操作',
                      width: 120,
                      render: (_v: unknown, row: EnvDictionaryAliasItem) => (
                        <Space size={4}>
                          <Button type="link" size="small" onClick={() => openEdit(row)}>
                            编辑
                          </Button>
                          <Popconfirm title="确认删除该映射条目？" onConfirm={() => handleDelete(row.id)}>
                            <Button type="link" size="small" danger>
                              删除
                            </Button>
                          </Popconfirm>
                        </Space>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </SectionCard>

      <Modal
        open={modalOpen}
        title={editing ? '编辑简称映射' : '新增简称映射'}
        confirmLoading={saving}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item name="dict_type" label="字典类型" rules={[{ required: true }]}>
            <Select disabled={Boolean(editing)} options={[...DICT_TYPE_OPTIONS]} />
          </Form.Item>
          <Form.Item name="alias_name" label="简称 / 别名" rules={[{ required: true, message: '请输入简称/别名' }]}>
            <Input placeholder="例如：废炭 / 一车间 / NMHC / DA001排气筒" />
          </Form.Item>
          {watchedDictType === 'workshop' && (
            <Form.Item label="快速关联 HR 车间部门">
              <DepartmentTreeSelect
                value={deptIdSnapshot}
                label={deptLabelSnapshot}
                placeholder="选择车间后自动回填标准名称与部门编码"
                onChange={(id: string | null) => setDeptIdSnapshot(id)}
                onSelect={(picked: PickedDepartment | null) => {
                  if (picked) {
                    setDeptLabelSnapshot(picked.name)
                    form.setFieldsValue({
                      standard_name: picked.name,
                      standard_code: picked.code,
                    })
                  }
                }}
              />
            </Form.Item>
          )}
          <Form.Item name="standard_name" label="标准名称" rules={[{ required: true, message: '请输入标准名称' }]}>
            <Input placeholder="例如：废活性炭 / 合成一车间 / 非甲烷总烃" />
          </Form.Item>
          <Form.Item name="standard_code" label="标准编码（车间请填 HR 部门编码）">
            <Input placeholder="可选；车间映射用于数据权限范围隔离" />
          </Form.Item>
          <Form.Item name="is_active" label="是否启用" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
