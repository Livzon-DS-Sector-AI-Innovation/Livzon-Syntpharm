'use client'

import { useEffect, useRef } from 'react'
import { Alert, Form, Modal } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { getNextPlanNo, getPreviousLockedPlan } from '@/actions/production'
import { unwrapResponse } from '@/lib/api/envelope'
import { PlanHeadFormFields, planHeadFormValuesToPayload, planHeadToFormValues, type PlanHeadFormValues } from './PlanHeadFormFields'

type PlanSchemas = components['schemas']
type PlanReference = PlanSchemas['PlanReferenceResponse']

export interface PlanListModalProps {
  open: boolean
  plan: PlanSchemas['PlanHeadResponse'] | null
  inspect?: PlanSchemas['PlanImportInspectResponse'] | null
  importFileName?: string | null
  submitting: boolean
  onCancel: () => void
  onSubmit: (payload: PlanSchemas['PlanHeadCreate']) => void
}

interface AutoValues {
  plan_no?: string
  plan_name?: string
  period_start?: string
  period_end?: string
}

function monthBounds(month: string) {
  const start = dayjs(`${month}-01`)
  return { start: start.startOf('month'), end: start.endOf('month') }
}

export function PlanListModal({
  open,
  plan,
  inspect,
  importFileName,
  submitting,
  onCancel,
  onSubmit,
}: PlanListModalProps) {
  const [form] = Form.useForm<PlanHeadFormValues>()
  const autoRef = useRef<AutoValues>({})
  const isImport = !!inspect
  const isEdit = !!plan
  const showPlanMonth = !isEdit
  const watchedMonth = Form.useWatch('plan_month', form) as Dayjs | undefined
  const selectedMonth = watchedMonth ? watchedMonth.format('YYYY-MM') : dayjs().format('YYYY-MM')
  const autoFillEnabled = open && !isEdit && !isImport

  const { data: nextNo, isFetching: loadingNextNo } = useQuery({
    queryKey: ['production-plan-next-no', selectedMonth],
    queryFn: async () => unwrapResponse<PlanSchemas['NextPlanNoResponse']>(await getNextPlanNo(selectedMonth)),
    enabled: autoFillEnabled,
    staleTime: 0,
    gcTime: 0,
  })

  const { data: referencePlan = null } = useQuery({
    queryKey: ['production-plan-previous-locked', selectedMonth],
    queryFn: async () => unwrapResponse<PlanReference | null>(await getPreviousLockedPlan(selectedMonth)),
    enabled: autoFillEnabled,
    staleTime: 0,
    gcTime: 0,
  })

  useEffect(() => {
    if (!open) return
    form.resetFields()
    autoRef.current = {}
    if (inspect) {
      form.setFieldsValue({
        plan_no: inspect.plan_no,
        plan_name: inspect.plan_name,
        plan_month: dayjs(`${inspect.plan_month}-01`),
        period_start: dayjs(inspect.period_start),
        period_end: dayjs(inspect.period_end),
        period_type: inspect.period_type,
        notes: '',
      })
      autoRef.current = {
        plan_no: inspect.plan_no,
        plan_name: inspect.plan_name,
        period_start: inspect.period_start,
        period_end: inspect.period_end,
      }
      return
    }
    form.setFieldsValue(planHeadToFormValues(plan))
  }, [open, plan, inspect, form])

  useEffect(() => {
    if (!autoFillEnabled || !nextNo) return
    const month = selectedMonth
    const current = form.getFieldsValue()
    const prev = autoRef.current
    const bounds = monthBounds(month)
    const start = bounds.start.format('YYYY-MM-DD')
    const end = bounds.end.format('YYYY-MM-DD')
    const keepPlanNo = current.plan_no && current.plan_no !== prev.plan_no ? current.plan_no : null
    const keepPlanName = current.plan_name && current.plan_name !== prev.plan_name ? current.plan_name : null
    const keepPeriodStart =
      current.period_start && current.period_start.format('YYYY-MM-DD') !== prev.period_start
        ? current.period_start
        : null
    const keepPeriodEnd =
      current.period_end && current.period_end.format('YYYY-MM-DD') !== prev.period_end ? current.period_end : null
    form.setFieldsValue({
      plan_month: dayjs(`${month}-01`),
      plan_no: keepPlanNo ?? nextNo.plan_no,
      plan_name: keepPlanName ?? nextNo.plan_name,
      period_start: keepPeriodStart ?? bounds.start,
      period_end: keepPeriodEnd ?? bounds.end,
      period_type: 'natural_month',
    })
    autoRef.current = {
      plan_no: nextNo.plan_no,
      plan_name: nextNo.plan_name,
      period_start: start,
      period_end: end,
    }
  }, [autoFillEnabled, nextNo, selectedMonth, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    onSubmit({
      ...planHeadFormValuesToPayload(values),
      copy_from_previous: !isEdit && !isImport,
    })
  }

  const importableRows = inspect ? (inspect.new_rows ?? 0) + (inspect.matched_rows ?? 0) : 0
  const blockImport = isImport && importableRows === 0
  const newWorkshops = inspect?.new_workshops ?? []
  const newSteps = inspect?.new_steps ?? []
  const newBatchSizes = inspect?.new_batch_sizes ?? []
  const hasAutoCreate = newWorkshops.length > 0 || newSteps.length > 0 || newBatchSizes.length > 0
  const title = isEdit ? '编辑生产计划' : isImport ? '导入计划' : '新建生产计划'

  return (
    <Modal
      title={title}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={submitting || loadingNextNo}
      width={560}
      okText={isImport ? '创建并导入' : '确认'}
      cancelText="取消"
      okButtonProps={{ disabled: blockImport }}
      destroyOnHidden
    >
      {isImport && inspect && (
        <Alert
          className="mb-4"
          type={blockImport ? 'error' : 'info'}
          showIcon
          message={`已识别表格：${importFileName ?? inspect.file_name ?? ''}（${inspect.plan_month}）`}
          description={
            <div className="space-y-1 text-[length:var(--fs-caption)]">
              <div>
                识别周期 {inspect.period_start} ~ {inspect.period_end} · 可导入 {importableRows} 行（新增{' '}
                {inspect.new_rows ?? 0} / 跳过 {inspect.skipped_rows ?? 0}）· 批数 {inspect.cell_count ?? 0} 格 /
                备注 {inspect.note_count ?? 0} 条 / 事件 {inspect.event_count ?? 0} 个
                {blockImport ? '，未识别到可导入的计划行，请先完善主数据' : ''}
              </div>
              {(inspect.issues?.length ?? 0) > 0 && (
                <div className="max-h-24 overflow-auto text-[var(--sem-warning)]">
                  {(inspect.issues ?? []).map((issue, index) => (
                    <div key={`${issue.row_num ?? 'x'}-${index}`}>
                      {issue.row_num ? `第 ${issue.row_num} 行：` : ''}
                      {issue.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          }
        />
      )}
      {isImport && inspect && hasAutoCreate && (
        <Alert
          className="mb-4"
          type="warning"
          showIcon
          message="以下主数据不存在，确认后将自动新增"
          description={
            <div className="max-h-40 space-y-1 overflow-auto text-[length:var(--fs-caption)]">
              {newWorkshops.length > 0 && <div>车间（{newWorkshops.length}）：{newWorkshops.join('、')}</div>}
              {newSteps.length > 0 && <div>工序（{newSteps.length}）：{newSteps.join('、')}</div>}
              {newBatchSizes.length > 0 && <div>批量配置（{newBatchSizes.length}）：{newBatchSizes.join('；')}</div>}
            </div>
          }
        />
      )}
      {!isEdit && !isImport && referencePlan && (
        <Alert
          className="mb-4"
          type="info"
          showIcon
          message="已参考上月锁定计划"
          description={
            <div className="space-y-1 text-[length:var(--fs-caption)]">
              <div>
                {referencePlan.plan_name || '—'}（{referencePlan.plan_no}）· 周期 {referencePlan.period_start} ~{' '}
                {referencePlan.period_end}
              </div>
              <div>
                将复制其 {referencePlan.line_count} 行车间/工序/批量/计划性质行结构；批数、备注与占产事件不带入，可在新计划中继续调整。
              </div>
            </div>
          }
        />
      )}
      <Form form={form} layout="vertical">
        <PlanHeadFormFields plan={plan} showPlanMonth={showPlanMonth} />
      </Form>
    </Modal>
  )
}
