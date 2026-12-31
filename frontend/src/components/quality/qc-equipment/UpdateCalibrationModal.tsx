'use client'

import { useMemo, useRef, useState } from 'react'
import { Alert, Button, Col, DatePicker, Form, Input, Modal, Row, Space } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import { recordQcEquipmentCalibrationAction } from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { fetchQcEquipmentSettingsClient } from '@/lib/api/client/qc-equipment'
import { queryKeys } from '@/lib/query/keys'
import type { QcCalibrationDashboardItem } from '@/types/qc-equipment'

interface UpdateCalibrationModalProps {
  open: boolean
  record: QcCalibrationDashboardItem | null
  calType: 'external' | 'internal'
  onClose: () => void
  onSuccess: () => void
}

function computeDeviationWarning(
  label: string,
  warnDays: number,
  lastDate?: Dayjs | null,
  nextDate?: Dayjs | null,
  cycleMonths?: number | null,
): string | null {
  if (!lastDate || !nextDate) return null
  if (nextDate.isBefore(lastDate, 'day')) {
    return `${label}下次校准时间早于上次校准时间，请核对`
  }
  if (!cycleMonths || cycleMonths <= 0) return null
  const expected = lastDate.add(cycleMonths, 'month')
  const diff = Math.min(
    Math.abs(nextDate.diff(expected, 'day')),
    Math.abs(nextDate.diff(expected.subtract(1, 'day'), 'day')),
  )
  if (diff > warnDays) {
    return `${label}下次校准时间与按 ${cycleMonths} 个月推算日期（${expected.format('YYYY-MM-DD')}）相差 ${diff} 天（仅提示，仍可保存）`
  }
  return null
}

