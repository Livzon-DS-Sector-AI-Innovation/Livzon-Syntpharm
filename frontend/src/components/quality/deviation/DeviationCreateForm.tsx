'use client'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  Button,
  Col,
  DatePicker,
  Form,
  Image,
  Input,
  Row,
  Select,
  Switch,
  TimePicker,
  Upload,
} from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import type { Dayjs } from 'dayjs'
import { FieldHint, PageHeader, SectionCard } from '@/components/ui'
import { createDeviationLedger, uploadDeviationAttachment } from '@/actions/quality'
import type {
  DeviationLedgerCreateInput,
  DeviationLedgerOption,
} from '@/types/quality'
import { PersonMultiSelect, PersonSelect } from '@/components/common/PersonSelect'
import { toPersonId, toPersonIds } from '@/lib/utils/form-person'
import {
  CrossDeptReviewerFields,
  toCrossDeptRowsPayload,
  type CrossDeptReviewerRowValue,
} from './CrossDeptReviewerFields'
import {
  DEVIATION_DESCRIPTION_IMAGE_KIND,
  DEVIATION_DESCRIPTION_IMAGE_MAX_BYTES,
  DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT,
  DEVIATION_DESCRIPTION_IMAGE_TYPES,
  DEVIATION_LEDGER_PATH,
} from './constants'

interface PickedImage {
  uid: string
  name: string
  file: File
  previewUrl: string
}

interface DeviationCreateFormProps {
  departmentOptions: DeviationLedgerOption[]
  /** 发现人默认为当前登录人，可改选实际发现人 */
  currentUserId: string
  currentUserName: string
  /** 当前登录人头像快照，默认发现人回显用（缺省走姓名首字兜底） */
  currentUserAvatar?: string | null
}

interface FormValues {
  title: string
  department: string
  discovery_date: Dayjs
  discovery_time: Dayjs
  discovery_location: string
  discoverer_id?: string
  affected_items: string
  batch_number: string
  handler_ids: string[]
  needs_cross_dept_review?: boolean
  cross_dept_reviewers?: CrossDeptReviewerRowValue[]
  description: string
}

