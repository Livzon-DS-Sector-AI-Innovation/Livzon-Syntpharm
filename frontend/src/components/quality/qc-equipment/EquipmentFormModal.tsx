'use client'

import { useId, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Col,
  DatePicker,
  Divider,
  Drawer,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Switch,
  TreeSelect,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import { createQcEquipmentAction, updateQcEquipmentAction } from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import DepartmentTreeSelect, { type PickedDepartment } from '@/components/common/DepartmentTreeSelect'
import PersonSelect, { type PickedPerson } from '@/components/common/PersonSelect'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useIsMobile } from '@/hooks/useMediaQuery'
import {
  fetchQcEquipmentLocationsClient,
  fetchQcEquipmentSettingsClient,
} from '@/lib/api/client/qc-equipment'
import { queryKeys } from '@/lib/query/keys'
import type {
  QcEquipmentCreateInput,
  QcEquipmentItem,
  QcEquipmentUpdateInput,
  QcLocationNode,
} from '@/types/qc-equipment'
import { STATUS_OPTIONS } from './columnDefs'

interface EquipmentFormModalProps {
  open: boolean
  editingItem: QcEquipmentItem | null
  onClose: () => void
  onSuccess: () => void
}

interface LocationTreeOption {
  value: string
  title: string
  children?: LocationTreeOption[]
}

function toLocationOptions(nodes: QcLocationNode[]): LocationTreeOption[] {
  return nodes.map((n) => ({
    value: n.id,
    title: n.name,
    children: n.children && n.children.length > 0 ? toLocationOptions(n.children) : undefined,
  }))
}

