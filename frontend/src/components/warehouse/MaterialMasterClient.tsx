'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Switch,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd'
import { UploadOutlined } from '@ant-design/icons'

import { EmptyState, StatusBadge } from '@/components/ui'

import {
  createMaterialMaster,
  deleteMaterialMaster,
  recognizeMaterialDocument,
  updateMaterialMaster,
} from '@/actions/warehouse'
import { fetchMaterialOcrJob } from '@/lib/api/client/warehouse'
import { unwrapResponse } from '@/lib/api/envelope'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { usePermission } from '@/hooks/usePermission'
import { usePollingJob } from '@/hooks/usePollingJob'
import { PERM } from '@/lib/permissions/codes'
import type {
  MaterialMaster,
  MaterialMasterUpsert,
  MaterialOcrResult,
} from '@/types/warehouse'

const { Text } = Typography
const { TextArea } = Input

const OCR_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp'

const SOURCE_LABELS: Record<string, { color: string; label: string }> = {
  manual: { color: 'default', label: '手工录入' },
  ocr: { color: 'processing', label: 'OCR 识别' },
}

function hasAnyOcrValue(result: MaterialOcrResult): boolean {
  return [
    result.name,
    result.material_code,
    result.spec,
    result.unit,
    result.supplier_name,
    result.producer_name,
    result.material_attribute,
  ].some((value) => Boolean(value && value.trim()))
}

interface MaterialMasterClientProps {
  initialItems: MaterialMaster[]
  initialTotal: number
  page: number
  pageSize: number
  keyword?: string
}

interface MaterialFormValues {
  material_code?: string
  name: string
  spec?: string
  unit?: string
  supplier_name?: string
  producer_name?: string
  material_attribute?: string
  belongs_to?: string
  remark?: string
  is_active: boolean
}

