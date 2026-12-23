'use client'

/**
 * 计划行弹窗（新增 / 编辑）。
 *
 * 新增模式下按「车间 → 工序（该车间已绑定且属于所选产品）→ 批量配置」级联联动，
 * 选工序自动回填所属产品，批量配置仅一条时自动选中；
 * 可现场新建车间、新建产品（含其工序），建完自动选中并刷新关联下拉；
 * 已有行只允许改性质 / 零计划状态 / 备注 / 排序（车间与工序不可改，要换请删行重建）。
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, Form, Input, Modal, Select } from 'antd'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { useAppError } from '@/components/common/AppErrorProvider'
import { FieldHint } from '@/components/ui'
import { formatError } from '@/lib/errors'
import { unwrapResponse } from '@/lib/api/envelope'
import {
  fetchPlanSteps,
  fetchPlanWorkshopSteps,
  fetchPlanWorkshops,
  fetchProductCatalog,
  fetchStepBatchSizes,
} from '@/lib/api/client/production'
import {
  PLAN_BLOCK,
  PLAN_NATURE,
  PLAN_ZERO_STATUS,
  PRODUCT_STANDARD,
  PRODUCT_TYPE,
  statusFilterOptions,
} from '@/lib/production/status-map'
import {
  createPlanLine,
  createPlanWorkshopStepMaster,
  savePlanStepMaster,
  saveProductCatalogMaster,
  savePlanWorkshopMaster,
  updatePlanLine,
} from '@/actions/production'

type PlanSchemas = components['schemas']
type MatrixLine = PlanSchemas['PlanMatrixLine']

export interface PlanLineModalProps {
  open: boolean
  planId: string
  line: MatrixLine | null
  editable: boolean
  onCancel: () => void
  onSaved: () => void
}

function FormSectionTitle({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 text-[length:var(--fs-body)] font-medium text-[var(--text-secondary)]">{children}</div>
  )
}

const INLINE_PANEL_CLASS = 'mb-3 flex flex-wrap items-end gap-2 rounded-[var(--radius-panel)] bg-[var(--color-surface-soft)] p-2'

export function PlanLineModal({ open, planId, line, editable, onCancel, onSaved }: PlanLineModalProps) {
  const [form] = Form.useForm()
  const queryClient = useQueryClient()
  const { message } = useAppError()
  const [saving, setSaving] = useState(false)
  const [inlineCreating, setInlineCreating] = useState<'workshop' | 'product' | 'step' | null>(null)

  const [newWorkshop, setNewWorkshop] = useState<{ code: string; name: string; block: string } | null>(null)
  const [newProduct, setNewProduct] = useState<{
    code: string
    name: string
    standard: string
    product_type: string
    block: string
  } | null>(null)
  const [newStep, setNewStep] = useState<{ code: string; name: string } | null>(null)

  const workshopId = Form.useWatch('workshop_id', form) as string | undefined
  const productId = Form.useWatch('product_id', form) as string | undefined
  const stepId = Form.useWatch('step_id', form) as string | undefined

  const { data: workshops = [] } = useQuery({
    queryKey: ['plan-master-workshops-options'],
    queryFn: () => fetchPlanWorkshops().then((res) => res.items),
    enabled: open,
  })
  const { data: products = [] } = useQuery({
    queryKey: ['plan-master-products-options'],
    queryFn: () => fetchProductCatalog().then((res) => res.items),
    enabled: open,
  })
  const { data: allSteps = [] } = useQuery({
    queryKey: ['plan-master-steps-options', productId ?? 'all'],
    queryFn: () => fetchPlanSteps(productId ? { product_id: productId } : {}).then((res) => res.items),
    enabled: open,
  })
  const { data: workshopSteps = [] } = useQuery({
    queryKey: ['plan-master-workshop-steps-options', workshopId],
    queryFn: () => fetchPlanWorkshopSteps({ workshop_id: workshopId }).then((res) => res.items),
    enabled: open && !!workshopId,
  })
  const { data: batchSizes = [] } = useQuery({
    queryKey: ['plan-master-batch-sizes-options', workshopId, stepId],
    queryFn: () => fetchStepBatchSizes({ workshop_id: workshopId, step_id: stepId }).then((res) => res.items),
    enabled: open && !!workshopId && !!stepId,
  })
  // 车间级批量配置：仅用于在车间尚未维护工序绑定（plan_workshop_steps 为空）时兜底推导可用工序
  const { data: workshopBatchSizes = [] } = useQuery({
    queryKey: ['plan-master-batch-sizes-workshop-options', workshopId],
    queryFn: () => fetchStepBatchSizes({ workshop_id: workshopId }).then((res) => res.items),
    enabled: open && !!workshopId,
  })

  const steps = useMemo(() => {
    if (!workshopId) return []
    const allowed =
      workshopSteps.length > 0
        ? new Set(workshopSteps.map((item) => item.step_id))
        : new Set(workshopBatchSizes.map((item) => item.step_id))
    if (allowed.size === 0) return []
    return allSteps.filter(
      (step) => allowed.has(step.id) && (!productId || step.product_id === productId),
    )
  }, [allSteps, workshopSteps, workshopBatchSizes, workshopId, productId])

  const stepHint = !workshopId
    ? '请先选择车间'
    : workshopSteps.length === 0 && workshopBatchSizes.length === 0
      ? '该车间尚未绑定工序，可新建工序'
      : steps.length === 0
        ? '该产品在此车间下暂无工序'
        : undefined
  const batchHint =
    !workshopId || !stepId
      ? '请先选择车间与工序'
      : batchSizes.length === 0
        ? '该车间 + 工序暂无批量配置，请先在主数据页维护'
        : undefined

  useEffect(() => {
    if (!open) return
    form.resetFields()
    if (line) {
      form.setFieldsValue({
        plan_nature: line.plan_nature,
        zero_status: line.zero_status ?? undefined,
        row_note: line.row_note ?? '',
        sort_order: line.sort_order,
      })
    } else {
      form.setFieldsValue({ plan_nature: 'mass_production', sort_order: 0 })
    }
  }, [open, line, form])

  // 批量配置随车间 + 工序加载：仅一条时自动选中，当前值失效时清空
  useEffect(() => {
    if (!open || !stepId) return
    if (batchSizes.length === 0) {
      if (form.getFieldValue('batch_size_id')) form.setFieldValue('batch_size_id', undefined)
      return
    }
    const current = form.getFieldValue('batch_size_id') as string | undefined
    const stillValid = !!current && batchSizes.some((item) => item.id === current)
    if (!stillValid) {
      form.setFieldValue('batch_size_id', batchSizes.length === 1 ? batchSizes[0].id : undefined)
    }
  }, [open, stepId, batchSizes, form])

  const handleWorkshopChange = () => {
    form.setFieldValue('step_id', undefined)
    form.setFieldValue('batch_size_id', undefined)
  }

  const handleProductChange = () => {
    form.setFieldValue('step_id', undefined)
    form.setFieldValue('batch_size_id', undefined)
  }

  const handleStepChange = (value: string | undefined) => {
    form.setFieldValue('batch_size_id', undefined)
    if (!value) return
    const step = allSteps.find((item) => item.id === value)
    if (step && step.product_id !== productId) {
      form.setFieldValue('product_id', step.product_id)
    }
  }

  const handleCreateWorkshop = async () => {
    if (inlineCreating) return
    if (!newWorkshop?.code || !newWorkshop?.name) {
      message.warning('请填写车间编码与名称')
      return
    }
    setInlineCreating('workshop')
    try {
      const response = await savePlanWorkshopMaster(null, {
        code: newWorkshop.code,
        name: newWorkshop.name,
        block: newWorkshop.block as PlanSchemas['PlanWorkshopUpsert']['block'],
        clean_grade: null,
        sort_order: 0,
        is_active: true,
        remark: null,
      })
      if (response.code === 200) {
        await queryClient.invalidateQueries({ queryKey: ['plan-master-workshops-options'] })
        const created = unwrapResponse<PlanSchemas['PlanWorkshopResponse']>(response)
        form.setFieldValue('workshop_id', created.id)
        form.setFieldValue('step_id', undefined)
        form.setFieldValue('batch_size_id', undefined)
        setNewWorkshop(null)
        message.success('车间已创建')
      } else {
        message.error(response.message || '新建车间失败')
      }
    } catch (error) {
      message.error(formatError(error, '新建车间失败'))
    } finally {
      setInlineCreating(null)
    }
  }

  const handleCreateProduct = async () => {
    if (inlineCreating) return
    if (!newProduct?.code || !newProduct?.name) {
      message.warning('请填写产品编码与品名')
      return
    }
    setInlineCreating('product')
    try {
      const response = await saveProductCatalogMaster(null, {
        code: newProduct.code,
        name: newProduct.name,
        standard: newProduct.standard as PlanSchemas['ProductCatalogUpsert']['standard'],
        spec: null,
        product_type: newProduct.product_type as PlanSchemas['ProductCatalogUpsert']['product_type'],
        block: newProduct.block as PlanSchemas['ProductCatalogUpsert']['block'],
        is_active: true,
        remark: null,
      })
      if (response.code === 200) {
        await queryClient.invalidateQueries({ queryKey: ['plan-master-products-options'] })
        await queryClient.invalidateQueries({ queryKey: ['plan-master-steps-options'] })
        const created = unwrapResponse<PlanSchemas['ProductCatalogResponse']>(response)
        form.setFieldValue('product_id', created.id)
        form.setFieldValue('step_id', undefined)
        form.setFieldValue('batch_size_id', undefined)
        setNewProduct(null)
        message.success('产品已创建')
      } else {
        message.error(response.message || '新建产品失败')
      }
    } catch (error) {
      message.error(formatError(error, '新建产品失败'))
    } finally {
      setInlineCreating(null)
    }
  }

  const handleCreateStep = async () => {
    if (inlineCreating) return
    if (!newStep?.code || !newStep?.name || !productId || !workshopId) {
      message.warning('请填写工序编码与名称')
      return
    }
    setInlineCreating('step')
    try {
      const response = await savePlanStepMaster(null, {
        code: newStep.code,
        name: newStep.name,
        product_id: productId,
        step_type: 'intermediate',
        yield_rate: null,
        is_active: true,
        remark: null,
      })
      if (response.code !== 200) {
        message.error(response.message || '新建工序失败')
        return
      }
      const created = unwrapResponse<PlanSchemas['PlanStepResponse']>(response)
      const bindResponse = await createPlanWorkshopStepMaster({
        workshop_id: workshopId,
        step_id: created.id,
      })
      if (bindResponse.code !== 200) {
        message.error(bindResponse.message || '工序已创建，但绑定车间失败')
        await queryClient.invalidateQueries({ queryKey: ['plan-master-steps-options'] })
        return
      }
      await queryClient.invalidateQueries({ queryKey: ['plan-master-steps-options'] })
      await queryClient.invalidateQueries({ queryKey: ['plan-master-workshop-steps-options', workshopId] })
      form.setFieldValue('step_id', created.id)
      form.setFieldValue('batch_size_id', undefined)
      setNewStep(null)
      message.success('工序已创建并绑定当前车间')
    } catch (error) {
      message.error(formatError(error, '新建工序失败'))
    } finally {
      setInlineCreating(null)
    }
  }

  const handleOk = async () => {
    if (saving) return
    const values = await form.validateFields()
    setSaving(true)
    try {
      const payload = {
        plan_nature: values.plan_nature,
        zero_status: values.zero_status || null,
        row_note: values.row_note || null,
        sort_order: values.sort_order ?? 0,
      }
      const response = line
        ? await updatePlanLine(line.line_id, payload)
        : await createPlanLine(planId, {
            ...payload,
            workshop_id: values.workshop_id,
            step_id: values.step_id,
            batch_size_id: values.batch_size_id,
          })
      if (response.code === 200) {
        onSaved()
      } else {
        message.error(response.message || '保存失败')
      }
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={line ? '编辑计划行' : '新增计划行'}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={saving}
      width={640}
      okText="保存"
      cancelText="取消"
      destroyOnHidden
      okButtonProps={{ disabled: line ? !editable : false }}
    >
      <Form form={form} layout="vertical">
        {line && (
          <div className="mb-3">
            <FieldHint>车间与工序不可修改，需更换请删除该行后重新新增</FieldHint>
          </div>
        )}
        {!line && (
          <>
            <FormSectionTitle>主数据</FormSectionTitle>
            <div className="flex items-end gap-2">
              <Form.Item
                name="workshop_id"
                label="车间"
                rules={[{ required: true, message: '请选择车间' }]}
                className="mb-3 flex-1"
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择车间"
                  options={workshops.map((item) => ({ value: item.id, label: `${item.code} ${item.name}` }))}
                  onChange={handleWorkshopChange}
                />
              </Form.Item>
              <Button
                className="mb-3"
                onClick={() => setNewWorkshop(newWorkshop ? null : { code: '', name: '', block: 'non_cephalosporin' })}
              >
                {newWorkshop ? '取消新建' : '+ 新建车间'}
              </Button>
            </div>
            {newWorkshop && (
              <div className={INLINE_PANEL_CLASS}>
                <Input
                  placeholder="编码 例：WS04"
                  value={newWorkshop.code}
                  onChange={(event) => setNewWorkshop({ ...newWorkshop, code: event.target.value })}
                  className="w-[120px]"
                />
                <Input
                  placeholder="车间名称"
                  value={newWorkshop.name}
                  onChange={(event) => setNewWorkshop({ ...newWorkshop, name: event.target.value })}
                  className="w-[160px]"
                />
                <Select
                  value={newWorkshop.block}
                  onChange={(value) => setNewWorkshop({ ...newWorkshop, block: value })}
                  options={statusFilterOptions(PLAN_BLOCK)}
                  className="w-[120px]"
                />
                <Button
                  type="primary"
                  size="small"
                  loading={inlineCreating === 'workshop'}
                  onClick={handleCreateWorkshop}
                >
                  保存车间
                </Button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <Form.Item name="product_id" label="产品" className="mb-3 flex-1">
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择产品"
                  options={products.map((item) => ({ value: item.id, label: `${item.code} ${item.name}` }))}
                  onChange={handleProductChange}
                />
              </Form.Item>
              <Button
                className="mb-3"
                onClick={() =>
                  setNewProduct(
                    newProduct
                      ? null
                      : {
                          code: '',
                          name: '',
                          standard: 'internal_normal',
                          product_type: 'intermediate',
                          block: 'non_cephalosporin',
                        },
                  )
                }
              >
                {newProduct ? '取消新建' : '+ 新建产品'}
              </Button>
            </div>
            {newProduct && (
              <div className={INLINE_PANEL_CLASS}>
                <Input
                  placeholder="产品编码"
                  value={newProduct.code}
                  onChange={(event) => setNewProduct({ ...newProduct, code: event.target.value })}
                  className="w-[120px]"
                />
                <Input
                  placeholder="品名"
                  value={newProduct.name}
                  onChange={(event) => setNewProduct({ ...newProduct, name: event.target.value })}
                  className="w-[150px]"
                />
                <Select
                  value={newProduct.standard}
                  onChange={(value) => setNewProduct({ ...newProduct, standard: value })}
                  options={statusFilterOptions(PRODUCT_STANDARD)}
                  className="w-[130px]"
                />
                <Select
                  value={newProduct.product_type}
                  onChange={(value) => setNewProduct({ ...newProduct, product_type: value })}
                  options={statusFilterOptions(PRODUCT_TYPE)}
                  className="w-[100px]"
                />
                <Select
                  value={newProduct.block}
                  onChange={(value) => setNewProduct({ ...newProduct, block: value })}
                  options={statusFilterOptions(PLAN_BLOCK)}
                  className="w-[110px]"
                />
                <Button
                  type="primary"
                  size="small"
                  loading={inlineCreating === 'product'}
                  onClick={handleCreateProduct}
                >
                  保存产品
                </Button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <Form.Item
                name="step_id"
                label="工序"
                rules={[{ required: true, message: '请选择工序' }]}
                extra={stepHint}
                className="mb-3 flex-1"
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择工序"
                  disabled={!workshopId}
                  options={steps.map((step) => ({ value: step.id, label: `${step.code} ${step.name}` }))}
                  onChange={handleStepChange}
                />
              </Form.Item>
              <Button
                className="mb-3"
                disabled={!productId || !workshopId}
                onClick={() => setNewStep(newStep ? null : { code: '', name: '' })}
              >
                {newStep ? '取消新建' : '+ 新建工序'}
              </Button>
            </div>
            {newStep && (
              <div className={INLINE_PANEL_CLASS}>
                <span className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">
                  工序类型默认中间体，保存后自动绑定当前车间，可在主数据页修改
                </span>
                <Input
                  placeholder="工序编码"
                  value={newStep.code}
                  onChange={(event) => setNewStep({ ...newStep, code: event.target.value })}
                  className="w-[120px]"
                />
                <Input
                  placeholder="工序名称"
                  value={newStep.name}
                  onChange={(event) => setNewStep({ ...newStep, name: event.target.value })}
                  className="w-[160px]"
                />
                <Button
                  type="primary"
                  size="small"
                  loading={inlineCreating === 'step'}
                  onClick={handleCreateStep}
                >
                  保存工序
                </Button>
              </div>
            )}

            <Form.Item
              name="batch_size_id"
              label="批量配置"
              extra={batchHint}
              rules={[{ required: true, message: '请选择批量配置' }]}
            >
              <Select
                placeholder="选择批量"
                disabled={!workshopId || !stepId || batchSizes.length === 0}
                options={batchSizes.map((item) => ({
                  value: item.id,
                  label: `${item.batch_size_kg} KG/批 · ${item.effective_from} 生效`,
                }))}
              />
            </Form.Item>
            <FormSectionTitle>排产属性</FormSectionTitle>
          </>
        )}

        <div className="grid grid-cols-2 gap-4">
          <Form.Item name="plan_nature" label="计划性质" rules={[{ required: true, message: '请选择计划性质' }]}>
            <Select options={statusFilterOptions(PLAN_NATURE)} />
          </Form.Item>
          <Form.Item name="zero_status" label="零计划状态" extra="全月 0 批时必选">
            <Select allowClear placeholder="选择零计划状态" options={statusFilterOptions(PLAN_ZERO_STATUS)} />
          </Form.Item>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Form.Item name="sort_order" label="排序">
            <Input type="number" />
          </Form.Item>
          <Form.Item name="row_note" label="行备注" extra="链条/缺口差异说明填写此字段">
            <Input placeholder="例：缺口差异说明" />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  )
}
