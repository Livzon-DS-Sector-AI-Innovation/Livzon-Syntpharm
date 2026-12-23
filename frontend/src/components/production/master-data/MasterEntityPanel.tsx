'use client'

import { useState, useTransition, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ColumnsType } from 'antd/es/table'
import { Alert, Button, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Select, Switch, Table } from 'antd'
import dayjs from 'dayjs'

import { ErrorAlert } from '@/components/common/ErrorAlert'
import PersonSelect from '@/components/common/PersonSelect'
import { EmptyState } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import type { PermissionCode } from '@/lib/permissions/codes'

const { TextArea } = Input

export type MasterFieldKind = 'text' | 'textarea' | 'number' | 'switch' | 'select' | 'date' | 'person'

export interface MasterField {
  name: string
  label: string
  kind: MasterFieldKind
  required?: boolean
  placeholder?: string
  help?: string
  maxLength?: number
  precision?: number
  min?: number
  options?: { label: string; value: string }[]
}

export interface MasterEnvelope {
  code: number
  message?: string
}

export interface MasterEntityConfig<T> {
  key: string
  /** 子页签名称 */
  label: string
  /** 新增按钮文案与弹窗标题 */
  addLabel: string
  /** 子页签顶部说明 */
  hint?: string
  queryKey: readonly unknown[]
  /** 部分主数据只有新增 / 删除（如车间可用工序），没有 update 权限码 */
  permissions: { create: PermissionCode; update?: PermissionCode; delete: PermissionCode }
  fetchItems: () => Promise<{ items: T[]; total: number }>
  save: (id: string | null, payload: Record<string, unknown>) => Promise<MasterEnvelope>
  remove: (id: string) => Promise<MasterEnvelope>
  columns: ColumnsType<T>
  fields: MasterField[]
  defaults: Record<string, unknown>
  toValues: (record: T) => Record<string, unknown>
  toPayload: (values: Record<string, unknown>) => Record<string, unknown>
  deleteHint: string
  /** 附加提示（如「日批上限只在后台展示」） */
  notice?: ReactNode
}

type Feedback =
  | { type: 'success'; text: string }
  | { type: 'error'; error: unknown; title: string }
  | null

/**
 * 主数据通用面板：查询 + 新增/编辑弹窗 + 软删除。
 *
 * 8 组主数据字段不同但交互一致，共用一套面板，避免每个实体各写一份表格与弹窗。
 * 读走 React Query（浏览器只读），写走 Server Actions（actions/production.ts）。
 */
