'use client'

/**
 * 法规清单管理卡片：上传 / 停用 / 删除 / 查看条目。
 *
 * 与原系统的差别（都是有意的）：
 * - 清单名可以自建，不再写死那 4 份名录；
 * - 上传后给出逐行校验报告（成功 N 条 / 跳过 M 条 + 行号原因），原系统只报"添加了 N 条"；
 * - 删除是软删，误删可恢复，历史报告不受影响。
 */

import { useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import type { UploadFile } from 'antd'
import { DeleteOutlined, DownloadOutlined, UploadOutlined } from '@ant-design/icons'
import { useRouter } from 'next/navigation'
import {
  deleteRegulatoryListAction,
  importRegulatoryListAction,
  toggleRegulatoryListAction,
} from '@/actions/research/safety-assessment'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
import type { SaRegulatoryImportReport, SaRegulatoryList } from '@/types/research/safety-assessment'

interface RegulatoryAdminCardProps {
  lists: SaRegulatoryList[]
  canManage: boolean
  /**
   * 数据变更后的额外回调。
   *
   * 卡片本身靠 `router.refresh()` 让服务端页面重新取数；嵌进模块配置页签后
   * 数据来自客户端查询（React Query），服务端 refresh 不会刷新它，需要这个回调
   * 让调用方重新拉取。
   */
  onChanged?: () => void
}

interface UploadFormValues {
  name: string
  authority?: string
  version?: string
  description?: string
  mode: 'overwrite' | 'new_version'
}

export function RegulatoryAdminCard({ lists, canManage, onChanged }: RegulatoryAdminCardProps) {
  const { message } = useAppError()
  const router = useRouter()
  const refreshList = useListRefresh()
  const [form] = Form.useForm<UploadFormValues>()
  const [open, setOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [fileList, setFileList] = useState<UploadFile[]>([])
  const [report, setReport] = useState<SaRegulatoryImportReport | null>(null)

  function openModal() {
    form.resetFields()
    form.setFieldsValue({ mode: 'overwrite' })
    setFileList([])
    setReport(null)
    setOpen(true)
  }

  async function submit() {
    const values = await form.validateFields()
    const file = fileList[0]?.originFileObj
    if (!file) {
      message.warning('请选择要上传的文件')
      return
    }
    const formData = new FormData()
    formData.append('name', values.name)
    formData.append('file', file as File, file.name)
    if (values.authority) formData.append('authority', values.authority)
    if (values.version) formData.append('version', values.version)
    if (values.description) formData.append('description', values.description)
    formData.append('mode', values.mode)

    setUploading(true)
    try {
      const result = await importRegulatoryListAction(formData)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      setReport(result.report)
      message.success(`导入完成：成功 ${result.report.inserted} 条`)
      await refreshList([queryKeys.researchSafetyRegulatoryLists])
      router.refresh()
      onChanged?.()
    } finally {
      setUploading(false)
    }
  }

  async function remove(id: string) {
    const result = await deleteRegulatoryListAction(id)
    if (!result.ok) {
      message.error(result.message ?? '操作失败')
      return
    }
    message.success(result.message ?? '已删除')
    await refreshList([queryKeys.researchSafetyRegulatoryLists])
    router.refresh()
    onChanged?.()
  }

  async function toggle(id: string, active: boolean) {
    const result = await toggleRegulatoryListAction(id, active)
    if (!result.ok) {
      message.error(result.message ?? '操作失败')
      return
    }
    message.success(result.message ?? '已更新')
    await refreshList([queryKeys.researchSafetyRegulatoryLists])
    router.refresh()
    onChanged?.()
  }

  const columns = [
    {
      title: '清单名称',
      dataIndex: 'name',
      render: (value: string, row: SaRegulatoryList) => (
        <Space size={6}>
          <span>{value}</span>
          {row.source === 'upload' ? <Tag color="blue">企业上传</Tag> : <Tag>内置</Tag>}
          {row.is_active === false ? <Tag color="default">已停用</Tag> : null}
        </Space>
      ),
    },
    { title: '发布机构', dataIndex: 'authority', render: (value: string | null) => value || '—' },
    { title: '版本', dataIndex: 'version', render: (value: string | null) => value || '—' },
    {
      title: '条目数',
      dataIndex: 'entry_count',
      width: 100,
      render: (value: number | undefined) => (value ?? 0).toLocaleString(),
    },
    {
      title: '操作',
      width: 190,
      render: (_: unknown, row: SaRegulatoryList) => (
        <Space size={4}>
          {canManage ? (
            <Button size="small" onClick={() => void toggle(row.id, row.is_active === false)}>
              {row.is_active === false ? '启用' : '停用'}
            </Button>
          ) : null}
          {canManage ? (
            <Popconfirm
              title="删除该清单？"
              description="删除后不再参与新的命中检查，已导出的历史报告不受影响。"
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => void remove(row.id)}
            >
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          ) : null}
        </Space>
      ),
    },
  ]

  return (
    <Card
      size="small"
      title="法规清单管理"
      extra={
        <Space>
          <a href="/api/v1/research/safety-assessment/regulatory/template" target="_blank" rel="noreferrer">
            <Button size="small" icon={<DownloadOutlined />}>
              下载模板
            </Button>
          </a>
          {canManage ? (
            <Button size="small" type="primary" icon={<UploadOutlined />} onClick={openModal}>
              上传清单
            </Button>
          ) : null}
        </Space>
      }
      styles={{ body: { padding: 12 } }}
    >
      <Table
        size="small"
        rowKey="id"
        dataSource={lists}
        columns={columns}
        pagination={false}
        locale={{ emptyText: '暂无法规清单' }}
      />

      <Modal
        open={open}
        title="上传法规清单"
        onCancel={() => setOpen(false)}
        onOk={() => void submit()}
        okText="导入"
        cancelText="取消"
        confirmLoading={uploading}
        width={640}
        destroyOnHidden
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          title="支持 CSV / JSON / XLSX（不支持旧版 .xls）"
          description={
            <div style={{ fontSize: 12, lineHeight: 1.9 }}>
              <div>· 表头需含「CAS号」和「物质名称」两列（类别、限值可选），表头必须在<b>第一行</b>。</div>
              <div>
                · Excel 只读<b>第一个工作表</b>；CSV 必须是 <b>UTF-8</b>（Excel 另存为「CSV UTF-8（逗号分隔）」，
                直接存普通 CSV 会是 GBK，物质名称会变乱码）。
              </div>
              <div>· 上传前逐行校验 CAS 校验位；不合法的行会跳过，并列出行号与原因。</div>
              <div>· 下载的模板自带 1 行示例（甲醇），<b>上传前请删除或替换</b>。</div>
              <div>· PDF / Word 名录不支持直接上传，请先复制表格到 Excel 另存为 CSV UTF-8。</div>
            </div>
          }
        />
        <Form form={form} layout="vertical" initialValues={{ mode: 'overwrite' }}>
          <Form.Item name="name" label="清单名称" rules={[{ required: true, message: '请填写清单名称' }]}>
            <Input placeholder="例如：企业重点监管化学品清单" maxLength={200} />
          </Form.Item>
          <Space size={12} style={{ width: '100%' }}>
            <Form.Item name="authority" label="发布机构" style={{ width: 260 }}>
              <Input placeholder="例如：本企业 / 应急管理部" maxLength={100} />
            </Form.Item>
            <Form.Item name="version" label="版本 / 年份" style={{ width: 160 }}>
              <Input placeholder="例如：2026" maxLength={50} />
            </Form.Item>
          </Space>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} maxLength={500} placeholder="清单来源、适用范围等（可选）" />
          </Form.Item>
          <Form.Item label="文件" required>
            <Upload
              maxCount={1}
              fileList={fileList}
              accept=".csv,.json,.xlsx,.xlsm,.txt"
              beforeUpload={() => false}
              onChange={({ fileList: next }) => setFileList(next.slice(-1))}
            >
              <Button icon={<UploadOutlined />}>选择文件</Button>
            </Upload>
          </Form.Item>
          <Form.Item name="mode" label="同名清单已存在时">
            <Radio.Group>
              <Radio value="overwrite">覆盖旧条目（推荐）</Radio>
              <Radio value="new_version">另存为新版本</Radio>
            </Radio.Group>
          </Form.Item>
        </Form>

        {report ? (
          <Alert
            type={report.skipped_total > 0 ? 'warning' : 'success'}
            showIcon
            title={`导入结果：成功 ${report.inserted} 条，跳过 ${report.skipped_total} 条${
              report.replaced ? `（覆盖旧条目 ${report.replaced} 条）` : ''
            }`}
            description={
              (report.skipped ?? []).length ? (
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {(report.skipped ?? []).map((item) => (
                    <li key={`${item.row}-${item.reason}`}>
                      <Typography.Text type="secondary">第 {item.row} 行：</Typography.Text>
                      {item.reason}
                    </li>
                  ))}
                </ul>
              ) : (
                '全部数据行通过校验。'
              )
            }
          />
        ) : null}
      </Modal>
    </Card>
  )
}