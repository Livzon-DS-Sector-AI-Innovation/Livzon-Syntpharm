'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { App, Button, Empty, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { DeleteOutlined, EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'

import { lookupCasAction } from '@/actions/research/safety-assessment'
import { createMaterialAction, deleteMaterialAction, updateMaterialAction } from '@/actions/research/safety-assessment'
import { fetchReactionSnapshot } from '@/lib/api/client/research/safety-assessment'
import {
  SA_MATERIAL_ROLE_LABELS,
  SA_MATERIAL_ROLE_OPTIONS,
  type SaMaterialInput,
  type SaMaterialRead,
  type SaMaterialRole,
} from '@/types/research/safety-assessment'

interface MaterialsPanelProps {
  reactionId: string
  materials: SaMaterialRead[]
  canCreate: boolean
  canUpdate: boolean
  canDelete: boolean
}

interface MaterialFormValues {
  role: SaMaterialRole
  name: string
  cas_number?: string
  molecular_formula?: string
  molecular_weight?: number | null
  equivalents?: number | null
  mass?: number | null
  is_limiting: boolean
  notes?: string
}

function toInput(values: MaterialFormValues): SaMaterialInput {
  return {
    role: values.role,
    name: values.name.trim(),
    cas_number: values.cas_number?.trim() || null,
    molecular_formula: values.molecular_formula?.trim() || null,
    molecular_weight: values.molecular_weight ?? null,
    equivalents: values.equivalents ?? null,
    mass: values.mass ?? null,
    is_limiting: values.is_limiting,
    notes: values.notes?.trim() || null,
  }
}

/**
 * 物料清单（对应原系统 `ReactionMaterials.vue`）。
 *
 * 本期只做手工维护；SDS 解析在「文件」页签完成，CAS 查询暂未接入，
 * 届时这张表会多出「危害分类 / SDS」两列。
 */
