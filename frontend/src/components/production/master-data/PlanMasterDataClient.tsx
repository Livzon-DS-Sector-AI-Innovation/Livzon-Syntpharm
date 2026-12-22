'use client'

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Tabs } from 'antd'

import { StatusBadge } from '@/components/ui'
import type { StatusMap } from '@/lib/design'
import { queryKeys } from '@/lib/query/keys'
import { PERM } from '@/lib/permissions/codes'
import {
  CUSTOMER_TYPE,
  PLAN_BLOCK,
  PLAN_STEP_TYPE,
  PRODUCT_STANDARD,
  PRODUCT_TYPE,
  STEP_BATCH_SIZE_STATUS,
  productionStatusMeta,
  statusFilterOptions,
} from '@/lib/production/status-map'
import {
  fetchCustomers,
  fetchPlanSteps,
  fetchPlanStepLinks,
  fetchPlanWorkshops,
  fetchPlanWorkshopSteps,
  fetchProductCatalog,
  fetchSalespeople,
  fetchStepBatchSizes,
} from '@/lib/api/client/production'
import {
  createPlanWorkshopStepMaster,
  deleteCustomerMaster,
  deletePlanStepLinkMaster,
  deletePlanStepMaster,
  deletePlanWorkshopMaster,
  deletePlanWorkshopStepMaster,
  deleteProductCatalogMaster,
  deleteSalespersonMaster,
  deleteStepBatchSizeMaster,
  saveCustomerMaster,
  savePlanStepLinkMaster,
  savePlanStepMaster,
  savePlanWorkshopMaster,
  saveProductCatalogMaster,
  saveSalespersonMaster,
  saveStepBatchSizeMaster,
} from '@/actions/production'
import type { components } from '@/types/generated/schema'
import { MasterEntityPanel, dateValue, type MasterEntityConfig } from './MasterEntityPanel'

type Schemas = components['schemas']
type Workshop = Schemas['PlanWorkshopResponse']
type Step = Schemas['PlanStepResponse']
type WorkshopStep = Schemas['PlanWorkshopStepResponse']
type StepLink = Schemas['PlanStepLinkResponse']
type Product = Schemas['ProductCatalogResponse']
type Customer = Schemas['CustomerCatalogResponse']
type Salesperson = Schemas['SalespersonResponse']
type BatchSize = Schemas['StepBatchSizeResponse']

function activeBadge(value: boolean) {
  return <StatusBadge tone={value ? 'success' : 'neutral'}>{value ? '启用' : '停用'}</StatusBadge>
}

function enumBadge(map: StatusMap<string>, value: string | null | undefined) {
  const meta = productionStatusMeta(map, value)
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
}

const text = (value: string | null | undefined) => value || '—'

