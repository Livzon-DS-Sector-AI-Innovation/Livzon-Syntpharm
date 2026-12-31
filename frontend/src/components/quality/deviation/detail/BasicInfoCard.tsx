'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { UserLabel } from '@/components/common/UserAvatar'
import { PeopleNamesInline } from '../PersonInline'
import { formatError } from '@/lib/errors'
import { useMemo,
  useState } from 'react'
import {
  Button,
  DatePicker,
  Descriptions,
  Form,
  Input,
  Select,
  Switch,
} from 'antd'
import dayjs from 'dayjs'
import { updateDeviationLedger } from '@/actions/quality'
import { PersonMultiSelect } from '@/components/common/PersonSelect'
import { FieldHint } from '@/components/ui'
import { toPersonIds } from '@/lib/utils/form-person'
import {
  CrossDeptReviewerFields,
  toCrossDeptRowsPayload,
  type PersonSnapshot,
} from '../CrossDeptReviewerFields'
import type {
  DeviationLedgerDetail,
  DeviationLedgerOption,
  DeviationLedgerUpdateInput,
} from '@/types/quality'
import { SectionCard } from './SectionCard'
import { DescriptionImagesField } from './DescriptionImagesField'

interface BasicInfoCardProps {
  ledger: DeviationLedgerDetail
  departmentOptions: DeviationLedgerOption[]
  onUpdated: (ledger: DeviationLedgerDetail) => void
}

interface BasicFormValues {
  title: string
  department: string
  discovery_date: dayjs.Dayjs
  discovery_time?: string
  discovery_location: string
  affected_items: string
  batch_number: string
  description: string
  handler_ids?: string[]
  needs_cross_dept_review: boolean
  cross_dept_reviewers?: {
    department: string
    investigator_ids?: string[]
    dept_head_id?: string | null
    dept_head_name?: string | null
  }[]
}