export function MaterialsPanel({ reactionId, materials, canCreate, canUpdate, canDelete }: MaterialsPanelProps) {
  const { message } = App.useApp()
  const [rows, setRows] = useState<SaMaterialRead[]>(materials)
  const [lookingUp, setLookingUp] = useState(false)
  const alive = useRef(true)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const missingCasCount = rows.filter((row) => !(row.cas_number ?? '').trim()).length

  /** 提交后台补 CAS，然后轮询物料表看有多少条补上了（每条物料要 2~4 次外网请求） */
  async function handleLookupCas() {
    setLookingUp(true)
    const before = rows.filter((row) => (row.cas_number ?? '').trim()).length
    try {
      const result = await lookupCasAction(reactionId)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      message.info(result.message ?? '已提交 CAS 查询')

      for (let attempt = 0; attempt < 40; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        if (!alive.current) return
        try {
          const snapshot = await fetchReactionSnapshot(reactionId)
          const after = snapshot.materials.filter((row) => (row.cas_number ?? '').trim()).length
          if (after > before) {
            setRows(snapshot.materials)
            message.success(`已补全 ${after - before} 条物料的 CAS 号`)
            return
          }
        } catch {
          // 轮询失败继续下一次
        }
      }
      message.warning('查询耗时较长，请稍后刷新页面查看结果')
    } finally {
      setLookingUp(false)
    }
  }
  const [editing, setEditing] = useState<SaMaterialRead | null>(null)
  const [pending, startTransition] = useTransition()
  const [form] = Form.useForm<MaterialFormValues>()

  function openCreate() {
    setEditing(null)
    form.setFieldsValue({
      role: 'reactant',
      name: '',
      cas_number: '',
      molecular_formula: '',
      molecular_weight: null,
      equivalents: null,
      mass: null,
      is_limiting: false,
      notes: '',
    })
    setOpen(true)
  }

  function openEdit(row: SaMaterialRead) {
    setEditing(row)
    form.setFieldsValue({
      role: row.role,
      name: row.name,
      cas_number: row.cas_number ?? '',
      molecular_formula: row.molecular_formula ?? '',
      molecular_weight: row.molecular_weight,
      equivalents: row.equivalents,
      mass: row.mass,
      is_limiting: row.is_limiting,
      notes: row.notes ?? '',
    })
    setOpen(true)
  }

  function handleSubmit(values: MaterialFormValues) {
    const input = toInput(values)
    startTransition(async () => {
      if (editing) {
        const result = await updateMaterialAction(reactionId, editing.id, input)
        if (!result.ok) {
          message.error(result.message)
          return
        }
        setRows((prev) => prev.map((row) => (row.id === editing.id ? result.data : row)))
        message.success('物料已更新')
      } else {
        const result = await createMaterialAction(reactionId, input)
        if (!result.ok) {
          message.error(result.message)
          return
        }
        setRows((prev) => [...prev, result.data])
        message.success('物料已添加')
      }
      setOpen(false)
      form.resetFields()
    })
  }

  function handleDelete(materialId: string) {
    startTransition(async () => {
      const result = await deleteMaterialAction(reactionId, materialId)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      setRows((prev) => prev.filter((row) => row.id !== materialId))
      message.success(result.message ?? '物料已删除')
    })
  }

  const columns: ColumnsType<SaMaterialRead> = [
    {
      title: '角色',
      dataIndex: 'role',
      width: 90,
      render: (value: SaMaterialRole) => <Tag>{SA_MATERIAL_ROLE_LABELS[value] ?? value}</Tag>,
    },
    { title: '名称', dataIndex: 'name', ellipsis: true },
    {
      title: 'CAS',
      dataIndex: 'cas_number',
      width: 130,
      render: (value: string | null) => value || <span style={{ color: '#C9CDD4' }}>—</span>,
    },
    {
      title: '分子式',
      dataIndex: 'molecular_formula',
      width: 120,
      render: (value: string | null) => value || <span style={{ color: '#C9CDD4' }}>—</span>,
    },
    {
      title: '分子量',
      dataIndex: 'molecular_weight',
      width: 90,
      align: 'right',
      render: (value: number | null) => (value == null ? '—' : value.toFixed(2)),
    },
    {
      title: '当量',
      dataIndex: 'equivalents',
      width: 80,
      align: 'right',
      render: (value: number | null) => (value == null ? '—' : value),
    },
    {
      title: '质量(g)',
      dataIndex: 'mass',
      width: 100,
      align: 'right',
      render: (value: number | null) => (value == null ? '—' : value),
    },
    {
      title: '限制性底物',
      dataIndex: 'is_limiting',
      width: 110,
      render: (value: boolean) => (value ? <Tag color="blue">是</Tag> : <span style={{ color: '#C9CDD4' }}>否</span>),
    },
    {
      title: '操作',
      key: 'actions',
      width: 110,
      render: (_, row) => (
        <Space size={4}>
          {canUpdate && <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} />}
          {canDelete && (
            <Popconfirm title="确定删除该物料？" okText="删除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => handleDelete(row.id)}>
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ color: '#86909C', fontSize: 12 }}>
          共 {rows.length} 条物料（其中 {missingCasCount} 条缺 CAS 号）。SDS 可在「文件」页签上传并解析。
        </div>
        <Space size={8}>
          {canUpdate && (
            <Button
              icon={<SearchOutlined />}
              onClick={handleLookupCas}
              loading={lookingUp}
              disabled={missingCasCount === 0}
            >
              补全 CAS
            </Button>
          )}
          {canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              添加物料
            </Button>
          )}
        </Space>
      </div>

      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有物料，先添加反应物与试剂" />
      ) : (
        <Table<SaMaterialRead>
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={rows}
          pagination={false}
          loading={pending}
          scroll={{ x: 1000 }}
        />
      )}

      <Modal
        title={editing ? '编辑物料' : '添加物料'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        okText="保存"
        cancelText="取消"
        confirmLoading={pending}
        destroyOnHidden
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="role" label="角色" rules={[{ required: true, message: '请选择角色' }]} style={{ width: 160 }}>
              <Select options={SA_MATERIAL_ROLE_OPTIONS} />
            </Form.Item>
            <Form.Item
              name="name"
              label="名称"
              rules={[{ required: true, message: '请输入物质名称' }, { max: 200, message: '最多 200 个字符' }]}
              style={{ flex: 1 }}
            >
              <Input placeholder="例如：乙醇" />
            </Form.Item>
          </Space>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="cas_number" label="CAS 号" style={{ width: 200 }}>
              <Input placeholder="64-17-5" />
            </Form.Item>
            <Form.Item name="molecular_formula" label="分子式" style={{ width: 160 }}>
              <Input placeholder="C2H6O" />
            </Form.Item>
            <Form.Item name="molecular_weight" label="分子量" style={{ width: 140 }}>
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
          </Space>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="equivalents" label="当量" style={{ width: 140 }}>
              <InputNumber min={0} step={0.1} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="mass" label="质量(g)" style={{ width: 140 }}>
              <InputNumber min={0} step={0.1} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="is_limiting" label="限制性底物" valuePropName="checked" style={{ width: 140 }}>
              <Switch />
            </Form.Item>
          </Space>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}