/** 模块配置 →「计划主数据」页签：8 组主数据的维护界面。 */
export function PlanMasterDataClient({ embedded: _embedded }: { embedded?: boolean }) {
  const workshopsQuery = useQuery({
    queryKey: queryKeys.planMasterWorkshops,
    queryFn: () => fetchPlanWorkshops(),
  })
  const stepsQuery = useQuery({ queryKey: queryKeys.planMasterSteps, queryFn: () => fetchPlanSteps() })
  const productsQuery = useQuery({ queryKey: queryKeys.planMasterProducts, queryFn: () => fetchProductCatalog() })

  const workshopOptions = useMemo(
    () => (workshopsQuery.data?.items ?? []).map((item) => ({ value: item.id, label: `${item.code} ${item.name}` })),
    [workshopsQuery.data],
  )
  const stepOptions = useMemo(
    () => (stepsQuery.data?.items ?? []).map((item) => ({ value: item.id, label: `${item.code} ${item.name}` })),
    [stepsQuery.data],
  )
  const productOptions = useMemo(
    () =>
      (productsQuery.data?.items ?? []).map((item) => ({
        value: item.id,
        label: `${item.code} ${item.name}（${productionStatusMeta(PRODUCT_STANDARD, item.standard).label}）`,
      })),
    [productsQuery.data],
  )

  const productLabel = useMemo(() => {
    const map = new Map<string, string>()
    ;(productsQuery.data?.items ?? []).forEach((item) => map.set(item.id, item.name))
    return map
  }, [productsQuery.data])

  const workshopLabel = useMemo(() => {
    const map = new Map<string, string>()
    ;(workshopsQuery.data?.items ?? []).forEach((item) => map.set(item.id, `${item.code} ${item.name}`))
    return map
  }, [workshopsQuery.data])

  const stepLabel = useMemo(() => {
    const map = new Map<string, string>()
    ;(stepsQuery.data?.items ?? []).forEach((item) => map.set(item.id, `${item.code} ${item.name}`))
    return map
  }, [stepsQuery.data])

  const newWorkshop: MasterEntityConfig<Workshop> = {
    key: 'workshops',
    label: '车间',
    addLabel: '新增车间',
    hint: '车间是计划矩阵的行维度之一；头孢 / 非头孢影响计划表分区。',
    queryKey: queryKeys.planMasterWorkshops,
    permissions: {
      create: PERM.workshopsCreate,
      update: PERM.workshopsUpdate,
      delete: PERM.workshopsDelete,
    },
    fetchItems: () => fetchPlanWorkshops(),
    save: (id, payload) => savePlanWorkshopMaster(id, payload as Schemas['PlanWorkshopUpsert']),
    remove: (id) => deletePlanWorkshopMaster(id),
    fields: [
      { name: 'code', label: '车间编码', kind: 'text', required: true, maxLength: 16 },
      { name: 'name', label: '车间名称', kind: 'text', required: true },
      {
        name: 'block',
        label: '区块',
        kind: 'select',
        required: true,
        options: statusFilterOptions(PLAN_BLOCK),
      },
      { name: 'clean_grade', label: '洁净级别', kind: 'text', maxLength: 32 },
      { name: 'sort_order', label: '排序', kind: 'number', precision: 0 },
      { name: 'is_active', label: '启用', kind: 'switch' },
      { name: 'remark', label: '备注', kind: 'textarea' },
    ],
    defaults: { block: 'non_cephalosporin', sort_order: 0, is_active: true },
    toValues: (record) => ({ ...record }),
    toPayload: (values) => ({
      code: values.code,
      name: values.name,
      block: values.block,
      clean_grade: values.clean_grade ?? null,
      sort_order: Number(values.sort_order ?? 0),
      is_active: Boolean(values.is_active),
      remark: values.remark ?? null,
    }),
    deleteHint: '软删除；已被工序或批量配置引用时不允许删除',
    columns: [
      { title: '车间编码', dataIndex: 'code', key: 'code', width: 120 },
      { title: '车间名称', dataIndex: 'name', key: 'name', width: 200 },
      { title: '区块', dataIndex: 'block', key: 'block', width: 100, render: (value: string) => enumBadge(PLAN_BLOCK, value) },
      { title: '洁净级别', dataIndex: 'clean_grade', key: 'clean_grade', width: 110, render: text },
      { title: '排序', dataIndex: 'sort_order', key: 'sort_order', width: 80 },
      { title: '状态', dataIndex: 'is_active', key: 'is_active', width: 90, render: (value: boolean) => activeBadge(value) },
      { title: '更新时间', dataIndex: 'updated_at', key: 'updated_at', width: 170, render: (value: string | null) => (value ? new Date(value).toLocaleString('zh-CN') : '—') },
    ],
  }

  const newStep: MasterEntityConfig<Step> = {
    key: 'steps',
    label: '工序',
    addLabel: '新增工序',
    hint: '工序的产出物指向产品档案；收率与工序链共同决定下游可折算批数。',
    queryKey: queryKeys.planMasterSteps,
    permissions: { create: PERM.planStepsCreate, update: PERM.planStepsUpdate, delete: PERM.planStepsDelete },
    fetchItems: () => fetchPlanSteps(),
    save: (id, payload) => savePlanStepMaster(id, payload as Schemas['PlanStepUpsert']),
    remove: (id) => deletePlanStepMaster(id),
    fields: [
      { name: 'code', label: '工序编码', kind: 'text', required: true, maxLength: 64 },
      { name: 'name', label: '工序名称', kind: 'text', required: true },
      { name: 'product_id', label: '产出物', kind: 'select', required: true, options: productOptions },
      { name: 'step_type', label: '产出类型', kind: 'select', required: true, options: statusFilterOptions(PLAN_STEP_TYPE) },
      { name: 'yield_rate', label: '收率（0-1）', kind: 'number', precision: 4, min: 0, help: '如 0.85 表示 85%' },
      { name: 'is_active', label: '启用', kind: 'switch' },
      { name: 'remark', label: '备注', kind: 'textarea' },
    ],
    defaults: { step_type: 'intermediate', unit: 'KG', is_active: true },
    toValues: (record) => ({ ...record, yield_rate: record.yield_rate ?? undefined }),
    toPayload: (values) => ({
      code: values.code,
      name: values.name,
      product_id: values.product_id,
      step_type: values.step_type,
      yield_rate: values.yield_rate ?? null,
      is_active: Boolean(values.is_active),
      remark: values.remark ?? null,
    }),
    deleteHint: '软删除；已被车间可用工序、工序链或批量配置引用时不允许删除',
    columns: [
      { title: '工序编码', dataIndex: 'code', key: 'code', width: 140 },
      { title: '工序名称', dataIndex: 'name', key: 'name', width: 200 },
      {
        title: '产出物',
        dataIndex: 'product_id',
        key: 'product_id',
        width: 200,
        render: (value: string) => text(productLabel.get(value)),
      },
      { title: '产出类型', dataIndex: 'step_type', key: 'step_type', width: 110, render: (value: string) => enumBadge(PLAN_STEP_TYPE, value) },
      { title: '收率', dataIndex: 'yield_rate', key: 'yield_rate', width: 100, render: (value: string | null) => text(value) },
      { title: '状态', dataIndex: 'is_active', key: 'is_active', width: 90, render: (value: boolean) => activeBadge(value) },
    ],
  }

  const newWorkshopStep: MasterEntityConfig<WorkshopStep> = {
    key: 'workshop-steps',
    label: '车间可用工序',
    addLabel: '新增车间可用工序',
    hint: '只有在这里绑定过的工序，才能在对应车间的计划矩阵里录入批数。',
    queryKey: queryKeys.planMasterWorkshopSteps,
    permissions: { create: PERM.workshopStepsCreate, delete: PERM.workshopStepsDelete },
    fetchItems: () => fetchPlanWorkshopSteps(),
    save: (_id, payload) => createPlanWorkshopStepMaster(payload as Schemas['PlanWorkshopStepUpsert']),
    remove: (id) => deletePlanWorkshopStepMaster(id),
    fields: [
      { name: 'workshop_id', label: '车间', kind: 'select', required: true, options: workshopOptions },
      { name: 'step_id', label: '工序', kind: 'select', required: true, options: stepOptions },
    ],
    defaults: {},
    toValues: (record) => ({ ...record }),
    toPayload: (values) => ({ workshop_id: values.workshop_id, step_id: values.step_id }),
    deleteHint: '解除绑定后该车间不再能录入此工序',
    columns: [
      {
        title: '车间',
        dataIndex: 'workshop_id',
        key: 'workshop_id',
        width: 220,
        render: (value: string) => text(workshopLabel.get(value)),
      },
      { title: '工序', dataIndex: 'step_id', key: 'step_id', width: 220, render: (value: string) => text(stepLabel.get(value)) },
    ],
  }

  const newStepLink: MasterEntityConfig<StepLink> = {
    key: 'step-links',
    label: '工序链',
    addLabel: '新增工序链',
    hint: '下游每生产一批需耗用的上游 KG；与收率一起用于链条批数校验。',
    queryKey: queryKeys.planMasterStepLinks,
    permissions: { create: PERM.stepLinksCreate, update: PERM.stepLinksUpdate, delete: PERM.stepLinksDelete },
    fetchItems: () => fetchPlanStepLinks(),
    save: (id, payload) => savePlanStepLinkMaster(id, payload as Schemas['PlanStepLinkUpsert']),
    remove: (id) => deletePlanStepLinkMaster(id),
    fields: [
      { name: 'upstream_step_id', label: '上游工序', kind: 'select', required: true, options: stepOptions },
      { name: 'downstream_step_id', label: '下游工序', kind: 'select', required: true, options: stepOptions },
      { name: 'consumption_kg_per_batch', label: '下游每批耗用（KG）', kind: 'number', required: true, precision: 2, min: 0 },
      { name: 'remark', label: '备注', kind: 'textarea' },
    ],
    defaults: {},
    toValues: (record) => ({ ...record }),
    toPayload: (values) => ({
      upstream_step_id: values.upstream_step_id,
      downstream_step_id: values.downstream_step_id,
      consumption_kg_per_batch: values.consumption_kg_per_batch,
      remark: values.remark ?? null,
    }),
    deleteHint: '删除后链条校验不再考虑这条前后道关系',
    columns: [
      {
        title: '上游工序',
        dataIndex: 'upstream_step_id',
        key: 'upstream_step_id',
        width: 220,
        render: (value: string) => text(stepLabel.get(value)),
      },
      {
        title: '下游工序',
        dataIndex: 'downstream_step_id',
        key: 'downstream_step_id',
        width: 220,
        render: (value: string) => text(stepLabel.get(value)),
      },
      { title: '每批耗用（KG）', dataIndex: 'consumption_kg_per_batch', key: 'consumption_kg_per_batch', width: 140 },
      { title: '备注', dataIndex: 'remark', key: 'remark', render: text },
    ],
  }

  const newProduct: MasterEntityConfig<Product> = {
    key: 'products',
    label: '产品档案',
    addLabel: '新增产品',
    hint: '品名 + 标准是销售计划的小计口径；单位固定 KG。',
    queryKey: queryKeys.planMasterProducts,
    permissions: {
      create: PERM.productCatalogCreate,
      update: PERM.productCatalogUpdate,
      delete: PERM.productCatalogDelete,
    },
    fetchItems: () => fetchProductCatalog(),
    save: (id, payload) => saveProductCatalogMaster(id, payload as Schemas['ProductCatalogUpsert']),
    remove: (id) => deleteProductCatalogMaster(id),
    fields: [
      { name: 'code', label: '产品编码', kind: 'text', required: true, maxLength: 64 },
      { name: 'name', label: '品名', kind: 'text', required: true },
      { name: 'standard', label: '标准', kind: 'select', required: true, options: statusFilterOptions(PRODUCT_STANDARD) },
      { name: 'spec', label: '规格', kind: 'text' },
      { name: 'product_type', label: '产品类型', kind: 'select', required: true, options: statusFilterOptions(PRODUCT_TYPE) },
      { name: 'block', label: '区块', kind: 'select', required: true, options: statusFilterOptions(PLAN_BLOCK) },
      { name: 'is_active', label: '启用', kind: 'switch' },
      { name: 'remark', label: '备注', kind: 'textarea' },
    ],
    defaults: { standard: 'internal_normal', product_type: 'finished', block: 'non_cephalosporin', is_active: true },
    toValues: (record) => ({ ...record }),
    toPayload: (values) => ({
      code: values.code,
      name: values.name,
      standard: values.standard,
      spec: values.spec ?? null,
      product_type: values.product_type,
      block: values.block,
      is_active: Boolean(values.is_active),
      remark: values.remark ?? null,
    }),
    deleteHint: '软删除；已被工序引用时不允许删除',
    columns: [
      { title: '产品编码', dataIndex: 'code', key: 'code', width: 140 },
      { title: '品名', dataIndex: 'name', key: 'name', width: 200 },
      { title: '标准', dataIndex: 'standard', key: 'standard', width: 130, render: (value: string) => enumBadge(PRODUCT_STANDARD, value) },
      { title: '规格', dataIndex: 'spec', key: 'spec', width: 140, render: text },
      { title: '类型', dataIndex: 'product_type', key: 'product_type', width: 100, render: (value: string) => enumBadge(PRODUCT_TYPE, value) },
      { title: '区块', dataIndex: 'block', key: 'block', width: 100, render: (value: string) => enumBadge(PLAN_BLOCK, value) },
      { title: '状态', dataIndex: 'is_active', key: 'is_active', width: 90, render: (value: boolean) => activeBadge(value) },
    ],
  }

  const newCustomer: MasterEntityConfig<Customer> = {
    key: 'customers',
    label: '客户',
    addLabel: '新增客户',
    hint: '内供 / 关联方 / 自用客户不计对外销量；客户类型决定销售汇总的归集口径。',
    queryKey: queryKeys.planMasterCustomers,
    permissions: { create: PERM.customersCreate, update: PERM.customersUpdate, delete: PERM.customersDelete },
    fetchItems: () => fetchCustomers(),
    save: (id, payload) => saveCustomerMaster(id, payload as Schemas['CustomerCatalogUpsert']),
    remove: (id) => deleteCustomerMaster(id),
    fields: [
      { name: 'code', label: '客户编码', kind: 'text', required: true, maxLength: 64 },
      { name: 'name', label: '客户名称', kind: 'text', required: true },
      { name: 'customer_type', label: '客户类型', kind: 'select', required: true, options: statusFilterOptions(CUSTOMER_TYPE) },
      { name: 'is_active', label: '启用', kind: 'switch' },
      { name: 'remark', label: '备注', kind: 'textarea' },
    ],
    defaults: { customer_type: 'external', is_active: true },
    toValues: (record) => ({ ...record }),
    toPayload: (values) => ({
      code: values.code,
      name: values.name,
      customer_type: values.customer_type,
      is_active: Boolean(values.is_active),
      remark: values.remark ?? null,
    }),
    deleteHint: '软删除后销售明细不能再选择该客户',
    columns: [
      { title: '客户编码', dataIndex: 'code', key: 'code', width: 140 },
      { title: '客户名称', dataIndex: 'name', key: 'name', width: 240 },
      { title: '类型', dataIndex: 'customer_type', key: 'customer_type', width: 110, render: (value: string) => enumBadge(CUSTOMER_TYPE, value) },
      { title: '状态', dataIndex: 'is_active', key: 'is_active', width: 90, render: (value: boolean) => activeBadge(value) },
    ],
  }

  const newSalesperson: MasterEntityConfig<Salesperson> = {
    key: 'salespeople',
    label: '业务员',
    addLabel: '新增业务员',
    hint: '外部业务员没有系统账号，只登记姓名；关联系统账号后可显示头像。',
    queryKey: queryKeys.planMasterSalespeople,
    permissions: {
      create: PERM.salespeopleCreate,
      update: PERM.salespeopleUpdate,
      delete: PERM.salespeopleDelete,
    },
    fetchItems: () => fetchSalespeople(),
    save: (id, payload) => saveSalespersonMaster(id, payload as Schemas['SalespersonUpsert']),
    remove: (id) => deleteSalespersonMaster(id),
    fields: [
      { name: 'name', label: '姓名', kind: 'text', required: true, maxLength: 64 },
      { name: 'identity_user_id', label: '关联系统账号', kind: 'person', help: '外部业务员留空' },
      { name: 'is_external', label: '外部业务员', kind: 'switch' },
      { name: 'is_active', label: '启用', kind: 'switch' },
      { name: 'remark', label: '备注', kind: 'textarea' },
    ],
    defaults: { is_external: true, is_active: true },
    toValues: (record) => ({ ...record, identity_user_id: record.identity_user_id ?? null }),
    toPayload: (values) => ({
      name: values.name,
      identity_user_id: values.identity_user_id || null,
      is_external: Boolean(values.is_external),
      is_active: Boolean(values.is_active),
      remark: values.remark ?? null,
    }),
    deleteHint: '软删除后销售明细不能再选择该业务员',
    columns: [
      { title: '姓名', dataIndex: 'name', key: 'name', width: 160 },
      { title: '类型', dataIndex: 'is_external', key: 'is_external', width: 110, render: (value: boolean) => <StatusBadge tone={value ? 'neutral' : 'info'}>{value ? '外部' : '内部'}</StatusBadge> },
      { title: '关联账号', dataIndex: 'identity_user_id', key: 'identity_user_id', width: 200, render: (value: string | null) => text(value) },
      { title: '状态', dataIndex: 'is_active', key: 'is_active', width: 90, render: (value: boolean) => activeBadge(value) },
    ],
  }

  const newBatchSize: MasterEntityConfig<BatchSize> = {
    key: 'batch-sizes',
    label: '批量与日批上限',
    addLabel: '新增批量配置',
    hint: '按「车间 + 工序 + 设备」维护，按生效日期留版本；计划页只显示批量，不显示日批上限。',
    notice: '日批上限仅在此页维护，用于计划矩阵超额拦截。',
    queryKey: queryKeys.planMasterBatchSizes,
    permissions: { create: PERM.batchSizesCreate, update: PERM.batchSizesUpdate, delete: PERM.batchSizesDelete },
    fetchItems: () => fetchStepBatchSizes(),
    save: (id, payload) => saveStepBatchSizeMaster(id, payload as Schemas['StepBatchSizeUpsert']),
    remove: (id) => deleteStepBatchSizeMaster(id),
    fields: [
      { name: 'workshop_id', label: '车间', kind: 'select', required: true, options: workshopOptions },
      { name: 'step_id', label: '工序', kind: 'select', required: true, options: stepOptions },
      { name: 'equipment_code', label: '设备编码', kind: 'text', maxLength: 64, help: '选填；同一车间同一工序可按设备区分批量' },
      { name: 'equipment_name', label: '设备名称', kind: 'text', maxLength: 128 },
      { name: 'batch_size_kg', label: '批量（KG）', kind: 'number', required: true, precision: 2, min: 0 },
      { name: 'daily_batch_limit', label: '日批上限', kind: 'number', required: true, precision: 0, min: 1 },
      { name: 'status', label: '状态', kind: 'select', required: true, options: statusFilterOptions(STEP_BATCH_SIZE_STATUS) },
      { name: 'effective_from', label: '生效日期', kind: 'date', required: true },
      { name: 'remark', label: '备注', kind: 'textarea' },
    ],
    defaults: { status: 'draft' },
    toValues: (record) => ({ ...record, effective_from: record.effective_from ?? undefined }),
    toPayload: (values) => ({
      workshop_id: values.workshop_id,
      step_id: values.step_id,
      equipment_code: values.equipment_code ?? null,
      equipment_name: values.equipment_name ?? null,
      batch_size_kg: values.batch_size_kg,
      daily_batch_limit: Number(values.daily_batch_limit),
      status: values.status,
      effective_from: dateValue(values.effective_from),
      remark: values.remark ?? null,
    }),
    deleteHint: '软删除后该版本的批量与日批上限不再参与校验',
    columns: [
      {
        title: '车间',
        dataIndex: 'workshop_id',
        key: 'workshop_id',
        width: 200,
        render: (value: string) => text(workshopLabel.get(value)),
      },
      { title: '工序', dataIndex: 'step_id', key: 'step_id', width: 200, render: (value: string) => text(stepLabel.get(value)) },
      { title: '设备', dataIndex: 'equipment_name', key: 'equipment_name', width: 160, render: (value: string | null, record) => text(value ?? record.equipment_code) },
      { title: '批量（KG）', dataIndex: 'batch_size_kg', key: 'batch_size_kg', width: 110 },
      { title: '日批上限', dataIndex: 'daily_batch_limit', key: 'daily_batch_limit', width: 110 },
      { title: '状态', dataIndex: 'status', key: 'status', width: 100, render: (value: string) => enumBadge(STEP_BATCH_SIZE_STATUS, value) },
      { title: '生效日期', dataIndex: 'effective_from', key: 'effective_from', width: 120 },
    ],
  }

  const tabs = [
    { key: 'workshops', label: '车间', children: <MasterEntityPanel config={newWorkshop} /> },
    { key: 'steps', label: '工序', children: <MasterEntityPanel config={newStep} /> },
    { key: 'workshop-steps', label: '车间可用工序', children: <MasterEntityPanel config={newWorkshopStep} /> },
    { key: 'step-links', label: '工序链', children: <MasterEntityPanel config={newStepLink} /> },
    { key: 'products', label: '产品档案', children: <MasterEntityPanel config={newProduct} /> },
    { key: 'customers', label: '客户', children: <MasterEntityPanel config={newCustomer} /> },
    { key: 'salespeople', label: '业务员', children: <MasterEntityPanel config={newSalesperson} /> },
    { key: 'batch-sizes', label: '批量与日批上限', children: <MasterEntityPanel config={newBatchSize} /> },
  ]

  return <Tabs items={tabs} destroyOnHidden={false} />
}

export default PlanMasterDataClient
