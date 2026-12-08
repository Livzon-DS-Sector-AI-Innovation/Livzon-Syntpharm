'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, App, Button, Card, Col, Row, Select, Space, Tag, Tooltip, Upload } from 'antd'
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons'

import { uploadSaFileAction } from '@/actions/research/safety-assessment'
import {
  SA_FILE_KIND_LABELS,
  type SaFileKind,
  type SaReactionDetail,
  type SaUploadResult,
} from '@/types/research/safety-assessment'

interface FilesPanelProps {
  reaction: SaReactionDetail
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
      <span style={{ fontSize: 12, color: '#86909C' }}>{hint}</span>
    </div>
  )
}

/**
 * 附件页签：方程式 / 放热报告 / 工艺描述 / SDS 四类文件。
 *
 * 后端接口全部就绪，本页只做交互。结构文件上传后由服务端解析并写回配平结论，
 * 因此上传完刷新页面即可在「概览」看到方程式与校验结果。
 */
export function FilesPanel({ reaction, canUpdate }: FilesPanelProps) {
  const { message } = App.useApp()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [sdsCas, setSdsCas] = useState<string | null>(null)
  const [lastUpload, setLastUpload] = useState<SaUploadResult | null>(null)

  const casOptions = Array.from(
    new Set(reaction.materials.map((item) => item.cas_number).filter((value): value is string => Boolean(value))),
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
        message.error(result.message)
        return
      }
      setLastUpload(result.data)
      message.success(`${SA_FILE_KIND_LABELS[kind]}已上传`)
      router.refresh()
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
        message="上传后服务端会自动解析结构文件并校验元素守恒"
        description="支持 ChemDraw 的 .cdx / .cdxml、InDraw 导出的 .int，自动识别反应物与产物并追加到物料清单。文件损坏或不是结构文件时会给出提示，不影响上传。"
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="化学方程式文件" styles={{ body: { padding: 16 } }}>
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
              <div style={{ fontSize: 12, color: '#4E5969' }}>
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
                <div style={{ fontSize: 12, color: '#86909C' }}>{reaction.balance_message}</div>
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
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="放热研究报告" styles={{ body: { padding: 16 } }}>
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
              <div style={{ fontSize: 12, color: '#4E5969' }}>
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
                hint="支持 .pdf；上传后可在「热释放」页签手工补录参数"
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
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
              <div style={{ fontSize: 12, color: '#4E5969' }}>
                {reaction.process_description ? '已录入工艺描述' : '尚未录入工艺描述'}
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: reaction.process_description ? '#1F2329' : '#86909C',
                  background: '#FAFAFA',
                  borderRadius: 6,
                  padding: 8,
                  maxHeight: 120,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {reaction.process_description || '上传 .docx 后自动抽取正文，也可在「概览」里直接编辑'}
              </div>
              <UploadRow
                kind="process-description"
                accept=".docx"
                hint="支持 .docx（.doc 请先另存为 .docx）"
                disabled={!canUpdate || pending}
                onPick={handlePick}
              />
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="物质 SDS" styles={{ body: { padding: 16 } }}>
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
              <div style={{ fontSize: 12, color: '#4E5969' }}>
                SDS 按物质（CAS 号）归档；文本解析在第 2C 期接入，本期先完成文件归档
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
                accept=".pdf"
                hint="支持 .pdf，需先选择 CAS 号"
                disabled={!canUpdate || pending || !sdsCas}
                onPick={(kind, file) => handlePick(kind, file, sdsCas)}
              />
              {lastUpload && lastUpload.object_key.startsWith('safety-assessment/') && (
                <div style={{ fontSize: 12, color: '#86909C' }}>
                  最近上传：{lastUpload.file_name}（{formatSize(lastUpload.file_size)}）
                  <Tooltip title="刚上传的文件可立即下载；物料的 SDS 清单查询在第 2C 期接入">
                    <a
                      href={downloadUrl(lastUpload.object_key, lastUpload.file_name)}
                      target="_blank"
                      rel="noreferrer"
                      style={{ marginLeft: 8 }}
                    >
                      <Button size="small" type="link" icon={<DownloadOutlined />}>
                        下载
                      </Button>
                    </a>
                  </Tooltip>
                </div>
              )}
            </Space>
          </Card>
        </Col>
      </Row>
    </div>
  )
}