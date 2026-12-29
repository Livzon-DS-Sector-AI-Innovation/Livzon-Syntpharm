'use client'

import { useMemo, useState } from 'react'
import { Alert, Button, Drawer, Form, Input, InputNumber, Select, Space, Table } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { DeleteOutlined, DownloadOutlined, ExportOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import type { EChartsOption } from 'echarts'
import { confirmLdarRecordAction, updateLdarRecordAction, voidLdarRecordAction } from '@/actions/environment'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { PageContainer, PageHeader, SectionCard, StatusBadge } from '@/components/ui'
import { EChart } from '@/components/ui/charts/EChart'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import { fetchLdarRecords, getLdarExportUrl, getReportDocumentFileUrl } from '@/lib/api/client/environment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { EnvLdarRecordItem } from '@/types/environment'
import BatchPdfUploadModal from './BatchPdfUploadModal'
import { RECORD_STATUS_META } from './constants'
import VoidRecordModal from './VoidRecordModal'

interface ComponentEntry {
  name: string
  count: number
}

interface LdarFormValues {
  year: number
  quarter: number
  report_no?: string
  leak_rate?: number | null
  pre_repair_emission_kg?: number | null
  post_repair_emission_kg?: number | null
  remark?: string
  components: ComponentEntry[]
}

export default function LdarLedgerClient() {
  const { message } = useAppError()
  const { can } = usePermission()
  const refresh = useListRefresh()
  const [form] = Form.useForm<LdarFormValues>()

  const canUpload = can(PERM.envLdarUpload)
  const canReview = can(PERM.envLdarReview)
  const canVoid = can(PERM.envLdarVoid)
  const canExport = can(PERM.envLdarExport)

  const [year, setYear] = useState<number | undefined>()
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [uploadOpen, setUploadOpen] = useState(false)
  const [editing, setEditing] = useState<EnvLdarRecordItem | null>(null)
  const [voidTarget, setVoidTarget] = useState<EnvLdarRecordItem | null>(null)
  const [saving, setSaving] = useState(false)

  const listQuery = useQuery({
    queryKey: queryKeys.envLdarRecords({ year, status: statusFilter, page, pageSize }),
    queryFn: () => fetchLdarRecords({ year, status: statusFilter, page, page_size: pageSize }),
  })

  const invalidate = async () => {
    await refresh([queryKeys.envLdarRecords(), queryKeys.envOverview])
  }

  const openEditor = (row: EnvLdarRecordItem) => {
    setEditing(row)
    const entries = Object.entries(row.component_counts ?? {}).map(([name, count]) => ({
      name,
      count: Number(count ?? 0),
    }))
    form.setFieldsValue({
      year: row.year,
      quarter: row.quarter,
      report_no: row.report_no ?? '',
      leak_rate: row.leak_rate !== null && row.leak_rate !== undefined ? Number(row.leak_rate) : null,
      pre_repair_emission_kg:
        row.pre_repair_emission_kg !== null && row.pre_repair_emission_kg !== undefined
          ? Number(row.pre_repair_emission_kg)
          : null,
      post_repair_emission_kg:
        row.post_repair_emission_kg !== null && row.post_repair_emission_kg !== undefined
          ? Number(row.post_repair_emission_kg)
          : null,
      remark: row.remark ?? '',
      components: entries.length > 0 ? entries : [{ name: '法兰', count: 0 }],
    })
  }

  const toUpdatePayload = (values: LdarFormValues) => {
    const compMap: Record<string, number> = {}
    for (const entry of values.components ?? []) {
      const k = entry?.name?.trim()
      if (!k) continue
      compMap[k] = Math.max(0, Math.round(Number(entry.count ?? 0)))
    }
    return {
      year: values.year,
      quarter: values.quarter,
      report_no: values.report_no?.trim() || null,
      component_counts: compMap,
      leak_rate: values.leak_rate ?? null,
      pre_repair_emission_kg: values.pre_repair_emission_kg ?? null,
      post_repair_emission_kg: values.post_repair_emission_kg ?? null,
      remark: values.remark?.trim() || null,
    }
  }

  const handleSave = async (andConfirm: boolean) => {
    if (!editing) return
    const values = await form.validateFields()
    setSaving(true)
    try {
      await updateLdarRecordAction(editing.id, toUpdatePayload(values))
      if (andConfirm) {
        await confirmLdarRecordAction(editing.id)
        message.success('已确认入台账')
        setEditing(null)
      } else {
        message.success('已保存修改')
      }
      await invalidate()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败')
    } finally {
      setSaving(false)
    }
  }

  const handleVoid = async (reason: string) => {
    if (!voidTarget) return
    await voidLdarRecordAction(voidTarget.id, reason)
    message.success('记录已作废')
    setVoidTarget(null)
    await invalidate()
  }

  const trendOption = useMemo<EChartsOption>(() => {
    const confirmed = [...(listQuery.data?.items ?? [])]
      .filter((r) => r.status === 'confirmed')
      .sort((a, b) => a.year * 10 + a.quarter - (b.year * 10 + b.quarter))
    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['全厂泄漏率(%)', 'VOCs产生量(kg)'] },
      xAxis: { type: 'category', data: confirmed.map((r) => `${r.year} Q${r.quarter}`) },
      yAxis: [
        { type: 'value', name: '泄漏率(%)' },
        { type: 'value', name: 'VOCs(kg)' },
      ],
      series: [
        {
          name: '全厂泄漏率(%)',
          type: 'line',
          connectNulls: false,
          data: confirmed.map((r) => (r.leak_rate !== null && r.leak_rate !== undefined ? Number(r.leak_rate) : null)),
        },
        {
          name: 'VOCs产生量(kg)',
          type: 'bar',
          yAxisIndex: 1,
          data: confirmed.map((r) =>
            r.voc_generation_kg !== null && r.voc_generation_kg !== undefined ? Number(r.voc_generation_kg) : null,
          ),
        },
      ],
    }
  }, [listQuery.data?.items])

  const watchedPre = Form.useWatch('pre_repair_emission_kg', form)
  const watchedPost = Form.useWatch('post_repair_emission_kg', form)
  const watchedComponents = Form.useWatch('components', form)
  const previewTotal = (watchedComponents ?? []).reduce((acc, c) => acc + Number(c?.count ?? 0), 0)
  const previewVoc =
    watchedPre !== null && watchedPre !== undefined && watchedPost !== null && watchedPost !== undefined
      ? (Number(watchedPre) + Number(watchedPost)).toFixed(4)
      : null

  const confirmedCount = (listQuery.data?.items ?? []).filter((r) => r.status === 'confirmed').length
  const currentYear = new Date().getFullYear()
  const pdfUrl = editing?.document_id ? getReportDocumentFileUrl(editing.document_id) : null

  return (
    <PageContainer variant="list">
      <PageHeader
        title="LDAR 检测台账"
        subtitle="按季度上传 LDAR 检测报告 PDF，自动汇总组件数量、全厂泄漏率与挥发性有机物产生量（维修前 + 维修后）。"
        actions={
          <Space>
            {canExport && (
              <Button icon={<DownloadOutlined />} href={getLdarExportUrl({ year, status: statusFilter })}>
                导出 Excel
              </Button>
            )}
            {canUpload && (
              <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>
                上传季度报告
              </Button>
            )}
          </Space>
        }
      />

      <div className="space-y-4">
        <SectionCard title="季度泄漏率与 VOCs 产生量对比">
          <EChart
            ariaLabel="LDAR 季度泄漏率与 VOCs 产生量对比"
            option={trendOption}
            height={260}
            loading={listQuery.isLoading}
            empty={confirmedCount === 0}
            emptyText="暂无已入账的季度 LDAR 数据"
          />
        </SectionCard>

        <SectionCard
          title="季度汇总台账"
          extra={
            <Space wrap>
              <Select
                allowClear
                className="w-28"
                placeholder="年度"
                value={year}
                onChange={(v) => {
                  setYear(v)
                  setPage(1)
                }}
                options={[currentYear + 1, currentYear, currentYear - 1, currentYear - 2].map((y) => ({
                  label: `${y}年`,
                  value: y,
                }))}
              />
              <Select
                allowClear
                className="w-28"
                placeholder="状态"
                value={statusFilter}
                onChange={(v) => {
                  setStatusFilter(v)
                  setPage(1)
                }}
                options={[
                  { label: '已入账', value: 'confirmed' },
                  { label: '待核对', value: 'pending_review' },
                  { label: '已作废', value: 'voided' },
                ]}
              />
            </Space>
          }
        >
          {listQuery.isError ? (
            <DataUnavailable error={listQuery.error} onRetry={() => listQuery.refetch()} />
          ) : (
            <Table<EnvLdarRecordItem>
              rowKey="id"
              loading={listQuery.isLoading}
              dataSource={listQuery.data?.items ?? []}
              scroll={{ x: 1120 }}
              pagination={{
                current: page,
                pageSize,
                total: listQuery.data?.total ?? 0,
                onChange: (p, ps) => {
                  setPage(p)
                  setPageSize(ps)
                },
              }}
              columns={[
                { title: '年度/季度', width: 110, render: (_v, r) => `${r.year} Q${r.quarter}` },
                { title: '报告编号', dataIndex: 'report_no', width: 140, render: (v) => v || '-' },
                {
                  title: '组件分类',
                  dataIndex: 'component_counts',
                  width: 220,
                  render: (counts: Record<string, number>) => {
                    const text = Object.entries(counts ?? {})
                      .map(([k, v]) => `${k}:${v}`)
                      .join('、')
                    return text || '-'
                  },
                },
                { title: '组件合计', dataIndex: 'total_components', width: 95 },
                {
                  title: '泄漏率(%)',
                  dataIndex: 'leak_rate',
                  width: 100,
                  render: (v) => (v !== null && v !== undefined ? `${Number(v)}%` : '-'),
                },
                {
                  title: '维修前(kg)',
                  dataIndex: 'pre_repair_emission_kg',
                  width: 105,
                  render: (v) => (v !== null && v !== undefined ? Number(v) : '缺失'),
                },
                {
                  title: '维修后(kg)',
                  dataIndex: 'post_repair_emission_kg',
                  width: 105,
                  render: (v) => (v !== null && v !== undefined ? Number(v) : '缺失'),
                },
                {
                  title: 'VOCs产生量(kg)',
                  dataIndex: 'voc_generation_kg',
                  width: 140,
                  render: (_v, r) =>
                    r.calculation_status === 'calculated' && r.voc_generation_kg !== null ? (
                      <span>{Number(r.voc_generation_kg)}</span>
                    ) : (
                      <StatusBadge tone="error">无法计算</StatusBadge>
                    ),
                },
                {
                  title: '状态',
                  dataIndex: 'status',
                  width: 100,
                  render: (v) => {
                    const m = RECORD_STATUS_META[String(v)] ?? { label: String(v), tone: 'neutral' as const }
                    return <StatusBadge tone={m.tone}>{m.label}</StatusBadge>
                  },
                },
                {
                  title: '操作',
                  fixed: 'right',
                  width: 130,
                  render: (_v, r) => (
                    <Space size={4}>
                      <Button type="link" size="small" onClick={() => openEditor(r)}>
                        {canReview && r.status !== 'voided' ? '核对' : '查看'}
                      </Button>
                      {canVoid && r.status !== 'voided' && (
                        <Button type="link" size="small" danger onClick={() => setVoidTarget(r)}>
                          作废
                        </Button>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          )}
        </SectionCard>
      </div>

      <BatchPdfUploadModal
        open={uploadOpen}
        reportType="ldar"
        title="上传 LDAR 季度检测报告（PDF）"
        onClose={() => setUploadOpen(false)}
        onCompleted={invalidate}
      />

      <Drawer
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `核对 LDAR 记录 · ${editing.year} Q${editing.quarter}` : 'LDAR 核对'}
        styles={{ wrapper: { width: 'min(1100px, 96vw)' } }}
        extra={
          canReview &&
          editing?.status !== 'voided' && (
            <Space>
              <Button loading={saving} onClick={() => handleSave(false)}>
                保存
              </Button>
              {editing?.status === 'pending_review' && (
                <Button type="primary" loading={saving} onClick={() => handleSave(true)}>
                  保存并确认入账
                </Button>
              )}
            </Space>
          )
        }
        destroyOnHidden
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">{editing?.document_file_name ?? '无关联原件'}</span>
              {pdfUrl && (
                <a href={pdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs">
                  新窗口打开 <ExportOutlined />
                </a>
              )}
            </div>
            {pdfUrl ? (
              <iframe
                title="LDAR 报告原件"
                src={pdfUrl}
                className="h-[600px] w-full rounded-[var(--radius-panel)] border border-[var(--border-default)]"
              />
            ) : (
              <div className="flex h-[280px] items-center justify-center rounded-[var(--radius-panel)] border border-[var(--border-default)] text-sm text-[var(--text-secondary)]">
                暂无关联 PDF 原件
              </div>
            )}
          </div>
          <div className="lg:col-span-6">
            {previewVoc === null && (
              <Alert
                type="warning"
                showIcon
                className="mb-3"
                message="缺少维修前或维修后排放量，VOCs 产生量将标记为「无法计算」。"
              />
            )}
            <Form form={form} layout="vertical" disabled={!canReview || editing?.status === 'voided'}>
              <div className="grid grid-cols-3 gap-3">
                <Form.Item name="year" label="年度" rules={[{ required: true }]}>
                  <InputNumber className="w-full" min={2000} max={2100} />
                </Form.Item>
                <Form.Item name="quarter" label="季度" rules={[{ required: true }]}>
                  <Select options={[1, 2, 3, 4].map((q) => ({ label: `Q${q}`, value: q }))} />
                </Form.Item>
                <Form.Item name="leak_rate" label="全厂泄漏率(%)">
                  <InputNumber className="w-full" min={0} step={0.01} />
                </Form.Item>
              </div>
              <Form.Item name="report_no" label="报告编号">
                <Input />
              </Form.Item>
              <div className="grid grid-cols-2 gap-3">
                <Form.Item name="pre_repair_emission_kg" label="维修前排放量(kg)">
                  <InputNumber className="w-full" min={0} step={0.01} />
                </Form.Item>
                <Form.Item name="post_repair_emission_kg" label="维修后排放量(kg)">
                  <InputNumber className="w-full" min={0} step={0.01} />
                </Form.Item>
              </div>
              <div className="mb-4 rounded-[var(--radius-panel)] border border-[var(--border-default)] bg-[var(--bg-muted)] p-3 text-sm">
                <span>自动计算 VOCs 产生量：</span>
                <strong>{previewVoc !== null ? `${previewVoc} kg` : '无法计算（请补录维修前/后数据）'}</strong>
                <span className="ml-4">组件合计：</span>
                <strong>{previewTotal}</strong>
              </div>
              <Form.List name="components">
                {(fields, { add, remove }) => (
                  <div className="mb-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">组件分类数量</span>
                      <Button size="small" icon={<PlusOutlined />} onClick={() => add({ name: '', count: 0 })}>
                        添加分类
                      </Button>
                    </div>
                    {fields.map(({ key, name }) => (
                      <Space key={key} align="baseline">
                        <Form.Item name={[name, 'name']} noStyle>
                          <Input placeholder="组件名（如 泵/法兰/阀门）" className="w-44" />
                        </Form.Item>
                        <Form.Item name={[name, 'count']} noStyle>
                          <InputNumber min={0} placeholder="数量" className="w-28" />
                        </Form.Item>
                        <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(name)} />
                      </Space>
                    ))}
                  </div>
                )}
              </Form.List>
              <Form.Item name="remark" label="备注">
                <Input.TextArea rows={2} />
              </Form.Item>
            </Form>
          </div>
        </div>
      </Drawer>

      <VoidRecordModal
        open={Boolean(voidTarget)}
        title="作废 LDAR 季度记录"
        onCancel={() => setVoidTarget(null)}
        onConfirm={handleVoid}
      />
    </PageContainer>
  )
}