function UpdateCalibrationFormBody({
  record,
  calType,
  onClose,
  onSuccess,
}: {
  record: QcCalibrationDashboardItem
  calType: 'external' | 'internal'
  onClose: () => void
  onSuccess: () => void
}) {
  const { message } = useAppError()
  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<unknown>(null)
  const userEditedNextRef = useRef(false)

  const { data: qcSettings } = useQuery({
    queryKey: queryKeys.qcEquipmentSettings,
    queryFn: fetchQcEquipmentSettingsClient,
    staleTime: 60_000,
  })
  const warnDays = qcSettings?.cycle_deviation_warn_days ?? 15

  const lastDate = Form.useWatch('last_cal_date', form) as Dayjs | null | undefined
  const nextDate = Form.useWatch('next_cal_date', form) as Dayjs | null | undefined

  const calLabel = calType === 'external' ? '外部校准' : '内部校准'
  const deviationWarning = useMemo(
    () =>
      computeDeviationWarning(calLabel, warnDays, lastDate, nextDate, record.cal_cycle_months),
    [calLabel, warnDays, lastDate, nextDate, record.cal_cycle_months],
  )

  const initialValues = useMemo(
    () => ({
      last_cal_date: record.last_cal_date ? dayjs(record.last_cal_date) : null,
      next_cal_date: record.next_cal_date ? dayjs(record.next_cal_date) : null,
      cal_agency: record.cal_agency ?? undefined,
      cal_basis: record.cal_basis ?? undefined,
      cal_params: record.cal_params ?? undefined,
    }),
    [record],
  )

  const handleAutoCalc = () => {
    const base = form.getFieldValue('last_cal_date') as Dayjs | null
    const months = record.cal_cycle_months
    if (!base || !months) {
      message.warning('请先填写上次校准时间（且设备需已设置校准周期）')
      return
    }
    form.setFieldValue('next_cal_date', base.add(months, 'month'))
    userEditedNextRef.current = false
  }

  const handleValuesChange = (changedValues: Record<string, unknown>) => {
    if ('next_cal_date' in changedValues) {
      const nextVal = changedValues.next_cal_date as Dayjs | null | undefined
      userEditedNextRef.current = Boolean(nextVal && dayjs.isDayjs(nextVal))
      return
    }
    if ('last_cal_date' in changedValues) {
      const base = changedValues.last_cal_date as Dayjs | null | undefined
      const months = record.cal_cycle_months
      if (!userEditedNextRef.current && base && dayjs.isDayjs(base) && months && months > 0) {
        form.setFieldValue('next_cal_date', base.add(months, 'month'))
      }
    }
  }

  const handleFinish = async (values: {
    last_cal_date?: Dayjs | null
    next_cal_date?: Dayjs | null
    cal_agency?: string
    cal_basis?: string
    cal_params?: string
  }) => {
    setSubmitting(true)
    setSubmitError(null)
    try {
      const saved = await recordQcEquipmentCalibrationAction(record.equipment_id, {
        cal_type: calType,
        last_cal_date: values.last_cal_date ? values.last_cal_date.format('YYYY-MM-DD') : null,
        next_cal_date: values.next_cal_date ? values.next_cal_date.format('YYYY-MM-DD') : null,
        cal_agency: calType === 'external' ? values.cal_agency?.trim() || null : undefined,
        cal_basis: values.cal_basis?.trim() || null,
        cal_params: values.cal_params?.trim() || null,
      })
      if (saved.warnings && saved.warnings.length > 0) {
        message.warning(`校准结果已回填（提示：${saved.warnings.join('；')}）`)
      } else {
        message.success(`${record.equipment_code} ${calLabel}结果已回填`)
      }
      onSuccess()
    } catch (err) {
      setSubmitError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Form
      form={form}
      layout="vertical"
      initialValues={initialValues}
      onValuesChange={handleValuesChange}
      onFinish={handleFinish}
    >
      <div className="mb-3 text-sm">
        设备：<strong>{record.equipment_code}</strong>（{record.name}）
        {record.cal_cycle_months ? (
          <span className="ml-2 text-[var(--ant-color-text-secondary)]">
            校准周期：{record.cal_cycle_months} 个月
          </span>
        ) : null}
      </div>

      <Alert
        type="info"
        showIcon
        className="mb-3"
        title={`当前以${calLabel}提醒接收人身份回填校准结果，仅更新${calLabel}相关字段，不修改设备主数据。`}
      />

      {submitError ? <ErrorAlert error={submitError} className="mb-3" /> : null}

      <Row gutter={16}>
        <Col xs={24} md={10}>
          <Form.Item name="last_cal_date" label={`上次${calLabel}时间`}>
            <DatePicker className="w-full" />
          </Form.Item>
        </Col>
        <Col xs={24} md={10}>
          <Form.Item name="next_cal_date" label={`下次${calLabel}时间`}>
            <DatePicker className="w-full" />
          </Form.Item>
        </Col>
        <Col xs={24} md={4}>
          <Form.Item label="推算">
            <Button
              className="w-full md:w-auto"
              disabled={!record.cal_cycle_months}
              onClick={handleAutoCalc}
            >
              按周期
            </Button>
          </Form.Item>
        </Col>
      </Row>

      {deviationWarning ? (
        <Alert type="warning" showIcon title={deviationWarning} className="mb-3" />
      ) : null}

      {calType === 'external' ? (
        <Form.Item name="cal_agency" label="外部校准机构">
          <Input placeholder="选填" maxLength={200} />
        </Form.Item>
      ) : null}

      <Form.Item name="cal_basis" label={`${calLabel}依据`}>
        <Input placeholder="选填" maxLength={500} />
      </Form.Item>

      <Form.Item name="cal_params" label={`${calLabel}参数`}>
        <Input placeholder="选填" maxLength={500} />
      </Form.Item>

      <div className="flex justify-end pt-2">
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" htmlType="submit" loading={submitting}>
            确认回填
          </Button>
        </Space>
      </div>
    </Form>
  )
}

export function UpdateCalibrationModal({
  open,
  record,
  calType,
  onClose,
  onSuccess,
}: UpdateCalibrationModalProps) {
  const isMobile = useIsMobile()

  return (
    <Modal
      open={open}
      title={`回填${calType === 'external' ? '外部' : '内部'}校准结果`}
      width={isMobile ? 'calc(100vw - 32px)' : 680}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      {open && record ? (
        <UpdateCalibrationFormBody
          key={`${record.equipment_id}-${calType}`}
          record={record}
          calType={calType}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      ) : null}
    </Modal>
  )
}
