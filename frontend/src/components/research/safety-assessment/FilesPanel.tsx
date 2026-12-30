'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Empty, Row, Select, Space, Tag, Tooltip, Upload } from 'antd'
import { DownloadOutlined, ReloadOutlined, UploadOutlined } from '@ant-design/icons'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  parseSdsAction,
  reparseEquationAction,
  uploadSaFileAction,
} from '@/actions/research/safety-assessment'
import { fetchSaBackgroundJob, fetchSdsList } from '@/lib/api/client/research/safety-assessment'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePollingJob } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
import {
  SA_FILE_KIND_LABELS,
  SA_SDS_STATUS_LABELS,
  SA_SDS_STATUS_TAG_COLORS,
  normalizeSdsStatus,
  type SaFileKind,
  type SaReactionDetail,
  type SaSdsFile,
} from '@/types/research/safety-assessment'

interface FilesPanelProps {
  reaction: SaReactionDetail
  /** 首屏 SDS 列表（服务端已取好），避免打开页签时先闪空态 */
  initialSds: SaSdsFile[]
  canUpdate: boolean
}

/** 同源下载地址：走 `/files` 前缀（`/api` 会被 proxy.ts 整体转给后端），后端会给 Content-Disposition */
function downloadUrl(objectKey: string, fileName?: string | null): string {
  const params = new URLSearchParams({ object_key: objectKey })
  if (fileName) params.set('file_name', fileName)
  return `/files/safety-assessment?${params.toString()}`
}

function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface UploadRowProps {
  kind: SaFileKind
  accept: string
  hint: string
  disabled: boolean
  onPick: (kind: SaFileKind, file: File, casNumber?: string | null) => void
  extra?: React.ReactNode
}

function UploadRow({ kind, accept, hint, disabled, onPick, extra }: UploadRowProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      {extra}
      <Upload
        accept={accept}
        maxCount={1}
        showUploadList={false}
        disabled={disabled}
        beforeUpload={(file) => {
          onPick(kind, file as unknown as File)
          return false
        }}
      >
        <Button icon={<UploadOutlined />} disabled={disabled}>
          选择文件并上传
        </Button>
      </Upload>
      <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{hint}</span>
    </div>
  )
}

/**
 * 附件页签：方程式 / 放热报告 / 工艺描述 / SDS 四类文件。
 *
 * 后端接口全部就绪，本页只做交互。结构文件上传后由服务端解析并写回配平结论，
 * 因此上传完刷新页面即可在「概览」看到方程式与校验结果。
 */
