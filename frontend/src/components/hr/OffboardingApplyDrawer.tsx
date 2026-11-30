'use client'

import { useState } from 'react'
import { Alert, App, Button, DatePicker, Descriptions, Drawer, Form, Input, Select, Space, Upload } from 'antd'
import type { UploadFile } from 'antd'
import { InboxOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

interface Props {
  open: boolean
  onClose: () => void
  applicant?: {
    name: string
    employeeNo?: string | null
    department?: string | null
    position?: string | null
  }
}

const LEAVE_CATEGORY_OPTIONS = [
  { value: '主动离职', label: '主动离职（转正后）' },
  { value: '试用期离职', label: '试用期内离职' },
  { value: '实习生离职', label: '实习生离职' },
]

interface ApplyFormValues {
  leave_category: string
  leave_reason: string
  expect_leave_date: dayjs.Dayjs
  attachments?: UploadFile[]
}

/**
 * 发起离职申请。
 *
 * 后端创建接口尚未开放：表单做完整的必填与格式校验，提交只提示「接口接入后可用」，
 * 不调用任何接口、不落库，关闭抽屉后已填写内容保留在同一会话中。
 */
export default function OffboardingApplyDrawer({ open, onClose, applicant }: Props) {
  const { message } = App.useApp()
  const [form] = Form.useForm<ApplyFormValues>()
  const [fileList, setFileList] = useState<UploadFile[]>([])

  const handleSubmit = async () => {
    try {
      await form.validateFields()
    } catch {
      return
    }
    message.info('创建离职申请接口接入后可用：当前填写内容不会保存，可先截图留档或按流程在飞书发起。')
  }

  return (
    <Drawer
      title="发起离职申请"
      open={open}
      onClose={onClose}
      width={560}
      destroyOnHidden={false}
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={handleSubmit}>
            提交申请
          </Button>
        </Space>
      }
    >
      <div className="space-y-4">
        <Alert
          type="info"
          showIcon
          message="提交前请确认提前期"
          description="转正员工需提前 30 天提交，试用期员工提前 3 天提交；提交后由部门负责人、分管领导、安全环保部、人事行政部依次审批，主管级及以上增加总经理审批。"
        />

        <Descriptions size="small" column={2} bordered>
          <Descriptions.Item label="姓名">{applicant?.name ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="工号">{applicant?.employeeNo ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="部门">{applicant?.department ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="岗位">{applicant?.position ?? '—'}</Descriptions.Item>
        </Descriptions>

        <Form form={form} layout="vertical" requiredMark="optional">
          <Form.Item
            name="leave_category"
            label="离职类别"
            rules={[{ required: true, message: '请选择离职类别' }]}
            extra="被动离职、合同到期不续签仍走纸质流程，不在平台发起。"
          >
            <Select placeholder="请选择" options={LEAVE_CATEGORY_OPTIONS} />
          </Form.Item>
          <Form.Item
            name="leave_reason"
            label="离职原因"
            rules={[
              { required: true, message: '请填写离职原因' },
              { max: 255, message: '最多 255 个字符' },
            ]}
          >
            <Input.TextArea rows={4} placeholder="请简要说明离职原因" maxLength={255} showCount />
          </Form.Item>
          <Form.Item
            name="expect_leave_date"
            label="预计最后工作日"
            rules={[{ required: true, message: '请选择预计最后工作日' }]}
            extra="最终最后工作日由人事行政部核算后确认。"
          >
            <DatePicker
              style={{ width: '100%' }}
              disabledDate={(current) => current && current < dayjs().startOf('day')}
            />
          </Form.Item>
          <Form.Item name="attachments" label="辞职申请书（如有）" extra="支持 PDF / Word / 图片，单个不超过 10MB。">
            <Upload.Dragger
              fileList={fileList}
              maxCount={1}
              beforeUpload={(file) => {
                const overSize = file.size > 10 * 1024 * 1024
                if (overSize) {
                  message.warning('文件超过 10MB，请压缩后重试')
                  return Upload.LIST_IGNORE
                }
                return false
              }}
              onChange={({ fileList: next }) => setFileList(next.slice(-1))}
              onRemove={() => setFileList([])}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">点击或拖拽文件到此区域</p>
              <p className="ant-upload-hint">文件仅在本页面预览，接口接入后再随申请提交</p>
            </Upload.Dragger>
          </Form.Item>
        </Form>
      </div>
    </Drawer>
  )
}