export function MaterialMasterClient({
  initialItems,
  initialTotal,
  page,
  pageSize,
  keyword,
}: MaterialMasterClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { can, loading } = usePermission()
  const [form] = Form.useForm<MaterialFormValues>()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<MaterialMaster | null>(null)
  const sourceRef = useRef<'manual' | 'ocr'>('manual')
  const [ocrFile, setOcrFile] = useState<File | null>(null)
  const [ocrJobId, setOcrJobId] = useState<string | null>(null)
  const [ocrStartedAt, setOcrStartedAt] = useState<number | null>(null)
  const [ocrError, setOcrError] = useState<string | null>(null)
  const [ocrSubmitError, setOcrSubmitError] = useState<unknown>(null)
  const [feedback, setFeedback] = useState<
    { type: 'success'; text: string } | { type: 'error'; error: unknown; title: string } | null
  >(null)
  const [pending, startTransition] = useTransition()
  const handledOcrJob = useRef<string | null>(null)

  const canCreate = can(PERM.warehouseMaterialMasterCreate)
  const canUpdate = can(PERM.warehouseMaterialMasterUpdate)
  const canDelete = can(PERM.warehouseMaterialMasterDelete)

  const { phase, errorMessage, result } = usePollingJob<MaterialOcrResult>({
    jobId: ocrJobId,
    startedAt: ocrStartedAt,
    queryKey: ['warehouse-material-ocr', ocrJobId],
    fetchJob: async (jobId) => {
      const state = await fetchMaterialOcrJob(jobId)
      return {
        job_id: state.job_id,
        status: state.status,
        result: state.result ?? null,
        error: state.error ?? null,
      }
    },
  })

  useEffect(() => {
    if (phase !== 'done' || !result || !ocrJobId || handledOcrJob.current === ocrJobId) {
      return
    }
    handledOcrJob.current = ocrJobId
    if (!hasAnyOcrValue(result)) {
      return
    }
    sourceRef.current = 'ocr'
    form.setFieldsValue({
      name: result.name ?? undefined,
      material_code: result.material_code ?? undefined,
      spec: result.spec ?? undefined,
      unit: result.unit ?? undefined,
      supplier_name: result.supplier_name ?? undefined,
      producer_name: result.producer_name ?? undefined,
      material_attribute: result.material_attribute ?? undefined,
    })
  }, [phase, result, ocrJobId, form])

  const navigate = (patch: Record<string, string | undefined>) => {
    const params = new URLSearchParams(searchParams.toString())
    Object.entries(patch).forEach(([key, value]) => {
      if (value) {
        params.set(key, value)
      } else {
        params.delete(key)
      }
    })
    const suffix = params.toString()
    router.push(`/warehouse/inbound/materials${suffix ? `?${suffix}` : ''}`)
  }

  const resetOcrState = () => {
    setOcrFile(null)
    setOcrJobId(null)
    setOcrStartedAt(null)
    setOcrError(null)
    setOcrSubmitError(null)
    handledOcrJob.current = null
  }

  const openCreate = () => {
    setEditing(null)
    sourceRef.current = 'manual'
    resetOcrState()
    form.resetFields()
    form.setFieldsValue({ is_active: true })
    setOpen(true)
  }

  const openEdit = (material: MaterialMaster) => {
    setEditing(material)
    sourceRef.current = material.source === 'ocr' ? 'ocr' : 'manual'
    resetOcrState()
    form.setFieldsValue({
      material_code: material.material_code ?? undefined,
      name: material.name,
      spec: material.spec ?? undefined,
      unit: material.unit ?? undefined,
      supplier_name: material.supplier_name ?? undefined,
      producer_name: material.producer_name ?? undefined,
      material_attribute: material.material_attribute ?? undefined,
      belongs_to: material.belongs_to ?? undefined,
      remark: material.remark ?? undefined,
      is_active: material.is_active,
    })
    setOpen(true)
  }

  const runOcr = () => {
    if (!ocrFile) {
      setOcrError('请先选择报告单或图片')
      return
    }
    setOcrError(null)
    setOcrSubmitError(null)
    const formData = new FormData()
    formData.append('file', ocrFile)
    startTransition(async () => {
      try {
        const response = await recognizeMaterialDocument(formData)
        const payload = unwrapResponse<{ job_id?: string }>(response)
        if (response.code >= 400 || !payload?.job_id) {
          setOcrSubmitError(response)
          return
        }
        setOcrStartedAt(Date.now())
        setOcrJobId(payload.job_id)
      } catch (err) {
        setOcrSubmitError(err)
      }
    })
  }

  const submit = () => {
    setFeedback(null)
    startTransition(async () => {
      let values: MaterialFormValues
      try {
        values = await form.validateFields()
      } catch {
        // 字段级校验失败由 Form 自身提示，不再叠加错误横幅
        return
      }
      const payload: MaterialMasterUpsert = {
        material_code: values.material_code?.trim() || null,
        name: values.name.trim(),
        spec: values.spec?.trim() || null,
        unit: values.unit?.trim() || null,
        supplier_name: values.supplier_name?.trim() || null,
        producer_name: values.producer_name?.trim() || null,
        material_attribute: values.material_attribute?.trim() || null,
        belongs_to: values.belongs_to?.trim() || null,
        source: editing ? (editing.source as 'manual' | 'ocr') : sourceRef.current,
        is_active: values.is_active,
        remark: values.remark?.trim() || null,
      }
      try {
        const response = editing
          ? await updateMaterialMaster(editing.id, payload)
          : await createMaterialMaster(payload)
        if (response.code >= 400) {
          setFeedback({ type: 'error', error: response, title: '保存失败' })
          return
        }
        setOpen(false)
        setFeedback({ type: 'success', text: editing ? '物料档案已更新' : '物料档案已新增' })
      } catch (err) {
        setFeedback({ type: 'error', error: err, title: '保存失败' })
      }
    })
  }

  const remove = (material: MaterialMaster) => {
    setFeedback(null)
    startTransition(async () => {
      try {
        const response = await deleteMaterialMaster(material.id)
        if (response.code >= 400) {
          setFeedback({ type: 'error', error: response, title: '删除失败' })
          return
        }
        setFeedback({ type: 'success', text: '物料档案已删除' })
      } catch (err) {
        setFeedback({ type: 'error', error: err, title: '删除失败' })
      }
    })
  }

  const ocrRunning = phase === 'running'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-[280px]">
          <Input.Search
            allowClear
            defaultValue={keyword}
            placeholder="物料编码 / 名称 / 规格 / 供应商"
            style={{ width: '100%' }}
            onSearch={(value) => navigate({ keyword: value.trim() || undefined, page: undefined })}
          />
        </div>
        {!loading && canCreate ? (
          <Button type="primary" onClick={openCreate}>
            新增物料
          </Button>
        ) : null}
      </div>

      {feedback?.type === 'success' ? <Alert type="success" showIcon message={feedback.text} /> : null}
      {feedback?.type === 'error' ? <ErrorAlert error={feedback.error} title={feedback.title} /> : null}
      {!loading && !canCreate && !canUpdate ? (
        <Alert type="info" showIcon message="当前账号只能查看物料档案，维护请联系仓储管理员" />
      ) : null}

      <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
        <Table<MaterialMaster>
          rowKey="id"
          size="middle"
          dataSource={initialItems}
          pagination={{
            current: page,
            pageSize,
            total: initialTotal,
            showSizeChanger: false,
            showTotal: (total) => `共 ${total} 条`,
            onChange: (nextPage) => navigate({ page: String(nextPage) }),
          }}
          styles={{
            header: { cell: { textAlign: 'center', whiteSpace: 'nowrap' } },
            body: { cell: { textAlign: 'center' } },
          }}
          locale={{ emptyText: <EmptyState compact description="暂无物料档案" /> }}
          columns={[
            { title: '物料编码', dataIndex: 'material_code', key: 'material_code', width: 140, render: (v: string | null) => v || '—' },
            { title: '物料名称', dataIndex: 'name', key: 'name', width: 180 },
            { title: '规格', dataIndex: 'spec', key: 'spec', render: (v: string | null) => v || '—' },
            { title: '单位', dataIndex: 'unit', key: 'unit', width: 80, render: (v: string | null) => v || '—' },
            { title: '供应商', dataIndex: 'supplier_name', key: 'supplier_name', render: (v: string | null) => v || '—' },
            { title: '生产商', dataIndex: 'producer_name', key: 'producer_name', render: (v: string | null) => v || '—' },
            { title: '物态', dataIndex: 'material_attribute', key: 'material_attribute', width: 90, render: (v: string | null) => v || '—' },
            {
              title: '来源',
              dataIndex: 'source',
              key: 'source',
              width: 100,
              render: (value: string) => {
                const meta = SOURCE_LABELS[value] ?? SOURCE_LABELS.manual
                return <Tag color={meta.color}>{meta.label}</Tag>
              },
            },
            {
              title: '状态',
              dataIndex: 'is_active',
              key: 'is_active',
              width: 90,
              render: (value: boolean) => (
                <StatusBadge tone={value ? 'success' : 'neutral'}>{value ? '启用' : '停用'}</StatusBadge>
              ),
            },
            {
              title: '更新时间',
              dataIndex: 'updated_at',
              key: 'updated_at',
              width: 170,
              render: (value: string | null) => (value ? new Date(value).toLocaleString('zh-CN') : '—'),
            },
            {
              title: '操作',
              key: 'actions',
              width: 130,
              render: (_, record) => (
                <div className="flex items-center justify-center gap-2">
                  {!loading && canUpdate ? (
                    <button
                      type="button"
                      className="cursor-pointer text-[length:var(--fs-body)] text-[var(--color-primary)] hover:underline"
                      onClick={() => openEdit(record)}
                    >
                      编辑
                    </button>
                  ) : null}
                  {!loading && canDelete ? (
                    <Popconfirm
                      title="删除物料档案"
                      description="仅从列表移除，不影响入库台账与飞书数据"
                      okText="删除"
                      cancelText="取消"
                      onConfirm={() => remove(record)}
                    >
                      <button type="button" className="cursor-pointer text-[length:var(--fs-body)] text-[var(--color-error)] hover:underline">
                        删除
                      </button>
                    </Popconfirm>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      </section>

      <Modal
        title={editing ? '编辑物料档案' : '新增物料'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={submit}
        okText="保存"
        cancelText="取消"
        confirmLoading={pending}
        width={720}
        destroyOnHidden
      >
        <div className="mb-4 rounded-lg border border-dashed border-[var(--color-hairline-strong)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Text strong>OCR 识别（可选）</Text>
              <div className="mt-1 text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                上传供应商报告单或物料标签，识别结果只用于预填下方表单，请人工核对后保存
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Upload
                accept={OCR_ACCEPT}
                maxCount={1}
                beforeUpload={(file) => {
                  setOcrFile(file)
                  setOcrError(null)
                  return false
                }}
                onRemove={() => {
                  setOcrFile(null)
                  return true
                }}
              >
                <Button icon={<UploadOutlined />}>选择文件</Button>
              </Upload>
              {!loading && canCreate ? (
                <Button onClick={runOcr} loading={pending || ocrRunning} disabled={!ocrFile}>
                  识别并预填
                </Button>
              ) : null}
            </div>
          </div>
          {ocrError ? <Alert className="mt-2" type="error" showIcon message={ocrError} /> : null}
          {ocrSubmitError ? <ErrorAlert className="mt-2" error={ocrSubmitError} title="识别提交失败" /> : null}
          {phase === 'running' ? <Alert className="mt-2" type="info" showIcon message="正在识别，请稍候…" /> : null}
          {phase === 'done' && result && hasAnyOcrValue(result) ? (
            <Alert className="mt-2" type="success" showIcon message="识别完成，请核对预填内容后保存" />
          ) : null}
          {phase === 'done' && result && !hasAnyOcrValue(result) ? (
            <Alert
              className="mt-2"
              type="warning"
              showIcon
              message="未识别到有效字段，请手工录入或更换更清晰的文件"
            />
          ) : null}
          {phase === 'failed' ? (
            <Alert className="mt-2" type="error" showIcon message={`识别失败：${errorMessage || '请重试或手工录入'}`} />
          ) : null}
          {phase === 'unavailable' || phase === 'timeout' ? (
            <Alert className="mt-2" type="warning" showIcon message="识别状态已丢失（后端可能重启），请重试或手工录入" />
          ) : null}
        </div>

        <Form form={form} layout="vertical" className="pt-1">
          <div className="grid gap-x-4 md:grid-cols-2">
            <Form.Item name="material_code" label="物料编码">
              <Input placeholder="选填；填写后不可与已有编码重复" maxLength={64} />
            </Form.Item>
            <Form.Item name="name" label="物料名称" rules={[{ required: true, message: '请输入物料名称' }]}>
              <Input placeholder="例如 二氯甲烷" maxLength={255} />
            </Form.Item>
            <Form.Item name="spec" label="规格">
              <Input placeholder="例如 25kg/桶" maxLength={255} />
            </Form.Item>
            <Form.Item name="unit" label="单位">
              <Input placeholder="例如 kg、L" maxLength={32} />
            </Form.Item>
            <Form.Item name="supplier_name" label="供应商">
              <Input maxLength={255} />
            </Form.Item>
            <Form.Item name="producer_name" label="生产商">
              <Input maxLength={255} />
            </Form.Item>
            <Form.Item name="material_attribute" label="物态">
              <Input placeholder="例如 固体 / 液体" maxLength={128} />
            </Form.Item>
            <Form.Item name="belongs_to" label="所属">
              <Input placeholder="例如 头孢 / 非头孢" maxLength={64} />
            </Form.Item>
          </div>
          <Form.Item name="remark" label="备注">
            <TextArea rows={2} maxLength={500} showCount />
          </Form.Item>
          <Form.Item name="is_active" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}