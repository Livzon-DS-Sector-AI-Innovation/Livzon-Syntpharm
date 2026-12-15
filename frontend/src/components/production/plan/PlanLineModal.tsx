'use client'

/**
 * 计划行弹窗（新增 / 编辑）。
 *
 * 新增模式下可现场新建车间、新建产品（含其工序），建完自动选中；
 * 已有行只允许改性质 / 零计划状态 / 备注 / 排序（车间与工序不可改，要换请删行重建）。
 */

import { useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, Modal, Select } from 'antd'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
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

export function PlanLineModal({ open, planId, line, editable, onCancel, onSaved }: PlanLineModalProps) {
  const [form] = Form.useForm()
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)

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
    queryKey: ['plan-master-steps-options'],
    queryFn: () => fetchPlanSteps().then((res) => res.items),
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

  const steps = useMemo(() => {
    const allowed = new Set(workshopSteps.map((item) => item.step_id))
    return allSteps.filter((step) => (allowed.size > 0 ? allowed.has(step.id) : true))
  }, [allSteps, workshopSteps])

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

  const handleCreateWorkshop = async () => {
    if (!newWorkshop?.code || !newWorkshop?.name) return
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
      const created = response.data as PlanSchemas['PlanWorkshopResponse']
      form.setFieldValue('workshop_id', created.id)
      setNewWorkshop(null)
    }
  }

  const handleCreateProduct = async () => {
    if (!newProduct?.code || !newProduct?.name) return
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
      const created = response.data as PlanSchemas['ProductCatalogResponse']
      form.setFieldValue('product_id', created.id)
      setNewProduct(null)
    }
  }

  const handleCreateStep = async () => {
    if (!newStep?.code || !newStep?.name || !productId) return
    const response = await savePlanStepMaster(null, {
      code: newStep.code,
      name: newStep.name,
      product_id: productId,
      step_type: 'intermediate',
      yield_rate: null,
      is_active: true,
      remark: null,
    })
    if (response.code === 200) {
      await queryClient.invalidateQueries({ queryKey: ['plan-master-steps-options'] })
      const created = response.data as PlanSchemas['PlanStepResponse']
      form.setFieldValue('step_id', created.id)
      setNewStep(null)
    }
  }

  const handleOk = async () => {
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
      }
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
        {!line && (
          <>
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
                  onChange={() => form.setFieldValue('step_id', undefined)}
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
              <div className="mb-3 flex flex-wrap items-end gap-2 rounded-[8px] border border-[var(--border-default)] p-2">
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
                <Button type="primary" size="small" onClick={handleCreateWorkshop}>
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
                  onChange={() => form.setFieldValue('step_id', undefined)}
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
              <div className="mb-3 flex flex-wrap items-end gap-2 rounded-[8px] border border-[var(--border-default)] p-2">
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
                <Button type="primary" size="small" onClick={handleCreateProduct}>
                  保存产品
                </Button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <Form.Item
                name="step_id"
                label="工序"
                rules={[{ required: true, message: '请选择工序' }]}
                className="mb-3 flex-1"
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择工序"
                  options={steps.map((step) => ({ value: step.id, label: `${step.code} ${step.name}` }))}
                />
              </Form.Item>
              <Button
                className="mb-3"
                disabled={!productId}
                onClick={() => setNewStep(newStep ? null : { code: '', name: '' })}
              >
                {newStep ? '取消新建' : '+ 新建工序'}
              </Button>
            </div>
            {newStep && (
              <div className="mb-3 flex flex-wrap items-end gap-2 rounded-[8px] border border-[var(--border-default)] p-2">
                <span className="text-[12px] text-[var(--text-tertiary)]">工序类型默认中间体，可在主数据页修改</span>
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
                <Button type="primary" size="small" onClick={handleCreateStep}>
                  保存工序
                </Button>
              </div>
            )}

            <Form.Item name="batch_size_id" label="批量配置" rules={[{ required: true, message: '请选择批量配置' }]}>
              <Select
                placeholder={workshopId && stepId ? '选择批量' : '请先选择车间与工序'}
                options={batchSizes.map((item) => ({
                  value: item.id,
                  label: `${item.batch_size_kg} KG/批 · ${item.effective_from} 生效`,
                }))}
              />
            </Form.Item>
          </>
        )}

        <div className="grid grid-cols-2 gap-4">
          <Form.Item name="plan_nature" label="计划性质" rules={[{ required: true }]}>
            <Select options={statusFilterOptions(PLAN_NATURE)} />
          </Form.Item>
          <Form.Item name="zero_status" label="零计划状态">
            <Select allowClear placeholder="全月 0 批时必选" options={statusFilterOptions(PLAN_ZERO_STATUS)} />
          </Form.Item>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Form.Item name="sort_order" label="排序">
            <Input type="number" />
          </Form.Item>
          <Form.Item name="row_note" label="行备注">
            <Input placeholder="链条/缺口差异说明写这里" />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  )
}
