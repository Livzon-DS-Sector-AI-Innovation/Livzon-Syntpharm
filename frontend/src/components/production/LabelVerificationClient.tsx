'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useState } from 'react'
import {
  Input,
  Select,
  DatePicker,
  Button,
  Space,
  Row,
  Col,
  Modal,
  Form,
  InputNumber,
  Checkbox,
  Upload,
  Alert,
  Descriptions,
} from 'antd'
import { CheckCircleOutlined, CloseCircleOutlined, BarChartOutlined, PlusOutlined, UploadOutlined, LoadingOutlined, RobotOutlined} from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { LabelVerification, LabelVerificationCreateInput } from '@/types/label-verification'
import { fetchLabelVerifications, fetchLabelVerificationStatistics } from '@/lib/api/client/label-verification'
import { unwrapPaginated, unwrapResponse } from '@/lib/api/envelope'
import { queryKeys } from '@/lib/query/keys'
import type { AutoCompareResult } from '@/types/label-verification'
import { createLabelVerification, autoCompareVideo } from '@/actions/label-verification'
import dayjs from 'dayjs'
import { uploadLabelVerificationVideo } from '@/actions/production'
import { useQuery, useQueryClient } from '@tanstack/react-query'

const { RangePicker } = DatePicker
const { Option } = Select

interface LabelVerificationClientProps {
  initialVerifications: LabelVerification[]
  initialTotal: number
}

// CheckItem component
const CheckItem = ({ label, passed }: { label: string; passed: boolean }) => (
  <div className="mb-2 flex items-center gap-2">
    {passed ? (
      <CheckCircleOutlined className="text-[length:var(--fs-title)] text-[var(--sem-success)]" />
    ) : (
      <CloseCircleOutlined className="text-[length:var(--fs-title)] text-[var(--sem-error)]" />
    )}
    <span>{label}</span>
    <StatusBadge tone={passed ? 'success' : 'error'}>{passed ? '一致' : '不一致'}</StatusBadge>
  </div>
)