export function FilesPanel({ reaction, initialSds, canUpdate }: FilesPanelProps) {
  const { message } = useAppError()
  const router = useRouter()
  const refreshList = useListRefresh()
  const [pending, startTransition] = useTransition()
  const [sdsCas, setSdsCas] = useState<string | null>(null)
  const [parsingId, setParsingId] = useState<string | null>(null)
  const [reparsingSubmitting, setReparsingSubmitting] = useState(false)
  const [activeJob, setActiveJob] = useState<{
    jobId: string
    kind: 'equation-reparse' | 'equation-upload' | 'sds'
    startedAt: number
  } | null>(null)
  const handledJobRef = useRef<string | null>(null)

  const sdsKey = queryKeys.researchSafetySdsList(reaction.id)
  const materialsKey = queryKeys.researchSafetyMaterials(reaction.id)

  // SDS 列表走客户端查询：解析是异步的，手动刷新或任务完成后失效重取
  const sdsQuery = useQuery({
    queryKey: sdsKey,
    queryFn: () => fetchSdsList(reaction.id),
    initialData: initialSds,
    staleTime: 10_000,
  })
  const sdsList = sdsQuery.data ?? []

  const job = usePollingJob<Record<string, unknown>>({
    jobId: activeJob?.jobId ?? null,
    startedAt: activeJob?.startedAt ?? null,
    queryKey: queryKeys.researchSafetyBackgroundJob(activeJob?.kind ?? 'equation', activeJob?.jobId ?? null),
    fetchJob: (id) => fetchSaBackgroundJob<Record<string, unknown>>(id),
    pollIntervalMs: 3000,
    timeoutMs: 120_000,
  })

  useEffect(() => {
    if (!activeJob || handledJobRef.current === activeJob.jobId) return
    if (job.phase === 'done') {
      handledJobRef.current = activeJob.jobId
      if (activeJob.kind === 'sds') {
        message.success('SDS 解析完成，列表已刷新')
        void refreshList([sdsKey])
      } else {
        const substances = job.result?.substances
        const backfilled = job.result?.materials_backfilled
        if (activeJob.kind === 'equation-upload') {
          message.success(
            typeof substances === 'number'
              ? `结构文件解析完成：识别 ${substances} 个物质，补齐 ${typeof backfilled === 'number' ? backfilled : 0} 条结构式`
              : '结构文件解析完成',
          )
        } else {
          message.success(
            typeof substances === 'number'
              ? `已重新解析：识别 ${substances} 个物质，补齐 ${typeof backfilled === 'number' ? backfilled : 0} 条物料结构式`
              : '已重新解析',
          )
        }
        void refreshList([materialsKey])
      }
      router.refresh()
    } else if (job.phase === 'failed') {
      handledJobRef.current = activeJob.jobId
      message.error(`解析失败：${job.errorMessage ?? '请稍后重试'}`)
      router.refresh()
    } else if (job.phase === 'unavailable') {
      handledJobRef.current = activeJob.jobId
      message.error('解析任务状态已丢失，请重新提交')
    } else if (job.phase === 'timeout') {
      handledJobRef.current = activeJob.jobId
      message.warning('解析仍在后台进行，请稍后刷新页面查看结果')
    }
  }, [activeJob, job.phase, job.result, job.errorMessage, materialsKey, message, refreshList, router, sdsKey])

  const reparsing = reparsingSubmitting || (job.phase === 'running' && activeJob?.kind === 'equation-reparse')

  async function handleReparse() {
    setReparsingSubmitting(true)
    try {
      const result = await reparseEquationAction(reaction.id)
      if (!result.ok || !result.jobId) {
        message.error(result.ok ? '未返回任务编号' : result.message ?? '重新解析失败')
        return
      }
      handledJobRef.current = null
      setActiveJob({ jobId: result.jobId, kind: 'equation-reparse', startedAt: Date.now() })
    } finally {
      setReparsingSubmitting(false)
    }
  }

  async function handleParseSds(fileId: string) {
    setParsingId(fileId)
    try {
      const result = await parseSdsAction(reaction.id, fileId)
      if (!result.ok || !result.jobId) {
        message.error(result.ok ? '未返回任务编号' : result.message ?? 'SDS 解析失败')
        return
      }
      message.info(result.message ?? '已提交解析')
      handledJobRef.current = null
      setActiveJob({ jobId: result.jobId, kind: 'sds', startedAt: Date.now() })
    } finally {
      setParsingId(null)
    }
  }

  const casOptions = Array.from(
    new Set((reaction.materials ?? []).map((item) => item.cas_number).filter((value): value is string => Boolean(value))),
  ).map((value) => ({ value, label: value }))

  function handlePick(kind: SaFileKind, file: File, casNumber?: string | null) {
    if (kind === 'sds' && !casNumber) {
      message.warning('请先选择该 SDS 对应的 CAS 号')
      return
    }
    const formData = new FormData()
    formData.append('file', file)
    formData.append('file_name', file.name)
    if (casNumber) formData.append('cas_number', casNumber)

    startTransition(async () => {
      const result = await uploadSaFileAction(reaction.id, kind, formData)
      if (!result.ok) {
        message.error(result.message ?? '上传失败')
        return
      }
      message.success(`${SA_FILE_KIND_LABELS[kind]}已上传`)
      if (result.data.job_id) {
        handledJobRef.current = null
        setActiveJob({
          jobId: result.data.job_id,
          kind: kind === 'sds' ? 'sds' : kind === 'equation' ? 'equation-upload' : 'sds',
          startedAt: Date.now(),
        })
      } else {
        void refreshList([sdsKey, materialsKey])
        router.refresh()
      }
    })
  }

  const equationObjectKey = reaction.equation_object_key
  const thermalObjectKey = reaction.thermal?.object_key ?? null

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="上传后服务端会自动解析结构文件并校验元素守恒"
        description="支持 ChemDraw 的 .cdx / .cdxml、InDraw 导出的 .int，自动识别反应物与产物并追加到物料清单。文件损坏或不是结构文件时会给出提示，不影响上传。"
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="化学方程式文件" styles={{ body: { padding: 16 } }}>
            <Space orientation="vertical" size={10} style={{ width: '100%' }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                当前格式：<Tag>{reaction.equation_format || '未上传'}</Tag>
                配平校验：
                {reaction.is_balanced == null ? (
                  <Tag>未校验</Tag>
                ) : reaction.is_balanced ? (
                  <Tag color="green">已配平</Tag>
                ) : (
                  <Tag color="red">未配平</Tag>
                )}
              </div>
              {reaction.balance_message && (
                <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{reaction.balance_message}</div>
              )}
              <UploadRow
                kind="equation"
                accept=".cdx,.cdxml,.int"
                hint="支持 .cdx / .cdxml / InDraw .int，最大 50MB"
                disabled={!canUpdate || pending}
                onPick={handlePick}
              />
              {equationObjectKey && (
                <a href={downloadUrl(equationObjectKey, '结构文件')} target="_blank" rel="noreferrer">
                  <Button size="small" icon={<DownloadOutlined />}>
                    下载原文件
                  </Button>
                </a>
              )}
              {canUpdate && (
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={reparsing}
                  onClick={handleReparse}
                  title="重新解析已上传的结构文件，补齐方程式与物料结构式"
                >
                  重新解析
                </Button>
              )}
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="放热研究报告" styles={{ body: { padding: 16 } }}>
            <Space orientation="vertical" size={10} style={{ width: '100%' }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                当前报告：
                {reaction.thermal?.file_name ? (
                  <span>
                    {reaction.thermal.file_name}（{formatSize(reaction.thermal.file_size)}）
                  </span>
                ) : (
                  <Tag>未上传</Tag>
                )}
              </div>
              <UploadRow
                kind="thermal-report"
                accept=".pdf"
                hint="支持 .pdf；上传后自动识别放热参数（约 1 分钟），结果在「热释放」页签查看"
                disabled={!canUpdate || pending}
                onPick={handlePick}
              />
              {thermalObjectKey && (
                <a href={downloadUrl(thermalObjectKey, reaction.thermal?.file_name)} target="_blank" rel="noreferrer">
                  <Button size="small" icon={<DownloadOutlined />}>
                    下载报告
                  </Button>
                </a>
              )}
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="工艺描述" styles={{ body: { padding: 16 } }}>
            <Space orientation="vertical" size={10} style={{ width: '100%' }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {reaction.process_description ? '已录入工艺描述' : '尚未录入工艺描述'}
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: reaction.process_description ? 'var(--text-primary)' : 'var(--text-tertiary)',
                  background: 'var(--bg-subtle)',
                  borderRadius: 6,
                  padding: 8,
                  maxHeight: 120,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {reaction.process_description || '上传 .docx 后自动抽取正文，也可在「概览」里直接编辑'}
              </div>
              <Space size={8} wrap>
                <UploadRow
                  kind="process-description"
                  accept=".docx"
                  hint="支持 .docx（.doc 请先另存为 .docx）"
                  disabled={!canUpdate || pending}
                  onPick={handlePick}
                />
                {reaction.process_object_key && (
                  <a
                    href={downloadUrl(
                      reaction.process_object_key,
                      reaction.process_file_name ?? '工艺描述.docx',
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button size="small" icon={<DownloadOutlined />}>
                      下载原文件
                    </Button>
                  </a>
                )}
              </Space>
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
          size="small"
          title="物质 SDS"
          extra={
            <Button size="small" icon={<ReloadOutlined />} onClick={() => void sdsQuery.refetch()} loading={sdsQuery.isFetching}>
              刷新
            </Button>
          }
          styles={{ body: { padding: 16 } }}
        >
          <Space orientation="vertical" size={10} style={{ width: '100%' }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              上传后点「解析」，由 AI 提取 GHS 分类、H 码与沸点闪点等，并写入该物质的危害档案
            </div>
            <Select
              showSearch
              allowClear
              placeholder="选择物料 CAS 号"
              style={{ width: '100%' }}
              value={sdsCas}
              onChange={(value) => setSdsCas(value ?? null)}
              options={casOptions}
              notFoundContent="当前反应的物料还没有登记 CAS 号"
            />
            <UploadRow
              kind="sds"
              accept=".pdf,.docx"
              hint="支持 .pdf / .docx，需先选择 CAS 号"
              disabled={!canUpdate || pending || !sdsCas}
              onPick={(kind, file) => handlePick(kind, file, sdsCas)}
            />

            {sdsList.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有 SDS 文件" />
            ) : (
              sdsList.map((item) => {
                const status = normalizeSdsStatus(item.status)
                const ghsCodes = item.ghs_codes ?? []
                const hazardStatements = item.hazard_statements ?? []
                return (
                  <Card key={item.id} size="small" styles={{ body: { padding: 10 } }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.product_name || item.file_name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2 }}>
                          CAS {item.cas_number || '未填'} · {formatSize(item.file_size)}
                        </div>
                      </div>
                      <Space size={4}>
                        <Tag color={SA_SDS_STATUS_TAG_COLORS[status]}>{SA_SDS_STATUS_LABELS[status]}</Tag>
                        {canUpdate && status !== 'parsing' && (
                          <Button
                            size="small"
                            type="primary"
                            onClick={() => handleParseSds(item.id)}
                            loading={parsingId === item.id}
                          >
                            解析
                          </Button>
                        )}
                        <a href={downloadUrl(item.object_key, item.file_name)} target="_blank" rel="noreferrer">
                          <Button size="small" type="link" icon={<DownloadOutlined />} />
                        </a>
                      </Space>
                    </div>

                    {status === 'done' && (
                      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                        <Space size={4} wrap>
                          {item.signal_word && <Tag color="orange">{item.signal_word}</Tag>}
                          {item.is_flammable && <Tag color="red">易燃</Tag>}
                          {item.is_explosive && <Tag color="magenta">易爆</Tag>}
                          {item.is_toxic && <Tag color="volcano">有毒</Tag>}
                          {item.is_corrosive && <Tag color="gold">腐蚀</Tag>}
                          {item.physical_state && <Tag>{item.physical_state}</Tag>}
                        </Space>
                        {(item.flash_point || item.boiling_point) && (
                          <div style={{ marginTop: 4, color: 'var(--text-tertiary)' }}>
                            {item.flash_point && `闪点 ${item.flash_point}`}
                            {item.flash_point && item.boiling_point ? ' · ' : ''}
                            {item.boiling_point && `沸点 ${item.boiling_point}`}
                          </div>
                        )}
                        {hazardStatements.length > 0 && (
                          <Tooltip title={hazardStatements.join('；')}>
                            <div style={{ marginTop: 4, color: 'var(--text-tertiary)' }}>
                              {`${ghsCodes.length} 个 GHS 代码 · ${hazardStatements.length} 条危害说明`}
                            </div>
                          </Tooltip>
                        )}
                      </div>
                    )}

                    {status === 'failed' && item.error && (
                      <div style={{ marginTop: 6, fontSize: 12, color: 'var(--sem-error)' }}>{item.error}</div>
                    )}
                  </Card>
                )
              })
            )}
          </Space>
        </Card>
        </Col>
      </Row>
    </div>
  )
}