export function DeviationCreateForm({
  departmentOptions,
  currentUserId,
  currentUserName,
  currentUserAvatar,
}: DeviationCreateFormProps) {
  const { message } = useAppError()
  const router = useRouter()
  const [form] = Form.useForm<FormValues>()
  const [submitting, setSubmitting] = useState(false)
  const [, startTransition] = useTransition()
  const crossReview = Form.useWatch('needs_cross_dept_review', form)
  const discovererId = Form.useWatch('discoverer_id', form)
  const [images, setImages] = useState<PickedImage[]>([])
  // 发现人默认是当前登录人：首帧 useWatch 还读不到 initialValues，按「未产生选择即默认本人」处理，
  // 避免姓名快照为空时下拉把账号 UUID 当作姓名渲染；改选他人后交给下拉自身的姓名回显。
  const isSelfDiscoverer = !discovererId || discovererId === currentUserId
  const discovererLabel = isSelfDiscoverer ? currentUserName : undefined
  const discovererAvatar = isSelfDiscoverer ? currentUserAvatar || undefined : undefined

  const handleFinish = async (values: FormValues) => {
    const crossDeptRows = values.needs_cross_dept_review
      ? toCrossDeptRowsPayload(values.cross_dept_reviewers ?? [])
      : []
    if (values.needs_cross_dept_review && crossDeptRows.length === 0) {
      message.warning('开启跨部门审核后至少需要一行跨部门（部门与部门负责人必选）')
      return
    }
    setSubmitting(true)
    const payload: DeviationLedgerCreateInput = {
      title: values.title.trim(),
      department: values.department,
      discovery_date: values.discovery_date.format('YYYY-MM-DD'),
      discovery_time: values.discovery_time.format('HH:mm'),
      discovery_location: values.discovery_location.trim(),
      discoverer_id: values.discoverer_id || currentUserId || undefined,
      affected_items: values.affected_items.trim(),
      batch_number: values.batch_number.trim(),
      handler_ids: values.handler_ids,
      needs_cross_dept_review: Boolean(values.needs_cross_dept_review),
      cross_dept_reviewers: crossDeptRows,
      description: values.description.trim(),
    }

    const result = await createDeviationLedger(payload)
    if (result.code >= 200 && result.code < 300) {
      const ledgerId = result.data?.id
      let failed = 0
      if (ledgerId && images.length > 0) {
        for (const item of images) {
          const formData = new FormData()
          formData.append('file', item.file)
          formData.append('attachment_kind', DEVIATION_DESCRIPTION_IMAGE_KIND)
          const uploaded = await uploadDeviationAttachment(ledgerId, formData)
          if (uploaded.code !== 200) failed += 1
        }
      }
      images.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      if (failed > 0) {
        message.warning(`偏差已创建，但 ${failed} 张图片上传失败，请到详情页重新上传`)
      } else {
        message.success(`偏差已创建：${result.data?.display_code ?? ''}`)
      }
      startTransition(() => {
        router.push(DEVIATION_LEDGER_PATH)
      })
      return
    }

    message.error(formatError({ message: result.message }, '偏差创建失败，请稍后重试'))
    setSubmitting(false)
  }

  const handleCancel = () => {
    router.push(DEVIATION_LEDGER_PATH)
  }

  const handlePickImage = (file: File) => {
    if (!DEVIATION_DESCRIPTION_IMAGE_TYPES.includes(file.type)) {
      message.error('偏差描述图片仅支持 png / jpg / jpeg / gif / webp / bmp 格式')
      return
    }
    if (file.size > DEVIATION_DESCRIPTION_IMAGE_MAX_BYTES) {
      message.error('单张偏差描述图片不能超过 10MB')
      return
    }
    if (images.length >= DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT) {
      message.error(`偏差描述图片最多上传 ${DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT} 张`)
      return
    }
    setImages((prev) => [
      ...prev,
      {
        uid: `${file.name}-${Date.now()}-${prev.length}`,
        name: file.name,
        file,
        previewUrl: URL.createObjectURL(file),
      },
    ])
  }

  const handleRemoveImage = (uid: string) => {
    setImages((prev) => {
      const target = prev.find((item) => item.uid === uid)
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((item) => item.uid !== uid)
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 面包屑由 PageHeader 提升到 AppShell 的统一面包屑，页面内不再单独渲染 */}
      <PageHeader
        title="新建偏差"
        subtitle="提交后偏差自动进入 AI 分析环节，编号按「PC+日期+序号」自动生成"
        breadcrumbs={[
          { label: '质量管理', href: '/quality' },
          { label: '质量事件平台', href: '/quality/deviation' },
          { label: '质量事件台账', href: DEVIATION_LEDGER_PATH },
          { label: '新建偏差' },
        ]}
        actions={<Button onClick={handleCancel}>返回台账</Button>}
      />

      <SectionCard title="偏差信息">
        <Form<FormValues>
          form={form}
          layout="vertical"
          requiredMark
          initialValues={{
            needs_cross_dept_review: false,
            discoverer_id: currentUserId || undefined,
          }}
          onFinish={handleFinish}
          scrollToFirstError
        >
          <Row gutter={20}>
            <Col xs={24} md={12}>
              <Form.Item
                name="title"
                label="偏差标题"
                rules={[{ required: true, whitespace: true, message: '请填写偏差标题' }]}
              >
                <Input placeholder="用一句话描述偏差，例如：包装间温湿度超出规定范围" maxLength={255} />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="department"
                label="所属部门"
                rules={[{ required: true, message: '请选择所属部门' }]}
                tooltip="候选来自部门联系人配置，未配置联系人的部门不可选（避免节点负责人无法指派）"
              >
                {/*
                  候选是「已配置部门联系人」的子集而不是全量组织树，
                  用 DepartmentTreeSelect 会放开未配置联系人的部门（节点负责人无法指派），
                  因此这里保留受限 Select，存储值仍是部门名。
                */}
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="请选择所属部门"
                  notFoundContent="暂无已配置联系人的部门，请先到「部门联系人配置」补充"
                  options={departmentOptions.map((item) => ({ value: item.value, label: item.label }))}
                />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item name="discovery_date" label="发现日期" rules={[{ required: true, message: '请选择发现日期' }]}>
                <DatePicker style={{ width: '100%' }} placeholder="请选择发现日期" />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item name="discovery_time" label="发现时间" rules={[{ required: true, message: '请选择发现时间' }]}>
                {/* needConfirm=false：时、分选完即生效，不再弹出「确定」按钮 */}
                <TimePicker
                  style={{ width: '100%' }}
                  format="HH:mm"
                  minuteStep={1}
                  needConfirm={false}
                  placeholder="请选择发现时间"
                />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="discovery_location"
                label="发现地点"
                rules={[{ required: true, whitespace: true, message: '请填写发现地点' }]}
              >
                <Input placeholder="例如：固体制剂车间包装间" maxLength={255} />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="discoverer_id"
                label="发现人"
                tooltip="默认填当前登录人，可改选实际发现人"
                rules={[{ required: true, message: '请选择发现人' }]}
                normalize={toPersonId}
              >
                <PersonSelect
                  placeholder={currentUserName || '搜索姓名选择发现人'}
                  label={discovererLabel}
                  avatarSrc={discovererAvatar}
                  feishuBoundOnly={false}
                />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="affected_items"
                label="受影响的产品 / 物料 / 设备 / 仪器"
                rules={[{ required: true, whitespace: true, message: '请填写受影响的对象' }]}
              >
                <Input placeholder="例如：阿莫西林胶囊 0.25g、沸腾干燥机" />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="batch_number"
                label="批号 / 位号 / 编号"
                rules={[{ required: true, whitespace: true, message: '请填写批号 / 位号 / 编号' }]}
              >
                <Input placeholder="例如：20260901 / BX-03 / EQ-0125" maxLength={255} />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="handler_ids"
                label="调查人"
                tooltip="可多选，提交后由所选调查人负责后续调查"
                rules={[{ required: true, message: '请至少选择一名调查人' }]}
                normalize={toPersonIds}
              >
                <PersonMultiSelect placeholder="搜索姓名选择调查人，可多选" feishuBoundOnly={false} />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="needs_cross_dept_review"
                label="是否需要跨部门审核"
                valuePropName="checked"
                tooltip="开启后偏差会流转至跨部门负责人审核环节；仅影响本部门之外责任的偏差才需要开启"
              >
                {/* 只留滑块：文字会撑高行并用颜色暗示状态，与「已开启/未开启」重复 */}
                <Switch aria-label="是否需要跨部门审核" />
              </Form.Item>
            </Col>

            {crossReview && (
              <Col span={24}>
                <div className="space-y-2 rounded-[var(--radius-panel)] border border-[var(--border-default)] bg-[var(--color-surface-soft)] p-3">
                  <FieldHint>每个跨部门 = 一行两节点：调查人提交调查记录 → 部门负责人审核。</FieldHint>
                  <FieldHint>调查人可留空（由负责人直接审核），全部行通过后进入所属 QA 审核。</FieldHint>
                  <CrossDeptReviewerFields form={form} departmentOptions={departmentOptions} />
                </div>
              </Col>
            )}

            <Col span={24}>
              <Form.Item
                name="description"
                label="偏差描述"
                rules={[{ required: true, whitespace: true, message: '请填写偏差描述' }]}
              >
                <Input.TextArea
                  rows={5}
                  placeholder="说明偏差发生的经过、当时的参数或现象、已采取的临时措施等"
                  maxLength={2000}
                  showCount
                />
              </Form.Item>
            </Col>

            <Col span={24}>
              <Form.Item label={`偏差描述图片（${images.length}/${DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT}）`}>
                <div className="flex flex-col gap-2">
                  <div>
                    <Upload
                      accept={DEVIATION_DESCRIPTION_IMAGE_TYPES.join(',')}
                      multiple
                      showUploadList={false}
                      beforeUpload={(file) => {
                        handlePickImage(file)
                        return false
                      }}
                    >
                      <Button
                        icon={<PlusOutlined />}
                        disabled={images.length >= DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT}
                      >
                        选择图片
                      </Button>
                    </Upload>
                  </div>
                  {images.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {images.map((item) => (
                        <div
                          key={item.uid}
                          className="relative h-20 w-20 overflow-hidden rounded-md border border-[var(--color-hairline)]"
                        >
                          <Image
                            src={item.previewUrl}
                            alt={item.name}
                            width={80}
                            height={80}
                            style={{ objectFit: 'cover' }}
                          />
                          <Button
                            size="small"
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            className="!absolute right-0 top-0"
                            aria-label={`移除图片 ${item.name}`}
                            onClick={() => handleRemoveImage(item.uid)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  <FieldHint>
                    仅支持 png / jpg / jpeg / gif / webp / bmp，最多 {DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT} 张、单张不超过
                    10MB；创建成功后自动上传到该偏差。
                  </FieldHint>
                </div>
              </Form.Item>
            </Col>
          </Row>

          <div className="mt-2 flex justify-end gap-2 border-t border-[var(--color-hairline-soft)] pt-4">
            <Button onClick={handleCancel} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              提交
            </Button>
          </div>
        </Form>
      </SectionCard>
    </div>
  )
}