export function MasterEntityPanel<T extends { id: string }>({ config }: { config: MasterEntityConfig<T> }) {
  const { can, loading: permLoading } = usePermission()
  const refresh = useListRefresh()
  const [form] = Form.useForm()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<T | null>(null)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [pending, startTransition] = useTransition()

  const query = useQuery({
    queryKey: config.queryKey,
    queryFn: () => config.fetchItems(),
  })

  const canCreate = can(config.permissions.create)
  const canUpdate = config.permissions.update ? can(config.permissions.update) : false
  const canDelete = can(config.permissions.delete)

  const openCreate = () => {
    setEditing(null)
    setFeedback(null)
    form.resetFields()
    form.setFieldsValue(config.defaults)
    setOpen(true)
  }

  const openEdit = (record: T) => {
    setEditing(record)
    setFeedback(null)
    form.resetFields()
    form.setFieldsValue(config.toValues(record))
    setOpen(true)
  }

  const submit = () => {
    setFeedback(null)
    startTransition(async () => {
      let values: Record<string, unknown>
      try {
        values = await form.validateFields()
      } catch {
        return
      }
      const payload = config.toPayload(values)
      try {
        const response = await config.save(editing?.id ?? null, payload)
        if (response.code >= 400) {
          setFeedback({ type: 'error', error: response, title: '保存失败' })
          return
        }
        setOpen(false)
        setFeedback({ type: 'success', text: editing ? `${config.label}已更新` : `${config.label}已新增` })
        await refresh([config.queryKey])
      } catch (err) {
        setFeedback({ type: 'error', error: err, title: '保存失败' })
      }
    })
  }

  const remove = (record: T) => {
    setFeedback(null)
    startTransition(async () => {
      try {
        const response = await config.remove(record.id)
        if (response.code >= 400) {
          setFeedback({ type: 'error', error: response, title: '删除失败' })
          return
        }
        setFeedback({ type: 'success', text: `${config.label}已删除` })
        await refresh([config.queryKey])
      } catch (err) {
        setFeedback({ type: 'error', error: err, title: '删除失败' })
      }
    })
  }

  const actionColumn: ColumnsType<T>[number] = {
    title: '操作',
    key: 'actions',
    width: 130,
    render: (_value, record) => (
      <div className="flex items-center justify-center gap-3">
        {!permLoading && canUpdate ? (
          <button
            type="button"
            className="cursor-pointer text-[length:var(--fs-body)] text-[var(--color-primary)] hover:underline"
            onClick={() => openEdit(record)}
          >
            编辑
          </button>
        ) : null}
        {!permLoading && canDelete ? (
          <Popconfirm
            title={`删除${config.label}`}
            description={config.deleteHint}
            okText="删除"
            cancelText="取消"
            onConfirm={() => remove(record)}
          >
            <button
              type="button"
              className="cursor-pointer text-[length:var(--fs-body)] text-[var(--color-error)] hover:underline"
            >
              删除
            </button>
          </Popconfirm>
        ) : null}
      </div>
    ),
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
          {config.hint ? <span>{config.hint}</span> : null}
          {config.notice ? <div className="mt-1">{config.notice}</div> : null}
        </div>
        {!permLoading && canCreate ? (
          <Button type="primary" onClick={openCreate}>
            {config.addLabel}
          </Button>
        ) : null}
      </div>

      {feedback?.type === 'success' ? <Alert type="success" showIcon message={feedback.text} /> : null}
      {feedback?.type === 'error' ? <ErrorAlert error={feedback.error} title={feedback.title} /> : null}
      {!permLoading && !canCreate && !canUpdate && !canDelete ? (
        <Alert type="info" showIcon message={`当前账号只能查看${config.label}`} />
      ) : null}
      {query.isError ? <ErrorAlert error={query.error} title={`${config.label}加载失败`} /> : null}

      <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
        <Table<T>
          rowKey="id"
          size="middle"
          loading={query.isLoading}
          dataSource={query.data?.items ?? []}
          pagination={false}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: <EmptyState compact description={`暂无${config.label}`} /> }}
          columns={[...config.columns, actionColumn]}
        />
      </section>

      <Modal
        title={editing ? `编辑${config.label}` : config.addLabel}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={submit}
        okText="保存"
        cancelText="取消"
        confirmLoading={pending}
        width={720}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" className="pt-1">
          <div className="grid gap-x-4 md:grid-cols-2">
            {config.fields.map((field) => (
              <Form.Item
                key={field.name}
                name={field.name}
                label={field.label}
                extra={field.help}
                rules={field.required ? [{ required: true, message: `请填写${field.label}` }] : undefined}
                valuePropName={field.kind === 'switch' ? 'checked' : 'value'}
                getValueFromEvent={
                  field.kind === 'person' ? (person: { id: string } | null) => person?.id ?? null : undefined
                }
              >
                {renderField(field)}
              </Form.Item>
            ))}
          </div>
        </Form>
      </Modal>
    </div>
  )
}

function renderField(field: MasterField) {
  switch (field.kind) {
    case 'textarea':
      return <TextArea rows={2} maxLength={field.maxLength ?? 500} showCount placeholder={field.placeholder} />
    case 'number':
      return (
        <InputNumber
          className="w-full"
          min={field.min ?? 0}
          precision={field.precision}
          placeholder={field.placeholder}
        />
      )
    case 'switch':
      return <Switch />
    case 'select':
      return <Select options={field.options ?? []} placeholder={field.placeholder} showSearch optionFilterProp="label" />
    case 'date':
      return <DatePicker className="w-full" format="YYYY-MM-DD" />
    case 'person':
      return <PersonSelect allowClear placeholder={field.placeholder ?? '搜索姓名选择人员'} />
    default:
      return <Input maxLength={field.maxLength ?? 255} placeholder={field.placeholder} />
  }
}

/** 日期字段取值：DatePicker 给的是 dayjs 对象，提交前转 YYYY-MM-DD。 */
export function dateValue(value: unknown): string | undefined {
  if (!value) return undefined
  if (typeof value === 'string') return value.slice(0, 10)
  if (dayjs.isDayjs(value)) return value.format('YYYY-MM-DD')
  return undefined
}
