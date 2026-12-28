'use client'

import { useEffect, useRef } from 'react'
import { Alert, DatePicker, Form, Input, Modal } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { getNextSalesPlanNo } from '@/actions/production'
import { unwrapResponse } from '@/lib/api/envelope'

type SalesSchemas = components['schemas']

export interface SalesPlanListModalProps {
  open: boolean
  inspect?: SalesSchemas['SalesPlanImportInspectResponse'] | null
  importFileName?: string | null
  submitting: boolean
  onCancel: () => void
  onSubmit: (payload: SalesSchemas['SalesPlanHeadCreate']) => void
}

export function SalesPlanListModal({
  open,
  inspect,
  importFileName,
  submitting,
  onCancel,
  onSubmit,
}: SalesPlanListModalProps) {
  const [form] = Form.useForm()
  const autoPlanNoRef = useRef('')
  const watchedMonth = Form.useWatch('plan_month', form) as Dayjs | undefined
  const monthKey = open && watchedMonth ? watchedMonth.format('YYYY-MM') : undefined
  const isImport = !!inspect

  // 参照生产计划：新建 / 导入时按月份取下一个编号预填（SAL-PLAN-YYYYMM-NNN），用户可手改；切月时手改过的编号保留
  const { data: nextPlanNo, isFetching: loadingNo } = useQuery({
    queryKey: ['sales-plan-next-no', monthKey],
    queryFn: async () => {
      const response = await getNextSalesPlanNo(monthKey ?? '')
      return response.code === 200 ? unwrapResponse<SalesSchemas['NextSalesPlanNoResponse']>(response).plan_no : null
    },
    enabled: Boolean(monthKey),
    staleTime: 0,
    gcTime: 0,
  })

  useEffect(() => {
    if (!open) return
    form.resetFields()
    autoPlanNoRef.current = ''
    if (inspect) {
      form.setFieldsValue({
        plan_no: inspect.plan_no,
        plan_month: dayjs(`${inspect.plan_month}-01`),
        remark: inspect.remark ?? '',
      })
      autoPlanNoRef.current = inspect.plan_no
    } else {
      form.setFieldsValue({ plan_month: dayjs() })
    }
  }, [open, inspect, form])

  useEffect(() => {
    if (!monthKey || !nextPlanNo) return
    const current = form.getFieldsValue()
    const manualEdited = current.plan_no && current.plan_no !== autoPlanNoRef.current
    if (!manualEdited) {
      form.setFieldsValue({ plan_no: nextPlanNo })
    }
    autoPlanNoRef.current = nextPlanNo
  }, [monthKey, nextPlanNo, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    onSubmit({
      plan_no: values.plan_no,
      plan_month: values.plan_month.format('YYYY-MM'),
      remark: values.remark || null,
    })
  }

  const blockImport = isImport && (inspect?.valid_line_count ?? 0) === 0
  const newCustomers = inspect?.new_customers ?? []
  const newSalespeople = inspect?.new_salespeople ?? []
  const newProducts = inspect?.new_products ?? []
  const hasAutoCreate = newCustomers.length > 0 || newSalespeople.length > 0 || newProducts.length > 0

  return (
    <Modal
      title={isImport ? '导入计划' : '新建销售计划'}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={submitting || loadingNo}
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
                可导入明细 {inspect.valid_line_count} 行 · 汇总 {inspect.summary_row_count} 行 · 跳过{' '}
                {inspect.skipped_rows} 行
                {blockImport ? '，未识别到可导入的明细数据' : ''}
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
              {newCustomers.length > 0 && <div>客户（{newCustomers.length}）：{newCustomers.join('、')}</div>}
              {newSalespeople.length > 0 && <div>业务员（{newSalespeople.length}）：{newSalespeople.join('、')}</div>}
              {newProducts.length > 0 && <div>产品（{newProducts.length}）：{newProducts.join('；')}</div>}
            </div>
          }
        />
      )}
      <Form form={form} layout="vertical">
        <Form.Item
          name="plan_no"
          label="计划编号"
          rules={[{ required: true, message: '请输入计划编号' }]}
        >
          <Input placeholder="SAL-PLAN-YYYYMM-000" />
        </Form.Item>
        <Form.Item
          name="plan_month"
          label="计划月份"
          rules={[{ required: true, message: '请选择计划月份' }]}
        >
          <DatePicker picker="month" style={{ width: '100%' }} format="YYYY-MM" placeholder="选择月份" />
        </Form.Item>
        <Form.Item name="remark" label="备注">
          <Input.TextArea rows={3} placeholder="备注" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