function flattenLocationNames(nodes: QcLocationNode[], map = new Map<string, string>()): Map<string, string> {
  for (const n of nodes) {
    map.set(n.id, n.name)
    if (n.children && n.children.length > 0) {
      flattenLocationNames(n.children, map)
    }
  }
  return map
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

function resolveInitialAutoSentinel(
  lastStr?: string | null,
  nextStr?: string | null,
  cycleMonths?: number | null,
): string | '__MANUAL__' | null {
  if (!nextStr) return null
  if (!lastStr || !cycleMonths || cycleMonths <= 0) return '__MANUAL__'
  const expected = dayjs(lastStr).add(cycleMonths, 'month')
  const actual = dayjs(nextStr)
  const diff = Math.min(
    Math.abs(actual.diff(expected, 'day')),
    Math.abs(actual.diff(expected.subtract(1, 'day'), 'day')),
  )
  return diff <= 1 ? nextStr : '__MANUAL__'
}

function EquipmentFormBody({
  formId,
  editingItem,
  onSuccess,
  onSubmittingChange,
}: {
  formId: string
  editingItem: QcEquipmentItem | null
  onSuccess: () => void
  onSubmittingChange: (submitting: boolean) => void
}) {
  const { message, modal } = useAppError()
  const [form] = Form.useForm()
  const [submitError, setSubmitError] = useState<unknown>(null)

  const lastAutoExtNextRef = useRef<string | '__MANUAL__' | null>(
    resolveInitialAutoSentinel(
      editingItem?.last_ext_cal_date,
      editingItem?.next_ext_cal_date,
      editingItem?.ext_cal_cycle_months,
    ),
  )
  const lastAutoIntNextRef = useRef<string | '__MANUAL__' | null>(
    resolveInitialAutoSentinel(
      editingItem?.last_int_cal_date,
      editingItem?.next_int_cal_date,
      editingItem?.int_cal_cycle_months,
    ),
  )

  const { data: locationTree = [] } = useQuery({
    queryKey: queryKeys.qcEquipmentLocations,
    queryFn: fetchQcEquipmentLocationsClient,
    staleTime: 60_000,
  })

  const { data: qcSettings } = useQuery({
    queryKey: queryKeys.qcEquipmentSettings,
    queryFn: fetchQcEquipmentSettingsClient,
    staleTime: 60_000,
  })
  const warnDays = qcSettings?.cycle_deviation_warn_days ?? 15

  const locationOptions = useMemo(() => toLocationOptions(locationTree), [locationTree])
  const locationNameMap = useMemo(() => flattenLocationNames(locationTree), [locationTree])

  const teamName = Form.useWatch('team_name', form) as string | undefined
  const ownerName = Form.useWatch('owner_name', form) as string | undefined
  const needExt = Form.useWatch('need_ext_calibration', form) as boolean | undefined
  const needInt = Form.useWatch('need_int_calibration', form) as boolean | undefined
  const lastExt = Form.useWatch('last_ext_cal_date', form) as Dayjs | null | undefined
  const nextExt = Form.useWatch('next_ext_cal_date', form) as Dayjs | null | undefined
  const extCycle = Form.useWatch('ext_cal_cycle_months', form) as number | null | undefined
  const lastInt = Form.useWatch('last_int_cal_date', form) as Dayjs | null | undefined
  const nextInt = Form.useWatch('next_int_cal_date', form) as Dayjs | null | undefined
  const intCycle = Form.useWatch('int_cal_cycle_months', form) as number | null | undefined

  const extWarning = useMemo(
    () => computeDeviationWarning('外部校准', warnDays, lastExt, nextExt, extCycle),
    [warnDays, lastExt, nextExt, extCycle],
  )
  const intWarning = useMemo(
    () => computeDeviationWarning('内部校准', warnDays, lastInt, nextInt, intCycle),
    [warnDays, lastInt, nextInt, intCycle],
  )

  const initialValues = useMemo(() => {
    if (!editingItem) {
      return {
        status: 'normal',
        need_ext_calibration: true,
        is_ext_physical_send: false,
        ext_cal_cycle_months: 12,
        need_int_calibration: false,
      }
    }
    return {
      equipment_code: editingItem.equipment_code,
      name: editingItem.name,
      manufacturer: editingItem.manufacturer ?? undefined,
      model_spec: editingItem.model_spec ?? undefined,
      serial_no: editingItem.serial_no ?? undefined,
      asset_no: editingItem.asset_no ?? undefined,
      commissioning_date: editingItem.commissioning_date ? dayjs(editingItem.commissioning_date) : null,
      team_dept_id: editingItem.team_dept_id ?? undefined,
      team_name: editingItem.team_name ?? undefined,
      location_id: editingItem.location_id ?? undefined,
      location_name: editingItem.location_name ?? undefined,
      owner_user_id: editingItem.owner_user_id ?? undefined,
      owner_name: editingItem.owner_name ?? undefined,
      status: editingItem.status,
      remarks: editingItem.remarks ?? undefined,
      need_ext_calibration: editingItem.need_ext_calibration,
      is_ext_physical_send: editingItem.is_ext_physical_send,
      ext_cal_cycle_months: editingItem.ext_cal_cycle_months ?? undefined,
      last_ext_cal_date: editingItem.last_ext_cal_date ? dayjs(editingItem.last_ext_cal_date) : null,
      next_ext_cal_date: editingItem.next_ext_cal_date ? dayjs(editingItem.next_ext_cal_date) : null,
      ext_cal_agency: editingItem.ext_cal_agency ?? undefined,
      ext_cal_basis: editingItem.ext_cal_basis ?? undefined,
      ext_cal_params: editingItem.ext_cal_params ?? undefined,
      need_int_calibration: editingItem.need_int_calibration,
      int_cal_cycle_months: editingItem.int_cal_cycle_months ?? undefined,
      last_int_cal_date: editingItem.last_int_cal_date ? dayjs(editingItem.last_int_cal_date) : null,
      next_int_cal_date: editingItem.next_int_cal_date ? dayjs(editingItem.next_int_cal_date) : null,
      int_cal_basis: editingItem.int_cal_basis ?? undefined,
      int_cal_params: editingItem.int_cal_params ?? undefined,
    }
  }, [editingItem])

  const handleAutoCalcExt = () => {
    const base = form.getFieldValue('last_ext_cal_date') as Dayjs | null
    const months = form.getFieldValue('ext_cal_cycle_months') as number | null
    if (!base || !months) {
      message.warning('请先填写上次外部校准时间与周期（月）')
      return
    }
    const computed = base.add(months, 'month')
    form.setFieldValue('next_ext_cal_date', computed)
    lastAutoExtNextRef.current = computed.format('YYYY-MM-DD')
  }

  const handleAutoCalcInt = () => {
    const base = form.getFieldValue('last_int_cal_date') as Dayjs | null
    const months = form.getFieldValue('int_cal_cycle_months') as number | null
    if (!base || !months) {
      message.warning('请先填写上次内部校准时间与周期（月）')
      return
    }
    const computed = base.add(months, 'month')
    form.setFieldValue('next_int_cal_date', computed)
    lastAutoIntNextRef.current = computed.format('YYYY-MM-DD')
  }

  const handleValuesChange = (
    changedValues: Record<string, unknown>,
    allValues: Record<string, unknown>,
  ) => {
    if ('next_ext_cal_date' in changedValues) {
      const nextVal = changedValues.next_ext_cal_date as Dayjs | null | undefined
      lastAutoExtNextRef.current = nextVal && dayjs.isDayjs(nextVal) ? '__MANUAL__' : null
    } else if ('last_ext_cal_date' in changedValues || 'ext_cal_cycle_months' in changedValues) {
      const base = allValues.last_ext_cal_date as Dayjs | null | undefined
      const months = allValues.ext_cal_cycle_months as number | null | undefined
      const curNext = allValues.next_ext_cal_date as Dayjs | null | undefined
      const curNextStr = curNext && dayjs.isDayjs(curNext) ? curNext.format('YYYY-MM-DD') : null
      if (
        base &&
        dayjs.isDayjs(base) &&
        typeof months === 'number' &&
        months > 0 &&
        (curNextStr === null || curNextStr === lastAutoExtNextRef.current)
      ) {
        const computed = base.add(months, 'month')
        form.setFieldValue('next_ext_cal_date', computed)
        lastAutoExtNextRef.current = computed.format('YYYY-MM-DD')
      }
    }

    if ('next_int_cal_date' in changedValues) {
      const nextVal = changedValues.next_int_cal_date as Dayjs | null | undefined
      lastAutoIntNextRef.current = nextVal && dayjs.isDayjs(nextVal) ? '__MANUAL__' : null
    } else if ('last_int_cal_date' in changedValues || 'int_cal_cycle_months' in changedValues) {
      const base = allValues.last_int_cal_date as Dayjs | null | undefined
      const months = allValues.int_cal_cycle_months as number | null | undefined
      const curNext = allValues.next_int_cal_date as Dayjs | null | undefined
      const curNextStr = curNext && dayjs.isDayjs(curNext) ? curNext.format('YYYY-MM-DD') : null
      if (
        base &&
        dayjs.isDayjs(base) &&
        typeof months === 'number' &&
        months > 0 &&
        (curNextStr === null || curNextStr === lastAutoIntNextRef.current)
      ) {
        const computed = base.add(months, 'month')
        form.setFieldValue('next_int_cal_date', computed)
        lastAutoIntNextRef.current = computed.format('YYYY-MM-DD')
      }
    }
  }

  const submitFormValues = async (values: Record<string, unknown>) => {
    onSubmittingChange(true)
    setSubmitError(null)
    try {
      const fmtDate = (v: unknown) => (dayjs.isDayjs(v) ? v.format('YYYY-MM-DD') : null)
      const isNeedExt = Boolean(values.need_ext_calibration)
      const isNeedInt = Boolean(values.need_int_calibration)
      const basePayload: Record<string, unknown> = {
        equipment_code: String(values.equipment_code ?? '').trim(),
        name: String(values.name ?? '').trim(),
        manufacturer: (values.manufacturer as string | undefined) || null,
        model_spec: (values.model_spec as string | undefined) || null,
        serial_no: (values.serial_no as string | undefined) || null,
        asset_no: (values.asset_no as string | undefined) || null,
        commissioning_date: fmtDate(values.commissioning_date),
        team_dept_id: (values.team_dept_id as string | undefined) || null,
        team_name: (values.team_name as string | undefined) || null,
        location_id: (values.location_id as string | undefined) || null,
        location_name: (values.location_name as string | undefined) || null,
        owner_user_id: (values.owner_user_id as string | undefined) || null,
        owner_name: (values.owner_name as string | undefined) || null,
        status: (values.status as QcEquipmentCreateInput['status']) ?? 'normal',
        remarks: (values.remarks as string | undefined) || null,
        need_ext_calibration: isNeedExt,
        need_int_calibration: isNeedInt,
      }

      // ISS-05：编辑态免校时省略明细字段（配合后端 exclude_unset=True 保留历史校准轨迹不误清空）
      // ISS-33：新建态免校时显式清零，避免默认外校周期 12 或切换前填写的脏值落库
      if (isNeedExt) {
        basePayload.is_ext_physical_send = Boolean(values.is_ext_physical_send)
        basePayload.ext_cal_cycle_months = (values.ext_cal_cycle_months as number | null | undefined) ?? null
        basePayload.last_ext_cal_date = fmtDate(values.last_ext_cal_date)
        basePayload.next_ext_cal_date = fmtDate(values.next_ext_cal_date)
        basePayload.ext_cal_agency = (values.ext_cal_agency as string | undefined) || null
        basePayload.ext_cal_basis = (values.ext_cal_basis as string | undefined) || null
        basePayload.ext_cal_params = (values.ext_cal_params as string | undefined) || null
      } else if (!editingItem) {
        basePayload.is_ext_physical_send = false
        basePayload.ext_cal_cycle_months = null
        basePayload.last_ext_cal_date = null
        basePayload.next_ext_cal_date = null
        basePayload.ext_cal_agency = null
        basePayload.ext_cal_basis = null
        basePayload.ext_cal_params = null
      }

      if (isNeedInt) {
        basePayload.int_cal_cycle_months = (values.int_cal_cycle_months as number | null | undefined) ?? null
        basePayload.last_int_cal_date = fmtDate(values.last_int_cal_date)
        basePayload.next_int_cal_date = fmtDate(values.next_int_cal_date)
        basePayload.int_cal_basis = (values.int_cal_basis as string | undefined) || null
        basePayload.int_cal_params = (values.int_cal_params as string | undefined) || null
      } else if (!editingItem) {
        basePayload.int_cal_cycle_months = null
        basePayload.last_int_cal_date = null
        basePayload.next_int_cal_date = null
        basePayload.int_cal_basis = null
        basePayload.int_cal_params = null
      }

      const saved = editingItem
        ? await updateQcEquipmentAction(editingItem.id, basePayload as QcEquipmentUpdateInput)
        : await createQcEquipmentAction(basePayload as unknown as QcEquipmentCreateInput)

      if (saved.warnings && saved.warnings.length > 0) {
        message.warning(`已保存（提示：${saved.warnings.join('；')}）`)
      } else {
        message.success(editingItem ? '设备信息已更新' : '设备已新增')
      }
      onSuccess()
    } catch (err) {
      setSubmitError(err)
    } finally {
      onSubmittingChange(false)
    }
  }

  const handleFinish = async (values: Record<string, unknown>) => {
    // ISS-29(1)：状态改为「退役」将立即进入只读归档态且编号永久锁定，必须二次确认
    if (values.status === 'retired' && editingItem?.status !== 'retired') {
      modal.confirm({
        title: '确认将设备置为「退役」？',
        content:
          '设备退役后将立即进入历史只读归档状态：编号永久锁定不可复用、禁止编辑与删除，且不再纳入到期提醒；后续仅管理员可重新启用。',
        okText: '确认退役',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => submitFormValues(values),
      })
      return
    }
    await submitFormValues(values)
  }

  return (
    <Form
      id={formId}
      form={form}
      layout="vertical"
      initialValues={initialValues}
      onValuesChange={handleValuesChange}
      onFinish={handleFinish}
    >
      {submitError ? <ErrorAlert error={submitError} className="mb-4" /> : null}

      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Form.Item name="equipment_code" label="设备编号" rules={[{ required: true, message: '请输入设备编号' }]}>
            <Input
              placeholder="如 QC-011 / B-001"
              disabled={editingItem?.status === 'retired'}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="name" label="设备名称" rules={[{ required: true, message: '请输入设备名称' }]}>
            <Input placeholder="请输入设备名称" />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="status" label="设备状态" rules={[{ required: true, message: '请选择设备状态' }]}>
            <Select options={STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Form.Item name="team_dept_id" label="归属班组">
            <DepartmentTreeSelect
              allowClear
              label={teamName}
              placeholder="从飞书组织树选择班组"
              onSelect={(dept: PickedDepartment | null) => {
                form.setFieldValue('team_name', dept?.name ?? null)
              }}
            />
          </Form.Item>
          <Form.Item name="team_name" hidden>
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="location_id" label="存放位置">
            <TreeSelect
              allowClear
              showSearch
              treeDefaultExpandAll
              treeData={locationOptions}
              placeholder="从设备位置树选择位置"
              treeNodeFilterProp="title"
              onChange={(val: string | undefined) => {
                form.setFieldValue('location_name', val ? (locationNameMap.get(val) ?? null) : null)
              }}
            />
          </Form.Item>
          <Form.Item name="location_name" hidden>
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            name="owner_user_id"
            label="QC 设备负责人"
            getValueFromEvent={(person: PickedPerson | null) => person?.id ?? null}
          >
            <PersonSelect
              allowClear
              feishuBoundOnly
              label={ownerName}
              placeholder="选择负责人（接收飞书提醒）"
              onSelect={(person) => {
                form.setFieldValue('owner_name', person?.name ?? null)
              }}
            />
          </Form.Item>
          <Form.Item name="owner_name" hidden>
            <Input />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} md={6}>
          <Form.Item name="manufacturer" label="生产厂家">
            <Input placeholder="选填" />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item name="model_spec" label="规格型号">
            <Input placeholder="选填" />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item name="serial_no" label="出厂编号/序列号">
            <Input placeholder="选填" />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item name="asset_no" label="固定资产编号">
            <Input placeholder="选填" />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Form.Item name="commissioning_date" label="启用日期">
            <DatePicker className="w-full" />
          </Form.Item>
        </Col>
        <Col xs={24} md={16}>
          <Form.Item name="remarks" label="备注">
            <Input placeholder="选填" />
          </Form.Item>
        </Col>
      </Row>

      <Divider titlePlacement="left">外部校准配置</Divider>
      <Row gutter={16}>
        <Col xs={24} md={6}>
          <Form.Item name="need_ext_calibration" label="是否需要外部校准" valuePropName="checked">
            <Switch checkedChildren="需要" unCheckedChildren="免校" />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item
            name="is_ext_physical_send"
            label={`实物需送外校准（提前${qcSettings?.ext_physical_remind_days ?? 60}天）`}
            valuePropName="checked"
          >
            <Switch disabled={!needExt} checkedChildren="送外" unCheckedChildren="现场" />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item name="ext_cal_cycle_months" label="外部校准周期（月）">
            <InputNumber
              disabled={!needExt}
              min={1}
              max={240}
              className="w-full"
              placeholder="如 6 / 12 / 24"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item label="快捷推算">
            <Button className="w-full md:w-auto" disabled={!needExt} onClick={handleAutoCalcExt}>
              按周期推算下次日期
            </Button>
          </Form.Item>
        </Col>
      </Row>

      <div className={needExt ? undefined : 'hidden'}>
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Form.Item name="last_ext_cal_date" label="上次外部校准时间">
              <DatePicker className="w-full" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item name="next_ext_cal_date" label="下次外部校准时间">
              <DatePicker className="w-full" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item name="ext_cal_agency" label="外部校准机构">
              <Input placeholder="选填" />
            </Form.Item>
          </Col>
        </Row>
        {extWarning ? <Alert type="warning" showIcon title={extWarning} className="mb-3" /> : null}
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item name="ext_cal_basis" label="外部校准依据">
              <Input placeholder="飞书提醒推送字段，选填" />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="ext_cal_params" label="外部校准参数">
              <Input placeholder="如温度点/示值误差校准点，选填" />
            </Form.Item>
          </Col>
        </Row>
      </div>
      {!needExt && editingItem ? (
        <div className="mb-3 text-xs text-[var(--ant-color-text-secondary)]">
          提示：切回免外校将保留历史外部校准记录不清空，且不再纳入到期提醒。
        </div>
      ) : null}

      <Divider titlePlacement="left">内部校准配置</Divider>
      <Row gutter={16}>
        <Col xs={24} md={6}>
          <Form.Item name="need_int_calibration" label="是否需要内部校准" valuePropName="checked">
            <Switch checkedChildren="需要" unCheckedChildren="免校" />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item name="int_cal_cycle_months" label="内部校准周期（月）">
            <InputNumber
              disabled={!needInt}
              min={1}
              max={240}
              className="w-full"
              placeholder="如 3 / 6 / 12"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={6}>
          <Form.Item label="快捷推算">
            <Button className="w-full md:w-auto" disabled={!needInt} onClick={handleAutoCalcInt}>
              按周期推算下次日期
            </Button>
          </Form.Item>
        </Col>
      </Row>

      <div className={needInt ? undefined : 'hidden'}>
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Form.Item name="last_int_cal_date" label="上次内部校准时间">
              <DatePicker className="w-full" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item name="next_int_cal_date" label="下次内部校准时间">
              <DatePicker className="w-full" />
            </Form.Item>
          </Col>
        </Row>
        {intWarning ? <Alert type="warning" showIcon title={intWarning} className="mb-3" /> : null}
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item name="int_cal_basis" label="内部校准依据">
              <Input placeholder="飞书提醒推送字段，选填" />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="int_cal_params" label="内部校准参数">
              <Input placeholder="选填" />
            </Form.Item>
          </Col>
        </Row>
      </div>
      {!needInt && editingItem ? (
        <div className="mb-3 text-xs text-[var(--ant-color-text-secondary)]">
          提示：切回免内校将保留历史内部校准记录不清空，且不再纳入到期提醒。
        </div>
      ) : null}
    </Form>
  )
}

export function EquipmentFormModal({ open, editingItem, onClose, onSuccess }: EquipmentFormModalProps) {
  const formId = useId()
  const isMobile = useIsMobile()
  const [submitting, setSubmitting] = useState(false)

  const handleClose = () => {
    if (submitting) return
    onClose()
  }

  return (
    <Drawer
      open={open}
      title={editingItem ? `编辑设备：${editingItem.equipment_code}` : '新增 QC 设备'}
      size={isMobile ? '100%' : 920}
      styles={{ body: { padding: isMobile ? 16 : undefined } }}
      onClose={handleClose}
      closable={!submitting}
      maskClosable={!submitting}
      destroyOnHidden
      footer={
        <div className="flex justify-end">
          <Space>
            <Button disabled={submitting} onClick={handleClose}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" form={formId} loading={submitting}>
              {editingItem ? '保存修改' : '确认新增'}
            </Button>
          </Space>
        </div>
      }
    >
      {open ? (
        <EquipmentFormBody
          key={editingItem?.id ?? 'new'}
          formId={formId}
          editingItem={editingItem}
          onSuccess={onSuccess}
          onSubmittingChange={setSubmitting}
        />
      ) : null}
    </Drawer>
  )
}
