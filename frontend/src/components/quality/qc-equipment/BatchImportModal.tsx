'use client'

import { useCallback, useState } from 'react'
import {
  Alert,
  Button,
  Modal,
  Popconfirm,
  Segmented,
  Space,
  Spin,
  Statistic,
  Steps,
  Table,
  Tag,
  Upload,
} from 'antd'
import { DownloadOutlined, InboxOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { confirmQcEquipmentImportAction, uploadQcEquipmentImportAction } from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { usePollingJob, type PollingJobState } from '@/hooks/usePollingJob'
import {
  downloadQcImportFailedBlobClient,
  downloadQcTemplateBlobClient,
  fetchQcImportBatchClient,
  fetchQcImportRowsClient,
} from '@/lib/api/client/qc-equipment'
import { queryKeys } from '@/lib/query/keys'
import { filenameDateStamp, saveBlob } from '@/lib/utils/download'
import type { QcImportBatchStatus, QcImportRowItem } from '@/types/qc-equipment'

interface BatchImportModalProps {
  open: boolean
  onClose: () => void
  onImported: () => void
}

/** 适配 usePollingJob：把导入批次业务状态映射为 'running' | 'done' | 'failed' */
function mapBatchToPollingState(batch: QcImportBatchStatus): PollingJobState<QcImportBatchStatus> {
  const isRunning = batch.status === 'parsing' || batch.status === 'importing'
  const isFailed = batch.status === 'failed' || batch.status === 'cancelled'
  return {
    job_id: batch.id,
    status: isRunning ? 'running' : isFailed ? 'failed' : 'done',
    error: batch.error_message ?? null,
    result: batch,
  }
}

export function BatchImportModal({ open, onClose, onImported }: BatchImportModalProps) {
  const { message, showError } = useAppError()
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()
  const [batchId, setBatchId] = useState<string | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [downloadingTemplate, setDownloadingTemplate] = useState(false)
  const [downloadingFailed, setDownloadingFailed] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [rowStatusFilter, setRowStatusFilter] = useState<string>('all')
  const [rowPage, setRowPage] = useState(1)
  const [defaultTeamDeptId, setDefaultTeamDeptId] = useState<string | undefined>(undefined)

  const fetchBatchAsJob = useCallback(async (id: string) => {
    const batch = await fetchQcImportBatchClient(id)
    return mapBatchToPollingState(batch)
  }, [])

  const polling = usePollingJob<QcImportBatchStatus>({
    jobId: batchId,
    startedAt,
    queryKey: queryKeys.qcEquipmentImportBatch(batchId),
    fetchJob: fetchBatchAsJob,
  })

  const batch = polling.result
  const canQueryRows = Boolean(
    batchId && batch && (batch.status === 'validated' || batch.status === 'completed'),
  )
  const effectiveRowStatus = batch?.status === 'completed' ? 'all' : rowStatusFilter

  const rowsQuery = useQuery({
    queryKey: queryKeys.qcEquipmentImportRows(batchId, batch?.status, effectiveRowStatus, rowPage),
    queryFn: () =>
      fetchQcImportRowsClient(batchId as string, {
        status: effectiveRowStatus === 'all' ? undefined : effectiveRowStatus,
        page: rowPage,
        page_size: 10,
      }),
    enabled: canQueryRows,
  })

  const handleReset = () => {
    setBatchId(null)
    setStartedAt(null)
    setError(null)
    setRowStatusFilter('all')
    setRowPage(1)
    setDefaultTeamDeptId(undefined)
  }

  const handleClose = () => {
    const shouldRefresh = batch?.status === 'completed'
    handleReset()
    onClose()
    if (shouldRefresh) {
      onImported()
    }
  }

  const handleUploadFile = async (file: File) => {
    setUploading(true)
    setError(null)
    try {
      const formData = new FormData()
      formData.append('file', file)
      if (defaultTeamDeptId) {
        formData.append('default_team_dept_id', defaultTeamDeptId)
      }
      const created = await uploadQcEquipmentImportAction(formData)
      setBatchId(created.id)
      setStartedAt(Date.now())
      setRowPage(1)
    } catch (err) {
      setError(err)
    } finally {
      setUploading(false)
    }
    return false
  }

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true)
    try {
      const blob = await downloadQcTemplateBlobClient()
      saveBlob(blob, 'QC设备台账导入模板.xlsx')
    } catch (err) {
      showError(err)
    } finally {
      setDownloadingTemplate(false)
    }
  }

  const handleDownloadFailedRows = async (targetBatchId: string) => {
    setDownloadingFailed(true)
    try {
      const blob = await downloadQcImportFailedBlobClient(targetBatchId)
      saveBlob(blob, `QC设备导入失败行_${filenameDateStamp()}.xlsx`)
    } catch (err) {
      showError(err)
    } finally {
      setDownloadingFailed(false)
    }
  }

  const handleConfirmImport = async () => {
    if (!batchId) return
    setConfirming(true)
    setError(null)
    try {
      const confirmed = await confirmQcEquipmentImportAction(batchId, { include_warnings: true })
      queryClient.setQueryData(
        queryKeys.qcEquipmentImportBatch(batchId),
        mapBatchToPollingState(confirmed),
      )
      setRowStatusFilter('all')
      setRowPage(1)
      setStartedAt(Date.now())
      await queryClient.invalidateQueries({
        queryKey: queryKeys.qcEquipmentImportBatch(batchId),
      })
      message.info('已提交入库任务，正在写入台账...')
    } catch (err) {
      setError(err)
    } finally {
      setConfirming(false)
    }
  }

  const stepCurrent = !batchId
    ? 0
    : batch?.status === 'completed'
      ? 2
      : 1

  const eligibleCount = (batch?.valid_rows ?? 0) + (batch?.warning_rows ?? 0)

  return (
    <Modal
      open={open}
      title="批量导入 QC 设备（两阶段校验）"
      width={isMobile ? 'calc(100vw - 32px)' : 980}
      onCancel={handleClose}
      footer={null}
      destroyOnHidden
    >
      <Steps
        size="small"
        current={stepCurrent}
        className="mb-4"
        items={[
          { title: '1. 上传 Excel 文件' },
          { title: '2. 查看校验结果与二次确认' },
          { title: '3. 导入完成' },
        ]}
      />

      {error ? <ErrorAlert error={error} className="mb-3" /> : null}

      {!batchId ? (
        <Space orientation="vertical" size="middle" className="w-full">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-[var(--ant-color-text-secondary)]">
              支持下载标准模板填写，也兼容直接上传现行 15 列《化测仪器校准清单》Excel。
            </span>
            <Button
              icon={<DownloadOutlined />}
              loading={downloadingTemplate}
              onClick={() => void handleDownloadTemplate()}
            >
              下载标准导入模板
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">默认归属班组（选填）：</span>
            <div className="w-full md:w-64">
              <DepartmentTreeSelect
                allowClear
                value={defaultTeamDeptId}
                placeholder="Excel 无班组列时自动套用"
                onChange={(val) => setDefaultTeamDeptId(val || undefined)}
              />
            </div>
            <span className="text-xs text-[var(--ant-color-text-tertiary)]">
              留空时若 Excel 无「归属班组」列，系统将自动尝试按工作表名匹配部门树
            </span>
          </div>
          <Upload.Dragger
            accept=".xlsx,.xlsm"
            multiple={false}
            showUploadList={false}
            disabled={uploading}
            beforeUpload={(file) => {
              void handleUploadFile(file)
              return false
            }}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">点击或拖拽 .xlsx 文件至此区域上传</p>
            <p className="ant-upload-hint">
              后台将异步校验必填项、日期格式、1900 异常公式日期、编号重复与本班组权限
            </p>
          </Upload.Dragger>
        </Space>
      ) : polling.phase === 'running' ? (
        <div className="flex flex-col items-center justify-center gap-3 py-12">
          <Spin size="large" />
          <span>{batch?.status === 'importing' ? '正在分批写入台账与永久审计日志...' : '正在后台解析并校验 Excel 数据...'}</span>
        </div>
      ) : polling.phase === 'failed' || batch?.status === 'failed' ? (
        <Space orientation="vertical" size="middle" className="w-full">
          <Alert
            type="error"
            showIcon
            title="导入任务执行失败"
            description={batch?.error_message || polling.errorMessage || '请检查 Excel 文件格式后重试'}
          />
          <Button onClick={handleReset}>重新上传</Button>
        </Space>
      ) : batch ? (
        <Space orientation="vertical" size="middle" className="w-full">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Statistic title="总行数" value={batch.total_rows} />
            <Statistic title="完全通过" value={batch.valid_rows} />
            <Statistic title="通过（带提示）" value={batch.warning_rows} />
            <Statistic title="失败拦截" value={batch.error_rows} />
            <Statistic title="已入库" value={batch.imported_rows} />
          </div>

          {batch.status === 'completed' ? (
            <Alert
              type="success"
              showIcon
              title={`批量导入已完成：成功入库 ${batch.imported_rows} 条，跳过失败 ${batch.error_rows} 条`}
              action={
                <Space orientation={isMobile ? 'vertical' : 'horizontal'}>
                  {batch.error_rows > 0 ? (
                    <Button
                      size="small"
                      icon={<DownloadOutlined />}
                      loading={downloadingFailed}
                      onClick={() => void handleDownloadFailedRows(batch.id)}
                    >
                      导出失败行补导
                    </Button>
                  ) : null}
                  <Button type="primary" size="small" onClick={handleClose}>
                    完成并刷新台账
                  </Button>
                </Space>
              }
            />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="max-w-full overflow-x-auto md:overflow-visible">
                <Segmented
                  value={rowStatusFilter}
                  onChange={(v) => {
                    setRowStatusFilter(String(v))
                    setRowPage(1)
                  }}
                  options={[
                    { label: `全部 (${batch.total_rows})`, value: 'all' },
                    { label: `通过 (${batch.valid_rows})`, value: 'valid' },
                    { label: `带提示 (${batch.warning_rows})`, value: 'warning' },
                    { label: `失败 (${batch.error_rows})`, value: 'error' },
                  ]}
                />
              </div>
              <Space wrap>
                {batch.error_rows > 0 ? (
                  <Button
                    icon={<DownloadOutlined />}
                    loading={downloadingFailed}
                    onClick={() => void handleDownloadFailedRows(batch.id)}
                  >
                    导出失败行
                  </Button>
                ) : null}
                <Button onClick={handleReset}>重新上传</Button>
                <Popconfirm
                  title={
                    batch.error_rows > 0
                      ? `确认跳过 ${batch.error_rows} 条失败行，仅导入 ${eligibleCount} 条通过行？`
                      : `确认导入全部 ${eligibleCount} 条通过行？`
                  }
                  okText="确认入库"
                  cancelText="取消"
                  onConfirm={handleConfirmImport}
                  disabled={eligibleCount <= 0}
                >
                  <Button type="primary" loading={confirming} disabled={eligibleCount <= 0}>
                    二次确认：仅导入通过行（{eligibleCount}）
                  </Button>
                </Popconfirm>
              </Space>
            </div>
          )}

          <Table<QcImportRowItem>
            rowKey="id"
            size="small"
            loading={rowsQuery.isLoading}
            dataSource={rowsQuery.data?.data ?? []}
            scroll={isMobile ? { x: 'max-content' } : undefined}
            pagination={{
              current: rowPage,
              pageSize: 10,
              total: rowsQuery.data?.meta?.total ?? 0,
              simple: isMobile,
              onChange: (p) => setRowPage(p),
            }}
            columns={[
              { title: '行号', dataIndex: 'row_no', width: 70 },
              {
                title: '校验状态',
                dataIndex: 'status',
                width: 95,
                render: (s: string) => {
                  const map: Record<string, { label: string; color: string }> = {
                    valid: { label: '通过', color: 'success' },
                    warning: { label: '带提示', color: 'warning' },
                    error: { label: '失败', color: 'error' },
                    imported: { label: '已入库', color: 'processing' },
                  }
                  const m = map[s] ?? { label: s, color: 'default' }
                  return <Tag color={m.color}>{m.label}</Tag>
                },
              },
              { title: '设备编号', dataIndex: 'equipment_code', width: 140 },
              { title: '设备名称', dataIndex: 'equipment_name', width: 160 },
              {
                title: '错误原因 / 清洗提示',
                key: 'messages',
                render: (_, r) => (
                  <div className="space-y-1 text-xs">
                    {(r.errors ?? []).map((e, i) => (
                      <div key={`e-${i}`}>
                        <Tag color="error">错误</Tag>
                        {e}
                      </div>
                    ))}
                    {(r.warnings ?? []).map((w, i) => (
                      <div key={`w-${i}`}>
                        <Tag color="warning">提示</Tag>
                        {w}
                      </div>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        </Space>
      ) : null}
    </Modal>
  )
}