// AutoCompareResultPanel component
const AutoCompareResultPanel = ({ result }: { result: AutoCompareResult }) => {
  const checkLabels: Record<string, string> = {
    check_batch_number: '1. 标签批号对比',
    check_production_date: '2. 每桶生产日期对比',
    check_expiry_date: '3. 每桶有效期至对比',
    check_standard_barrels: '4. 整桶数量/桶号/重量对比',
    check_remainder_barrel: '5. 零头数量/桶号/重量对比',
    check_total_weight: '6. 总重量对比',
    check_all_barrels_identified: '7. 是否识别到每一桶',
    check_exception_handled: '8. 异常处理',
  }

  return (
    <div className="mb-4 mt-2 rounded-lg bg-[var(--bg-subtle)] p-4">
      <div className="mb-3 flex items-center justify-between">
        <strong><RobotOutlined /> AI 自动对比结果</strong>
        <Space>
          <StatusBadge tone={result.confidence >= 70 ? 'success' : result.confidence >= 50 ? 'warning' : 'error'}>
            置信度 {result.confidence}%
          </StatusBadge>
          <StatusBadge tone="neutral">提取 {result.frames_count} 帧</StatusBadge>
          {result.retry_count > 0 && <StatusBadge tone="warning">重试 {result.retry_count} 次</StatusBadge>}
        </Space>
      </div>

      {/* 8项结论 */}
      <div className="mb-3">
        {Object.entries(result.checks).map(([key, passed]) => (
          <div key={key} className="mb-1 flex items-center gap-2">
            {passed ? (
              <CheckCircleOutlined style={{ color: 'var(--ant-color-success)' }} />
            ) : (
              <CloseCircleOutlined style={{ color: 'var(--ant-color-error)' }} />
            )}
            <span className="text-[length:var(--fs-body)]">{checkLabels[key] || key}</span>
            {result.reasons?.[key] && (
              <span className="ml-1 text-xs text-[var(--text-tertiary)]">
                — {result.reasons[key]}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* AI 识别到的数据 */}
      <Descriptions size="small" column={3} bordered className="text-[length:var(--fs-caption)]">
        <Descriptions.Item label="AI识别批号">{result.ai_data.batch_number || '未识别'}</Descriptions.Item>
        <Descriptions.Item label="AI识别生产日期">{result.ai_data.production_date || '未识别'}</Descriptions.Item>
        <Descriptions.Item label="AI识别有效期至">{result.ai_data.expiry_date || '未识别'}</Descriptions.Item>
        <Descriptions.Item label="AI识别总桶数">{result.ai_data.total_barrels ?? '未识别'}</Descriptions.Item>
        <Descriptions.Item label="AI识别整桶数">{result.ai_data.standard_barrels ?? '未识别'}</Descriptions.Item>
        <Descriptions.Item label="AI识别总重量">{result.ai_data.total_weight != null ? `${result.ai_data.total_weight}kg` : '未识别'}</Descriptions.Item>
      </Descriptions>

      {(result.notes || result.confidence < 70) && (
        <Alert
          type={result.confidence < 70 ? 'warning' : 'info'}
          className="mt-2"
          showIcon
          title={result.confidence < 70 ? '置信度较低，建议人工复核' : result.notes}
          description={
            [
              result.confidence < 70
                ? 'AI 识别不够清晰，已自动降低帧率多次尝试，但仍建议人工确认结果。'
                : null,
              result.confidence < 70 ? result.notes : null,
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
        />
      )}
    </div>
  )
}

export default function LabelVerificationClient({
  initialVerifications,
  initialTotal,
}: LabelVerificationClientProps) {
  const { message } = useAppError()

  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [batchNumber, setBatchNumber] = useState('')
  const [productName, setProductName] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [createForm] = Form.useForm()
  const [videoUploading, setVideoUploading] = useState(false)
  const [selectedRecord, setSelectedRecord] = useState<LabelVerification | null>(null)

  // 自动对比相关状态
  const [autoComparing, setAutoComparing] = useState(false)
  const [autoCompareResult, setAutoCompareResult] = useState<AutoCompareResult | null>(null)
  const [autoCompareProgress, setAutoCompareProgress] = useState('')

  const { data: verificationsData, isLoading: loading } = useQuery({
    queryKey: queryKeys.labelVerifications({
      batchNumber,
      productName,
      filterStatus,
      dateRange: dateRange ? [dateRange[0]?.toISOString(), dateRange[1]?.toISOString()] : null,
      page,
      pageSize,
    }),
    queryFn: async () =>
      unwrapPaginated<LabelVerification>(
        await fetchLabelVerifications({
          batch_number: batchNumber || undefined,
          product_name: productName || undefined,
          result_status: filterStatus || undefined,
          start_date: dateRange?.[0]?.format('YYYY-MM-DD'),
          end_date: dateRange?.[1]?.format('YYYY-MM-DD'),
          page,
          page_size: pageSize,
        }),
      ),
  })

  const verifications = verificationsData?.items ?? initialVerifications
  const total = verificationsData?.total ?? initialTotal

  const { data: statistics = null } = useQuery({
    queryKey: queryKeys.labelVerificationStatistics,
    queryFn: async () => unwrapResponse(await fetchLabelVerificationStatistics()),
  })

  const handlePageChange = (newPage: number, newPageSize: number) => {
    setPage(newPage)
    setPageSize(newPageSize)
  }

  const handleFilterChange = (key: string, value: unknown) => {
    if (key === 'result_status') setFilterStatus((value as string) || '')
    setPage(1)
  }

  const handleResetFilters = () => {
    setBatchNumber('')
    setProductName('')
    setFilterStatus('')
    setDateRange(null)
    setPage(1)
  }

  const handleVideoUpload = async (file: File) => {
    setVideoUploading(true)
    try {
      const result = await uploadLabelVerificationVideo(file)
      createForm.setFieldsValue({
        video_file_key: result.data.file_key,
        video_file_name: result.data.file_name,
      })
      message.success('视频上传成功')
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '上传失败')
    } finally {
      setVideoUploading(false)
    }
    return false
  }

  // ─── 自动对比 ───

  const handleAutoCompare = async () => {
    try {
      const values = await createForm.validateFields([
        'video_file_key', 'batch_number', 'product_name',
        'production_date', 'expiry_date',
        'total_barrels', 'standard_barrels', 'remainder_barrel',
        'standard_weight', 'remainder_weight', 'total_weight',
      ])

      setAutoComparing(true)
      setAutoCompareResult(null)
      setAutoCompareProgress('正在分析视频，提取标签信息...')

      const result = await autoCompareVideo({
        video_file_key: values.video_file_key,
        batch_number: values.batch_number,
        product_name: values.product_name,
        production_date: values.production_date.format('YYYY-MM-DD'),
        expiry_date: values.expiry_date.format('YYYY-MM-DD'),
        total_barrels: values.total_barrels,
        standard_barrels: values.standard_barrels,
        remainder_barrel: values.remainder_barrel,
        standard_weight: values.standard_weight,
        remainder_weight: values.remainder_weight,
        total_weight: values.total_weight,
      })

      setAutoCompareProgress('')
      const compareData = result.data
      setAutoCompareResult(compareData)

      // 自动填充 8 项核对结论
      createForm.setFieldsValue({
        check_batch_number: compareData.checks.check_batch_number,
        check_production_date: compareData.checks.check_production_date,
        check_expiry_date: compareData.checks.check_expiry_date,
        check_standard_barrels: compareData.checks.check_standard_barrels,
        check_remainder_barrel: compareData.checks.check_remainder_barrel,
        check_total_weight: compareData.checks.check_total_weight,
        check_all_barrels_identified: compareData.checks.check_all_barrels_identified,
        check_exception_handled: compareData.checks.check_exception_handled,
        result_status: compareData.result_status,
        result_summary: compareData.result_summary,
      })

      if (compareData.confidence >= 70) {
        message.success(`自动对比完成，置信度 ${compareData.confidence}%`)
      } else {
        message.warning(`对比完成但置信度较低 (${compareData.confidence}%)，建议人工复核`)
      }
    } catch (err: unknown) {
      setAutoCompareProgress('')
      if (err && typeof err === "object" && "errorFields" in err) {
        message.warning('请先填写表单基本信息并上传视频')
      } else {
        message.error((err instanceof Error ? err.message : null) || '自动对比失败')
      }
    } finally {
      setAutoComparing(false)
    }
  }

  const handleCreate = async (values: Record<string, unknown>) => {
    try {
      const data: LabelVerificationCreateInput = {
        batch_number: values.batch_number as string,
        product_name: values.product_name as string,
        production_date: (values.production_date as { format: (format: string) => string }).format('YYYY-MM-DD'),
        expiry_date: (values.expiry_date as { format: (format: string) => string }).format('YYYY-MM-DD'),
        total_barrels: values.total_barrels as number,
        standard_barrels: values.standard_barrels as number,
        remainder_barrel: values.remainder_barrel as number,
        standard_weight: values.standard_weight as number,
        remainder_weight: values.remainder_weight as number,
        total_weight: values.total_weight as number,
        check_batch_number: values.check_batch_number as boolean,
        check_production_date: values.check_production_date as boolean,
        check_expiry_date: values.check_expiry_date as boolean,
        check_standard_barrels: values.check_standard_barrels as boolean,
        check_remainder_barrel: values.check_remainder_barrel as boolean,
        check_total_weight: values.check_total_weight as boolean,
        check_all_barrels_identified: values.check_all_barrels_identified as boolean,
        check_exception_handled: values.check_exception_handled as boolean,
        result_status: values.result_status as string,
        result_summary: values.result_summary as string,
        video_file_key: values.video_file_key as string,
        video_file_name: values.video_file_name as string,
        verification_date: (values.verification_date as { format: (format: string) => string }).format('YYYY-MM-DD'),
        verification_time: (values.verification_time as { format: (format: string) => string }).format('YYYY-MM-DDTHH:mm:ss'),
        remarks: values.remarks as string,
      }
      await createLabelVerification(data)
      message.success('创建成功')
      setCreateModalOpen(false)
      createForm.resetFields()
      setAutoCompareResult(null)
      queryClient.invalidateQueries({ queryKey: ['label-verifications'] })
      queryClient.invalidateQueries({ queryKey: ['label-verification-statistics'] })
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '创建失败')
    }
  }

  const showDetail = (record: LabelVerification) => {
    setSelectedRecord(record)
    setDetailModalOpen(true)
  }

  const columns: DataTableColumn<LabelVerification>[] = [
    {
      title: '批号',
      dataIndex: 'batch_number',
      key: 'batch_number',
      width: 120,
    },
    {
      title: '产品名称',
      dataIndex: 'product_name',
      key: 'product_name',
      width: 150,
    },
    {
      title: '生产日期',
      dataIndex: 'production_date',
      key: 'production_date',
      width: 110,
      render: (date: string) => dayjs(date).format('YYYY-MM-DD'),
    },
    {
      title: '有效期至',
      dataIndex: 'expiry_date',
      key: 'expiry_date',
      width: 110,
      render: (date: string) => dayjs(date).format('YYYY-MM-DD'),
    },
    {
      title: '桶数',
      dataIndex: 'total_barrels',
      key: 'total_barrels',
      width: 80,
      align: 'center' as const,
      render: (val: number) => `${val}桶`,
    },
    {
      title: '总重量',
      dataIndex: 'total_weight',
      key: 'total_weight',
      width: 100,
      align: 'center' as const,
      render: (val: number) => `${val}kg`,
    },
    {
      title: '复核结论',
      dataIndex: 'result_status',
      key: 'result_status',
      width: 120,
      render: (status: string) => (
        <StatusBadge tone={status === '全部一致' ? 'success' : 'error'}>{status}</StatusBadge>
      ),
    },
    {
      title: '复核时间',
      dataIndex: 'verification_time',
      key: 'verification_time',
      width: 160,
      render: (time: string) => dayjs(time).format('YYYY-MM-DD HH:mm'),
    },
    {
      title: '操作',
      key: 'action',
      width: 80,
      fixed: 'right' as const,
      render: (_: unknown, record: LabelVerification) => (
        <Button type="link" size="small" onClick={() => showDetail(record)}>
          详情
        </Button>
      ),
    },
  ]



  return (
    <PageContainer variant="list">
      <PageHeader title="标签复核" />

      {/* 统计卡片 */}
      {statistics && (
        <StatRow columns={4}>
          <StatCard label="总复核次数" value={statistics.total ?? 0} icon={<BarChartOutlined />} />
          <StatCard
            label="全部一致"
            value={statistics.all_match ?? 0}
            tone="success"
            icon={<CheckCircleOutlined />}
          />
          <StatCard
            label="存在差异"
            value={statistics.has_difference ?? 0}
            tone="error"
            icon={<CloseCircleOutlined />}
          />
          <StatCard
            label="一致率"
            value={Number(statistics.match_rate ?? 0).toFixed(1)}
            suffix="%"
            tone={statistics.match_rate >= 90 ? 'success' : 'warning'}
          />
        </StatRow>
      )}

      {/* 筛选和表格 */}
      <DataTable<LabelVerification>
        tableId="production-label-verifications"
        columns={columns}
        dataSource={verifications}
        rowKey="id"
        loading={loading}
        serverSide
        toolbarExtra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateModalOpen(true)}>
            新增
          </Button>
        }
        search={{
          value: batchNumber,
          onChange: (value) => {
            setBatchNumber(value)
            setPage(1)
          },
          placeholder: '批号搜索',
        }}
        filters={[
          {
            key: 'result_status',
            label: '结论状态',
            type: 'select',
            options: [
              { value: '全部一致', label: '全部一致' },
              { value: '存在差异', label: '存在差异' },
            ],
          },
        ]}
        filterValues={{ result_status: filterStatus }}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        extraFilters={
          <Space wrap>
            <Input
              placeholder="产品名称搜索"
              value={productName}
              onChange={(e) => {
                setProductName(e.target.value)
                setPage(1)
              }}
              style={{ width: 180 }}
              allowClear
            />
            <RangePicker
              value={dateRange}
              onChange={(dates) => {
                setDateRange(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null] | null)
                setPage(1)
              }}
              placeholder={['复核开始日期', '复核结束日期']}
            />
          </Space>
        }
        pagination={{
          current: page,
          pageSize,
          total,
          showQuickJumper: true,
          onChange: handlePageChange,
        }}
        scroll={{ x: 1200 }}
      />

      {/* 新增弹窗 */}
      <Modal
        title="新增标签复核记录"
        open={createModalOpen}
        onCancel={() => { setCreateModalOpen(false); createForm.resetFields(); setAutoCompareResult(null) }}
        onOk={() => createForm.submit()}
        width={850}
        okText="保存"
        cancelText="取消"
      >
        <Form
          form={createForm}
          layout="vertical"
          onFinish={handleCreate}
          className="max-h-[70vh] overflow-auto pr-2"
        >
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="batch_number" label="批号" rules={[{ required: true, message: '请输入批号' }]}>
                <Input placeholder="如 QS32603006" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="product_name" label="产品名称" rules={[{ required: true, message: '请输入产品名称' }]}>
                <Input placeholder="产品名称" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="production_date" label="生产日期" rules={[{ required: true, message: '请选择生产日期' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="expiry_date" label="有效期至" rules={[{ required: true, message: '请选择有效期' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="total_barrels" label="总桶数" rules={[{ required: true }]}>
                <InputNumber min={1} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="standard_barrels" label="整桶数" rules={[{ required: true }]}>
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="remainder_barrel" label="零头桶数" rules={[{ required: true }]}>
                <InputNumber min={0} max={1} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="standard_weight" label="整桶重量(kg)" rules={[{ required: true }]}>
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="remainder_weight" label="零头重量(kg)" rules={[{ required: true }]}>
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="total_weight" label="总重量(kg)" rules={[{ required: true }]}>
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>

          {/* 视频上传 */}
          <Row gutter={16}>
            <Col span={24}>
              <Form.Item label="上传视频" required>
                <Upload.Dragger
                  name="file"
                  accept="video/*"
                  showUploadList={false}
                  beforeUpload={handleVideoUpload}
                  disabled={videoUploading || autoComparing}
                >
                  <p className="m-0 text-[length:var(--fs-dialog)] text-[var(--brand-primary)]">
                    {videoUploading ? <LoadingOutlined /> : <UploadOutlined />}
                  </p>
                  <p className="mt-2 text-[length:var(--fs-body)]">点击或拖拽视频文件到此区域上传</p>
                  <p className="mt-1 text-[length:var(--fs-caption)] text-[var(--text-secondary)]">
                    支持 MP4、AVI、MOV 等视频格式
                  </p>
                </Upload.Dragger>
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="video_file_key" hidden>
                <Input />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="video_file_name" label="视频文件名">
                <Input placeholder="上传后自动填充" readOnly />
              </Form.Item>
            </Col>
          </Row>

          {/* 自动对比按钮 */}
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.video_file_key !== cur.video_file_key}>
            {({ getFieldValue }) => {
              const hasVideo = !!getFieldValue('video_file_key')
              return (
                <div className="mb-4">
                  <Button
                    type="primary"
                    icon={autoComparing ? <LoadingOutlined /> : <RobotOutlined />}
                    onClick={handleAutoCompare}
                    disabled={!hasVideo || autoComparing}
                    loading={autoComparing}
                    block
                    size="large"
                    className="mb-2"
                  >
                    {autoComparing ? '正在分析视频...' : '自动对比（AI 分析视频与表单数据）'}
                  </Button>
                  {autoComparing && (
                    <div className="text-center text-[13px] text-[var(--text-secondary)]">
                      <LoadingOutlined className="mr-2" />
                      {autoCompareProgress || 'AI 正在识别标签信息，请稍候...'}
                    </div>
                  )}
                </div>
              )
            }}
          </Form.Item>

          {/* 自动对比结果 */}
          {autoCompareResult && <AutoCompareResultPanel result={autoCompareResult} />}

          {/* 8项核对结论（可手动修改） */}
          <div className="mb-4 font-semibold">
            8项核对结论
            <span className="ml-2 text-xs font-normal text-[var(--text-tertiary)]">
              （可通过自动对比填充，也可手动修改）
            </span>
          </div>
          <Row gutter={[16, 8]}>
            <Col span={12}><Form.Item name="check_batch_number" valuePropName="checked" initialValue={true}><Checkbox>1. 标签批号对比</Checkbox></Form.Item></Col>
            <Col span={12}><Form.Item name="check_production_date" valuePropName="checked" initialValue={true}><Checkbox>2. 每桶生产日期对比</Checkbox></Form.Item></Col>
            <Col span={12}><Form.Item name="check_expiry_date" valuePropName="checked" initialValue={true}><Checkbox>3. 每桶有效期至对比</Checkbox></Form.Item></Col>
            <Col span={12}><Form.Item name="check_standard_barrels" valuePropName="checked" initialValue={true}><Checkbox>4. 整桶数量/桶号/重量对比</Checkbox></Form.Item></Col>
            <Col span={12}><Form.Item name="check_remainder_barrel" valuePropName="checked" initialValue={true}><Checkbox>5. 零头数量/桶号/重量对比</Checkbox></Form.Item></Col>
            <Col span={12}><Form.Item name="check_total_weight" valuePropName="checked" initialValue={true}><Checkbox>6. 总重量对比</Checkbox></Form.Item></Col>
            <Col span={12}><Form.Item name="check_all_barrels_identified" valuePropName="checked" initialValue={true}><Checkbox>7. 是否识别到每一桶</Checkbox></Form.Item></Col>
            <Col span={12}><Form.Item name="check_exception_handled" valuePropName="checked" initialValue={true}><Checkbox>8. 异常处理</Checkbox></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="result_status" label="总体结论" rules={[{ required: true }]}>
                <Select>
                  <Option value="全部一致">全部一致</Option>
                  <Option value="存在差异">存在差异</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="result_summary" label="结论摘要" rules={[{ required: true }]}>
                <Input placeholder="如 ✅✅✅ 全部一致" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="verification_date" label="复核日期" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="verification_time" label="复核时间" rules={[{ required: true }]}>
                <DatePicker showTime style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="remarks" label="备注">
            <Input.TextArea rows={2} placeholder="备注信息" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 详情弹窗 */}
      <Modal
        title="标签复核详情"
        open={detailModalOpen}
        onCancel={() => setDetailModalOpen(false)}
        footer={[
          <Button key="close" onClick={() => setDetailModalOpen(false)}>
            关闭
          </Button>,
        ]}
        width={700}
      >
        {selectedRecord && (
          <div>
            <Row gutter={[16, 16]}>
              <Col span={12}>
                <strong>批号：</strong>{selectedRecord.batch_number}
              </Col>
              <Col span={12}>
                <strong>产品名称：</strong>{selectedRecord.product_name}
              </Col>
              <Col span={12}>
                <strong>生产日期：</strong>{dayjs(selectedRecord.production_date).format('YYYY-MM-DD')}
              </Col>
              <Col span={12}>
                <strong>有效期至：</strong>{dayjs(selectedRecord.expiry_date).format('YYYY-MM-DD')}
              </Col>
              <Col span={12}>
                <strong>总桶数：</strong>{selectedRecord.total_barrels}桶（整桶{selectedRecord.standard_barrels} + 零头{selectedRecord.remainder_barrel}）
              </Col>
              <Col span={12}>
                <strong>总重量：</strong>{selectedRecord.total_weight}kg
              </Col>
              <Col span={12}>
                <strong>整桶重量：</strong>{selectedRecord.standard_weight}kg
              </Col>
              <Col span={12}>
                <strong>零头重量：</strong>{selectedRecord.remainder_weight}kg
              </Col>
            </Row>

            <div className="mt-6 mb-4">
              <strong>8项核对结论：</strong>
            </div>
            <div className="pl-2">
              <CheckItem label="1. 标签批号对比" passed={selectedRecord.check_batch_number} />
              <CheckItem label="2. 每桶生产日期对比" passed={selectedRecord.check_production_date} />
              <CheckItem label="3. 每桶有效期至对比" passed={selectedRecord.check_expiry_date} />
              <CheckItem label="4. 整桶数量/桶号/重量对比" passed={selectedRecord.check_standard_barrels} />
              <CheckItem label="5. 零头数量/桶号/重量对比" passed={selectedRecord.check_remainder_barrel} />
              <CheckItem label="6. 总重量对比" passed={selectedRecord.check_total_weight} />
              <CheckItem label="7. 是否识别到每一桶" passed={selectedRecord.check_all_barrels_identified} />
              <CheckItem label="8. 异常处理" passed={selectedRecord.check_exception_handled} />
            </div>

            <div className="mt-6">
              <strong>总体结论：</strong>
              <span className="ml-2">
                <StatusBadge tone={selectedRecord.result_status === '全部一致' ? 'success' : 'error'}>
                  {selectedRecord.result_summary}
                </StatusBadge>
              </span>
            </div>

            {selectedRecord.video_file_name && (
              <div className="mt-4">
                <strong>视频来源：</strong>{selectedRecord.video_file_name}
                {selectedRecord.video_frame_count && ` (${selectedRecord.video_frame_count}帧 @ ${selectedRecord.video_fps}fps)`}
              </div>
            )}

            <div className="mt-2">
              <strong>复核时间：</strong>{dayjs(selectedRecord.verification_time).format('YYYY-MM-DD HH:mm:ss')}
            </div>
          </div>
        )}
      </Modal>
    </PageContainer>
  )
}
