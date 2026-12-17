'use client'

import { useState, useTransition } from 'react'
import { Alert, Button, Form, Input, Modal, Popconfirm, Select, Switch, Table, Tag, Typography } from 'antd'

import { createTankerRule, deleteTankerRule, updateTankerRule } from '@/actions/warehouse'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { EmptyState, StatusBadge } from '@/components/ui'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import type { TankerMaterialRule, TankerMaterialRuleUpsert } from '@/types/warehouse'

const { Text } = Typography

interface TankerRulesClientProps {
  rules: TankerMaterialRule[]
}

interface RuleFormValues {
  material_name: string
  match_mode: 'exact' | 'contains'
  aliases?: string
  is_active: boolean
  remark?: string
}

export function TankerRulesClient({ rules }: TankerRulesClientProps) {
  const { can, loading } = usePermission()
  const [form] = Form.useForm<RuleFormValues>()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<TankerMaterialRule | null>(null)
  const [feedback, setFeedback] = useState<
    { type: 'success'; text: string } | { type: 'error'; error: unknown; title: string } | null
  >(null)
  const [pending, startTransition] = useTransition()

  const canCreate = can(PERM.warehouseTankerRuleCreate)
  const canUpdate = can(PERM.warehouseTankerRuleUpdate)
  const canDelete = can(PERM.warehouseTankerRuleDelete)

  const openCreate = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ match_mode: 'exact', is_active: true })
    setOpen(true)
  }

  const openEdit = (rule: TankerMaterialRule) => {
    setEditing(rule)
    form.setFieldsValue({
      material_name: rule.material_name,
      match_mode: rule.match_mode as 'exact' | 'contains',
      aliases: (rule.aliases ?? []).join('，'),
      is_active: rule.is_active,
      remark: rule.remark ?? undefined,
    })
    setOpen(true)
  }

  const submit = () => {
    setFeedback(null)
    startTransition(async () => {
      let values: RuleFormValues
      try {
        values = await form.validateFields()
      } catch {
        // 字段级校验失败由 Form 自身提示，不再叠加错误横幅
        return
      }
      const payload: TankerMaterialRuleUpsert = {
        material_name: values.material_name.trim(),
        match_mode: values.match_mode,
        aliases: (values.aliases ?? '')
          .split(/[,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
        is_active: values.is_active,
        remark: values.remark?.trim() || null,
      }
      try {
        const response = editing
          ? await updateTankerRule(editing.id, payload)
          : await createTankerRule(payload)
        if (response.code >= 400) {
          setFeedback({ type: 'error', error: response, title: '保存失败' })
          return
        }
        setOpen(false)
        setFeedback({ type: 'success', text: editing ? '规则已更新' : '规则已新增' })
      } catch (err) {
        setFeedback({ type: 'error', error: err, title: '保存失败' })
      }
    })
  }

  const remove = (rule: TankerMaterialRule) => {
    setFeedback(null)
    startTransition(async () => {
      try {
        const response = await deleteTankerRule(rule.id)
        if (response.code >= 400) {
          setFeedback({ type: 'error', error: response, title: '删除失败' })
          return
        }
        setFeedback({ type: 'success', text: '规则已删除，历史入库记录不受影响' })
      } catch (err) {
        setFeedback({ type: 'error', error: err, title: '删除失败' })
      }
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-3">
        {!loading && canCreate ? (
          <Button type="primary" onClick={openCreate}>
            新增规则
          </Button>
        ) : null}
      </div>

      {feedback?.type === 'success' ? <Alert type="success" showIcon message={feedback.text} /> : null}
      {feedback?.type === 'error' ? <ErrorAlert error={feedback.error} title={feedback.title} /> : null}
      {!loading && !canUpdate && !canCreate ? (
        <Alert type="info" showIcon message="当前账号只能查看规则，维护请联系仓储管理员" />
      ) : null}

      <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
        <Table<TankerMaterialRule>
          rowKey="id"
          size="middle"
          dataSource={rules}
          pagination={false}
          styles={{
            header: { cell: { textAlign: 'center', whiteSpace: 'nowrap' } },
            body: { cell: { textAlign: 'center' } },
          }}
          locale={{ emptyText: <EmptyState compact description="暂无槽车物料规则" /> }}
          columns={[
            { title: '物料名称', dataIndex: 'material_name', key: 'material_name', width: 180 },
            {
              title: '匹配方式',
              dataIndex: 'match_mode',
              key: 'match_mode',
              width: 110,
              render: (value: string) => (value === 'contains' ? '包含' : '精确'),
            },
            {
              title: '别名',
              dataIndex: 'aliases',
              key: 'aliases',
              render: (aliases: string[]) =>
                aliases?.length ? aliases.map((alias) => <Tag key={alias}>{alias}</Tag>) : '—',
            },
            {
              title: '启用',
              dataIndex: 'is_active',
              key: 'is_active',
              width: 90,
              render: (value: boolean) => (
                <StatusBadge tone={value ? 'success' : 'neutral'}>{value ? '启用' : '停用'}</StatusBadge>
              ),
            },
            { title: '备注', dataIndex: 'remark', key: 'remark', render: (value: string | null) => value || '—' },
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
                <div className="flex items-center gap-2">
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
                      title="删除规则"
                      description="仅停止后续分流，历史入库记录不受影响"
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
        title={editing ? '编辑槽车物料规则' : '新增槽车物料规则'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={submit}
        okText="保存"
        cancelText="取消"
        confirmLoading={pending}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" className="pt-2">
          <Form.Item name="material_name" label="物料名称" rules={[{ required: true, message: '请输入物料名称' }]}>
            <Input placeholder="例如 二氯甲烷" maxLength={255} />
          </Form.Item>
          <Form.Item name="match_mode" label="匹配方式" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'exact', label: '精确匹配' },
                { value: 'contains', label: '包含匹配' },
              ]}
            />
          </Form.Item>
          <Form.Item name="aliases" label="别名" extra="多个别名用逗号分隔，匹配前会统一全角/空白差异">
            <Input.TextArea rows={2} placeholder="例如 二氯甲烷（工业级）" />
          </Form.Item>
          <Form.Item name="is_active" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} placeholder="选填" />
          </Form.Item>
        </Form>
      </Modal>

      <Text className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
        预置物料：二氯甲烷、30% 液甲；其余物料可在此增补。
      </Text>
    </div>
  )
}