export function BasicInfoCard({
  ledger,
  departmentOptions,
  onUpdated,
}: BasicInfoCardProps) {
  const [form] = Form.useForm<BasicFormValues>()
  const { message } = useAppError()
  const [saving, setSaving] = useState(false)
  const crossReview = Form.useWatch('needs_cross_dept_review', form)

  // 已保存人员的回显快照：调查人带头像，跨部门调查人只有姓名快照（头像走首字兜底）
  const personSnapshots = useMemo<Map<string, PersonSnapshot>>(() => {
    const map = new Map<string, PersonSnapshot>()
    for (const person of ledger.handlers ?? []) {
      map.set(person.id, { name: person.name, avatar: person.avatar_url })
    }
    for (const reviewer of ledger.cross_dept_reviewers ?? []) {
      const ids = reviewer.investigator_ids ?? []
      const names = reviewer.investigator_names ?? []
      ids.forEach((id, index) => {
        if (map.has(id)) return
        map.set(id, { name: names[index] ?? '未知人员' })
      })
      if (reviewer.dept_head_id && !map.has(reviewer.dept_head_id)) {
        map.set(reviewer.dept_head_id, { name: reviewer.dept_head_name ?? '未知人员' })
      }
    }
    return map
  }, [ledger.handlers, ledger.cross_dept_reviewers])

  // 快照与已选 UUID 同序：表单值变化后重新按 id 取名，避免删人后姓名错位。
  // useWatch 首帧读不到 initialValues，回落到单据自带的 handler_ids，避免把 UUID 当姓名渲染。
  const watchedHandlerIds = Form.useWatch<string[]>('handler_ids', form)
  const handlerIds = watchedHandlerIds ?? ((ledger.handler_ids ?? []) as string[])
  const handlerLabels = handlerIds.map((id) => personSnapshots.get(id)?.name ?? '未知人员')
  const handlerAvatars = handlerIds.map((id) => personSnapshots.get(id)?.avatar ?? null)

  // pending_investigation 环节（上报人∪调查人）可动态增删改跨部门名单，其余字段后端锁定
  const canEditCrossDeptOnly = !ledger.editable && Boolean(ledger.can_edit_cross_dept)
  // 基础字段是否可编辑：不可编辑时用 Descriptions 展示，避免 disabled 输入框看起来仍可填写
  const editable = Boolean(ledger.editable)
  const showCrossDeptEditor = editable || Boolean(ledger.can_edit_cross_dept)

  const handleSave = async () => {
    const values = await form.validateFields()
    const rows = values.needs_cross_dept_review ? toCrossDeptRowsPayload(values.cross_dept_reviewers ?? []) : []
    if (values.needs_cross_dept_review && rows.length === 0) {
      message.warning('开启跨部门审核后至少需要一行跨部门（部门与部门负责人必选）')
      return
    }
    const crossDeptPayload: DeviationLedgerUpdateInput = {
      needs_cross_dept_review: values.needs_cross_dept_review,
      cross_dept_reviewers: rows,
    }
    const payload: DeviationLedgerUpdateInput = canEditCrossDeptOnly
      ? crossDeptPayload
      : {
          title: values.title,
          department: values.department,
          discovery_date: values.discovery_date.format('YYYY-MM-DD'),
          discovery_time: values.discovery_time,
          discovery_location: values.discovery_location,
          affected_items: values.affected_items,
          batch_number: values.batch_number,
          description: values.description,
          handler_ids: values.handler_ids ?? [],
          ...crossDeptPayload,
        }
    setSaving(true)
    const result = await updateDeviationLedger(ledger.id, payload)
    setSaving(false)
    if (result.code === 200 && result.data) {
      message.success('基础信息已保存')
      onUpdated(result.data)
    } else {
      message.error(formatError(result))
    }
  }

  // 完全只读：基础信息与跨部门名单都用描述列表呈现，不渲染 disabled 表单控件
  if (!showCrossDeptEditor) {
    return (
      <SectionCard section="basic-info" ledger={ledger}>
        <div className="flex flex-col gap-3">
          <ReadOnlyBasicInfo ledger={ledger} />
          <DescriptionImagesField ledger={ledger} editable={false} onUpdated={onUpdated} />
        </div>
      </SectionCard>
    )
  }

  return (
    <SectionCard
      section="basic-info"
      ledger={ledger}
      extra={
        (ledger.editable || ledger.can_edit_cross_dept) && (
          <Button type="primary" size="small" loading={saving} onClick={handleSave}>
            保存
          </Button>
        )
      }
    >
      <Form<BasicFormValues>
        form={form}
        layout="vertical"
        disabled={!ledger.editable}
        initialValues={{
          title: ledger.title,
          department: ledger.department,
          discovery_date: dayjs(ledger.discovery_date),
          discovery_time: ledger.discovery_time ?? undefined,
          discovery_location: ledger.discovery_location,
          affected_items: ledger.affected_items,
          batch_number: ledger.batch_number,
          description: ledger.description,
          handler_ids: (ledger.handler_ids ?? []) as string[],
          needs_cross_dept_review: ledger.needs_cross_dept_review,
          cross_dept_reviewers: (ledger.cross_dept_reviewers ?? []) as BasicFormValues['cross_dept_reviewers'],
        }}
      >
        {editable ? (
          <>
        <Form.Item name="title" label="偏差名称" rules={[{ required: true, message: '请填写偏差名称' }]}>
          <Input maxLength={500} showCount />
        </Form.Item>

        <div className="grid gap-x-4 md:grid-cols-2">
          <Form.Item name="department" label="发生部门" rules={[{ required: true, message: '请选择发生部门' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={departmentOptions.map((item) => ({ value: item.value, label: item.label }))}
            />
          </Form.Item>
          <Form.Item name="discovery_date" label="发现日期" rules={[{ required: true, message: '请选择发现日期' }]}>
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="discovery_time" label="发现时间">
            <Input placeholder="例：14:30" maxLength={20} />
          </Form.Item>
          <Form.Item name="discovery_location" label="发现地点">
            <Input maxLength={255} />
          </Form.Item>
          <Form.Item name="affected_items" label="涉及物料">
            <Input maxLength={500} />
          </Form.Item>
          <Form.Item name="batch_number" label="涉及批次">
            <Input maxLength={255} />
          </Form.Item>
        </div>

        <Form.Item name="description" label="偏差描述">
          <Input.TextArea rows={4} maxLength={4000} showCount />
        </Form.Item>

        <Form.Item label="偏差描述图片">
          <DescriptionImagesField ledger={ledger} editable={editable} onUpdated={onUpdated} />
        </Form.Item>

        <Form.Item name="handler_ids" label="调查人" normalize={toPersonIds}>
          <PersonMultiSelect
            placeholder="搜索姓名选择调查人，可多选"
            labels={handlerLabels}
            avatarSrcs={handlerAvatars}
            feishuBoundOnly={false}
          />
        </Form.Item>
          </>
        ) : (
          <>
            <ReadOnlyBasicInfo ledger={ledger} bare />
            <DescriptionImagesField ledger={ledger} editable={false} onUpdated={onUpdated} />
          </>
        )}

        <div className={canEditCrossDeptOnly ? 'rounded-lg bg-[var(--color-surface-soft)] p-4' : undefined}>
          {canEditCrossDeptOnly && <FieldHint className="mb-2">本环节仅可维护跨部门会签名单；已通过的行保存后保持通过。</FieldHint>}
          <Form.Item
            name="needs_cross_dept_review"
            label="是否需要跨部门审核"
            valuePropName="checked"
            className={canEditCrossDeptOnly ? '!mb-2' : undefined}
          >
            <Switch aria-label="是否需要跨部门审核" {...(canEditCrossDeptOnly ? { disabled: false } : {})} />
          </Form.Item>

          {crossReview && (
            <CrossDeptReviewerFields
              form={form}
              departmentOptions={departmentOptions}
              personSnapshots={personSnapshots}
              unlock={canEditCrossDeptOnly}
            />
          )}
        </div>
      </Form>
    </SectionCard>
  )
}

/**
 * 只读基础信息：用 Descriptions 呈现，替代 disabled 表单控件（避免「看起来还能编辑」）。
 * bare=true 时只渲染基础字段，跨部门名单交给下方可编辑区块。
 */
function ReadOnlyBasicInfo({ ledger, bare = false }: { ledger: DeviationLedgerDetail; bare?: boolean }) {
  const handlerNames = (ledger.handler_ids ?? [])
    .map((id) => (ledger.handlers ?? []).find((person) => person.id === id)?.name)
    .filter((name): name is string => Boolean(name))
  const crossDeptRows = bare ? [] : (ledger.cross_dept_reviewers ?? [])

  return (
    <div className="flex flex-col gap-3">
      <Descriptions
        size="small"
        column={{ xs: 1, sm: 1, md: 2 }}
        items={[
          { key: 'title', label: '偏差名称', children: ledger.title, span: 2 },
          { key: 'department', label: '发生部门', children: ledger.department },
          { key: 'discovery_date', label: '发现日期', children: ledger.discovery_date || '-' },
          { key: 'discovery_time', label: '发现时间', children: ledger.discovery_time || '-' },
          { key: 'discovery_location', label: '发现地点', children: ledger.discovery_location || '-' },
          { key: 'affected_items', label: '涉及物料', children: ledger.affected_items || '-' },
          { key: 'batch_number', label: '涉及批次', children: ledger.batch_number || '-' },
          {
            key: 'handlers',
            label: '调查人',
            span: 2,
            children: handlerNames.length ? <PeopleNamesInline names={handlerNames} /> : '-',
          },
          {
            key: 'description',
            label: '偏差描述',
            span: 2,
            children: (
              <span className="whitespace-pre-wrap break-words">{ledger.description || '-'}</span>
            ),
          },
        ]}
      />
      {crossDeptRows.length > 0 && (
        <div className="rounded-lg bg-[var(--color-surface-soft)] p-4">
          <p className="mb-2 text-[length:var(--fs-body)] font-medium text-[var(--color-ink)]">跨部门会签</p>
          <ul className="flex flex-col gap-1.5">
            {crossDeptRows.map((row, index) => (
              <li key={`${row.department}-${index}`} className="text-[length:var(--fs-body)] leading-5 text-[var(--color-slate)]">
                <span className="font-medium text-[var(--color-ink)]">{row.department}</span>
                {' · 调查人：'}
                <PeopleNamesInline names={row.investigator_names} emptyText="未指定" />
                {' · 负责人：'}
                <UserLabel name={row.dept_head_name} />
                {' · '}
                {row.review_state === 'approved' ? '已通过' : '待审核'}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}