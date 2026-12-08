'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useState, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Button,
  DatePicker,
  Descriptions,
  Input,
  Modal,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd'
import {
  DeleteOutlined,
  DownloadOutlined,
  ExportOutlined,
  EyeOutlined,
} from '@ant-design/icons'
import {
  getHazardIdentifications,
  getHILedgerStats,
  exportHazardLedgerPdf,
  deleteHazardIdentification,
} from '@/actions/safety'
import type { HazardIdentification, HazardLedgerStats } from '@/types/safety'
import { RISK_LEVEL_OPTIONS } from '@/types/safety'
import { UserLabel } from '@/components/common/UserAvatar'
import dayjs from 'dayjs'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'

const { Text } = Typography
const { RangePicker } = DatePicker

const RISK_TONE: Record<string, StatusTone> = {
  level_1: 'error',
  level_2: 'warning',
  level_3: 'brand',
  level_4: 'success',
}

const RISK_LABEL_MAP: Record<string, string> = {
  level_1: '重大风险',
  level_2: '较大风险',
  level_3: '一般风险',
  level_4: '低风险',
}

const CONTROL_TONE: Record<string, StatusTone> = {
  公司级: 'error',
  部门级: 'warning',
  班组级: 'brand',
}

const RISK_TABS = [
  { key: '', label: '全部' },
  { key: 'level_1', label: '重大风险' },
  { key: 'level_2', label: '较大风险' },
  { key: 'level_3', label: '一般风险' },
  { key: 'level_4', label: '低风险' },
]

const EMPTY_LEDGER_STATS: HazardLedgerStats = {
  total: 0,
  level_1: 0,
  level_2: 0,
  level_3: 0,
  level_4: 0,
}

export default function HazardLedgerPanel() {
  const queryClient = useQueryClient()
  const router = useRouter()
  const { message: msgApi, modal } = useAppError()

  const [queryParams, setQueryParams] = useState({ page: 1, page_size: 20 })
  const [keyword, setKeyword] = useState('')
  const [searchKeyword, setSearchKeyword] = useState('')
  const [riskLevel, setRiskLevel] = useState<string | undefined>()
  const [department, setDepartment] = useState<string | undefined>()
  const [position, setPosition] = useState<string | undefined>()
  const [dateRange, setDateRange] = useState<[string, string] | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [naturalQuery, setNaturalQuery] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportStep, setExportStep] = useState('')

  const [expandedRowKeys, setExpandedRowKeys] = useState<string[]>([])

  const { data: stats = EMPTY_LEDGER_STATS } = useQuery({
    queryKey: ['hazard-identifications-ledger-stats', department, position, dateRange],
    queryFn: async () =>
      (await getHILedgerStats({
        department,
        position,
        date_from: dateRange?.[0],
        date_to: dateRange?.[1],
      })) ?? EMPTY_LEDGER_STATS,
  })

  const refreshStats = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['hazard-identifications-ledger-stats'] })
  }, [queryClient])

  const { data: queryData, isLoading: loading, refetch } = useQuery({
    queryKey: [
      'hazard-identifications-panel',
      queryParams,
      department,
      position,
      riskLevel,
      dateRange,
      searchKeyword,
    ],
    queryFn: async () => {
      const res = await getHazardIdentifications({
        ...queryParams,
        overall_status: 'completed',
        keyword: searchKeyword || undefined,
        department,
        position,
        risk_level: riskLevel,
        date_from: dateRange?.[0],
        date_to: dateRange?.[1],
      })
      if (res.code === 200) {
        return {
          data: (res.data as HazardIdentification[]) || [],
          total: res.meta?.total || 0,
        }
      }
      return { data: [], total: 0 }
    },
  })

  const data = queryData?.data ?? []
  const total = queryData?.total ?? 0

  const handleDeleteItems = (records: HazardIdentification[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: records.length === 1 ? '确认删除' : '确认批量删除',
      content:
        records.length === 1
          ? `确定要删除辨识记录「${records[0].hazard_id_no}」吗？此操作不可撤销。`
          : `确定要删除选中的 ${records.length} 条记录吗？此操作不可撤销。`,
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setDeleting(true)
        let succeeded = 0
        let failed = 0
        for (const item of records) {
          try {
            const res = await deleteHazardIdentification(item.id)
            if (res.code === 200) succeeded++
            else failed++
          } catch {
            failed++
          }
        }
        if (failed === 0) {
          msgApi.success(`成功删除 ${succeeded} 条记录`)
        } else {
          msgApi.warning(`删除完成：${succeeded} 条成功，${failed} 条失败`)
        }
        clearSelection()
        await queryClient.invalidateQueries({ queryKey: ['hazard-identifications-panel'] })
        refreshStats()
        setDeleting(false)
      },
    })
  }

  const downloadBase64 = (base64: string, filename: string, mimeType: string) => {
    const byteCharacters = atob(base64)
    const byteNumbers = new Array(byteCharacters.length)
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i)
    }
    const blob = new Blob([new Uint8Array(byteNumbers)], { type: mimeType })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.URL.revokeObjectURL(url)
  }

  const handleExportPdf = async () => {
    setExporting(true)
    setExportStep('AI 正在解析筛选条件…')
    try {
      const result = await exportHazardLedgerPdf({
        natural_query: naturalQuery.trim() || undefined,
      })
      setExportStep('下载中…')
      downloadBase64(
        result.data || '',
        `危险源辨识台账_${new Date().toISOString().slice(0, 10)}.pdf`,
        'application/pdf',
      )
      msgApi.success('PDF 导出成功')
      setExportModalOpen(false)
    } catch {
      msgApi.error('PDF 导出失败')
    } finally {
      setExporting(false)
      setExportStep('')
    }
  }

  const getTabCount = (key: string): number => {
    switch (key) {
      case '': return stats.total
      case 'level_1': return stats.level_1
      case 'level_2': return stats.level_2
      case 'level_3': return stats.level_3
      case 'level_4': return stats.level_4
      default: return 0
    }
  }

  const renderRiskBadge = (level?: string | null, label?: string | null) => {
    if (!level) return <span className="text-[var(--text-tertiary)]">—</span>
    return (
      <StatusBadge tone={RISK_TONE[level] ?? 'neutral'}>
        {label || RISK_LABEL_MAP[level] || level}
      </StatusBadge>
    )
  }

  const handleResetFilters = () => {
    setRiskLevel(undefined)
    setDepartment(undefined)
    setPosition(undefined)
    setKeyword('')
    setSearchKeyword('')
    setDateRange(null)
    setQueryParams({ page: 1, page_size: 20 })
  }

  const columns: DataTableColumn<HazardIdentification>[] = [
    {
      title: '编号',
      dataIndex: 'hazard_id_no',
      key: 'hazard_id_no',
      width: 128,
      fixed: 'left',
      mono: true,
      render: (text: string, record: HazardIdentification) => (
        <Link
          href={`/safety/hazard-identification/${record.id}`}
          className="font-semibold text-[var(--brand-primary)] hover:underline"
        >
          {text}
        </Link>
      ),
    },
    {
      title: '风险点',
      dataIndex: 'risk_point_name',
      key: 'risk_point_name',
      width: 152,
      ellipsis: true,
      render: (v: string | undefined, r: HazardIdentification) =>
        v ? <span title={r.risk_point_no || v}>{v}</span> : <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '部门',
      dataIndex: 'department',
      key: 'department',
      width: 112,
      ellipsis: true,
      columnFilter: {
        type: 'text',
        placeholder: '输入部门名称',
        value: department,
        onChange: (v) => {
          setQueryParams({ page: 1, page_size: queryParams.page_size })
          setDepartment(v !== undefined ? String(v) : undefined)
        },
      },
    },
    {
      title: '岗位',
      dataIndex: 'position',
      key: 'position',
      width: 100,
      ellipsis: true,
      columnFilter: {
        type: 'text',
        placeholder: '输入岗位名称',
        value: position,
        onChange: (v) => {
          setQueryParams({ page: 1, page_size: queryParams.page_size })
          setPosition(v !== undefined ? String(v) : undefined)
        },
      },
      render: (text: string) => text || <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '生产步骤',
      dataIndex: 'production_step',
      key: 'production_step',
      width: 148,
      ellipsis: true,
      render: (text: string, r: HazardIdentification) => {
        const step = text || r.work_step
        return step || <span className="text-[var(--text-tertiary)]">—</span>
      },
    },
    {
      title: '作业活动',
      dataIndex: 'specific_activity',
      key: 'specific_activity',
      width: 148,
      ellipsis: true,
      render: (v?: string) => v || <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '事故类型',
      dataIndex: 'possible_accident',
      key: 'possible_accident',
      width: 112,
      ellipsis: true,
      render: (v?: string) => v || <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '固有风险',
      dataIndex: 'inherent_risk_level',
      key: 'inherent_risk_level',
      width: 102,
      filterLabel: (v) => RISK_LABEL_MAP[v] ?? v,
      columnFilter: {
        type: 'select',
        options: RISK_LEVEL_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
        value: riskLevel,
        onChange: (v) => {
          setQueryParams({ page: 1, page_size: queryParams.page_size })
          setRiskLevel(v !== undefined ? String(v) : undefined)
        },
      },
      render: (_: unknown, r: HazardIdentification) =>
        renderRiskBadge(r.inherent_risk_level, r.inherent_risk_label),
    },
    {
      title: '残余风险',
      dataIndex: 'residual_risk_level',
      key: 'residual_risk_level',
      width: 102,
      filterLabel: (v) => RISK_LABEL_MAP[v] ?? v,
      render: (_: unknown, r: HazardIdentification) =>
        renderRiskBadge(r.residual_risk_level, r.residual_risk_label),
    },
    {
      title: '措施后风险',
      dataIndex: 'post_risk_level',
      key: 'post_risk_level',
      width: 108,
      filterLabel: (v) => RISK_LABEL_MAP[v] ?? v,
      render: (_: unknown, r: HazardIdentification) =>
        renderRiskBadge(r.post_risk_level, r.post_risk_label),
    },
    {
      title: '管控层级',
      dataIndex: 'control_level',
      key: 'control_level',
      width: 96,
      render: (v?: string) =>
        v ? (
          <StatusBadge tone={CONTROL_TONE[v] ?? 'neutral'} hideDot>
            {v}
          </StatusBadge>
        ) : (
          <span className="text-[var(--text-tertiary)]">—</span>
        ),
    },
    {
      title: '责任人',
      dataIndex: 'responsible_person',
      key: 'responsible_person',
      width: 124,
      ellipsis: true,
      render: (text: string, record: HazardIdentification) => {
        const persons = record.responsible_person_users ?? []
        const matched = persons.filter((person) => person.id || person.avatar_url)
        if (matched.length === 0) return text || <span className="text-[var(--text-tertiary)]">—</span>
        return (
          <Space size={4} wrap>
            {matched.map((person, index) => (
              <UserLabel
                key={`${person.id ?? person.name ?? 'person'}-${index}`}
                name={person.name}
                src={person.avatar_url}
                secondary={null}
                avatarSize={20}
              />
            ))}
          </Space>
        )
      },
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 112,
      mono: true,
      render: (v: string) =>
        v ? dayjs(v).format('YYYY-MM-DD') : <span className="text-[var(--text-tertiary)]">—</span>,
    },
  ]

  const expandedRowRender = (record: HazardIdentification) => {
    const lecRow = (
      label: string,
      l?: number | null,
      e?: number | null,
      c?: number | null,
      d?: number | null,
      level?: string | null,
      levelLabel?: string | null,
    ) => (
      <Descriptions
        size="small"
        column={6}
        colon={false}
        title={<Text strong className="text-[13px]">{label}</Text>}
      >
        <Descriptions.Item label="L">{l ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="E">{e ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="C">{c ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="D">{d ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="等级" span={2}>
          {renderRiskBadge(level, levelLabel)}
        </Descriptions.Item>
      </Descriptions>
    )

    return (
      <div className="rounded-[8px] bg-[var(--bg-subtle)] px-5 py-3.5">
        <Space orientation="vertical" size="middle" className="w-full">
          {(record.risk_point_no ||
            record.risk_point_name ||
            record.work_unit ||
            record.location_tag ||
            record.work_step ||
            record.check_standard ||
            record.control_unit ||
            record.training_measures) && (
            <Descriptions
              size="small"
              column={2}
              colon={false}
              title={<Text strong className="text-[13px]">辨识清单信息</Text>}
            >
              {record.checklist_no && <Descriptions.Item label="检查表编号">{record.checklist_no}</Descriptions.Item>}
              {record.risk_point_no && <Descriptions.Item label="风险点编号">{record.risk_point_no}</Descriptions.Item>}
              {record.risk_point_type && <Descriptions.Item label="风险点类型">{record.risk_point_type}</Descriptions.Item>}
              {record.risk_point_name && <Descriptions.Item label="风险点名称">{record.risk_point_name}</Descriptions.Item>}
              {record.work_unit && <Descriptions.Item label="作业单元/区域">{record.work_unit}</Descriptions.Item>}
              {record.location_tag && <Descriptions.Item label="位号/部位">{record.location_tag}</Descriptions.Item>}
              {record.work_step && <Descriptions.Item label="作业步骤/检查项目">{record.work_step}</Descriptions.Item>}
              {record.check_standard && <Descriptions.Item label="检查标准">{record.check_standard}</Descriptions.Item>}
              {record.risk_method && <Descriptions.Item label="风险评价方法">{record.risk_method}</Descriptions.Item>}
              {record.severity_s != null && <Descriptions.Item label="严重性S">{record.severity_s}</Descriptions.Item>}
              {record.control_unit && <Descriptions.Item label="管控单位">{record.control_unit}</Descriptions.Item>}
              {record.training_measures && (
                <Descriptions.Item label="培训教育措施" span={2}>
                  {record.training_measures}
                </Descriptions.Item>
              )}
            </Descriptions>
          )}

          {lecRow(
            '固有风险评价',
            record.l_inherent,
            record.e_inherent,
            record.c_inherent,
            record.d_inherent,
            record.inherent_risk_level,
            record.inherent_risk_label,
          )}

          {(record.existing_engineering_controls ||
            record.existing_management_controls ||
            record.existing_ppe ||
            record.existing_emergency_measures) && (
            <Descriptions
              size="small"
              column={2}
              colon={false}
              title={<Text strong className="text-[13px]">现有控制措施</Text>}
            >
              {record.existing_engineering_controls && (
                <Descriptions.Item label="工程控制">{record.existing_engineering_controls}</Descriptions.Item>
              )}
              {record.existing_management_controls && (
                <Descriptions.Item label="管理措施">{record.existing_management_controls}</Descriptions.Item>
              )}
              {record.existing_ppe && <Descriptions.Item label="PPE">{record.existing_ppe}</Descriptions.Item>}
              {record.existing_emergency_measures && (
                <Descriptions.Item label="应急措施">{record.existing_emergency_measures}</Descriptions.Item>
              )}
            </Descriptions>
          )}

          {lecRow(
            '残余风险评价',
            record.l_residual,
            record.e_residual,
            record.c_residual,
            record.d_residual,
            record.residual_risk_level,
            record.residual_risk_label,
          )}

          {record.recommendation_content && (
            <Descriptions
              size="small"
              column={2}
              colon={false}
              title={<Text strong className="text-[13px]">建议措施</Text>}
            >
              {record.recommendation_type && (
                <Descriptions.Item label="类型">{record.recommendation_type}</Descriptions.Item>
              )}
              {record.recommendation_priority && (
                <Descriptions.Item label="优先级">
                  <Tag>{record.recommendation_priority}</Tag>
                </Descriptions.Item>
              )}
              <Descriptions.Item label="内容" span={2}>
                {record.recommendation_content}
              </Descriptions.Item>
            </Descriptions>
          )}

          {lecRow(
            '措施后风险评价',
            record.l_post,
            record.e_post,
            record.c_post,
            record.d_post,
            record.post_risk_level,
            record.post_risk_label,
          )}
        </Space>
      </div>
    )
  }

  const riskTabsBar = (
    <div className="flex flex-wrap items-center gap-1.5">
      {RISK_TABS.map((tab) => {
        const isActive = tab.key === '' ? riskLevel === undefined : riskLevel === tab.key
        return (
          <button
            key={tab.key || 'all'}
            type="button"
            onClick={() => {
              setQueryParams({ page: 1, page_size: queryParams.page_size })
              setRiskLevel(tab.key === '' || riskLevel === tab.key ? undefined : tab.key)
            }}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] transition-colors ${
              isActive
                ? 'bg-[var(--brand-tint)] font-semibold text-[var(--brand-primary)] ring-1 ring-inset ring-[var(--brand-border)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{tab.label}</span>
            <span className="tabular-nums-strict font-semibold">{getTabCount(tab.key)}</span>
          </button>
        )
      })}
    </div>
  )

  return (
    <PageContainer variant="list">
      <PageHeader
        title="危险源辨识台账"
        actions={
          <Button type="primary" icon={<ExportOutlined />} onClick={() => setExportModalOpen(true)}>
            导出 PDF
          </Button>
        }
      />

      <DataTable<HazardIdentification>
        tableId="safety-hazard-identification-ledger"
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={loading}
        columnFilterMode="manual"
        defaultDensity="small"
        headerMeta={riskTabsBar}
        search={{
          value: keyword,
          onChange: (val) => {
            setKeyword(val)
            if (!val) {
              setSearchKeyword('')
              setQueryParams({ page: 1, page_size: queryParams.page_size })
            }
          },
          onSearch: (val) => {
            setSearchKeyword(val.trim())
            setQueryParams({ page: 1, page_size: queryParams.page_size })
          },
          placeholder: '搜索编号、部门、岗位、作业…',
        }}
        onResetFilters={handleResetFilters}
        extraFilters={
          <RangePicker
            placeholder={['开始日期', '结束日期']}
            value={dateRange ? [dayjs(dateRange[0]), dayjs(dateRange[1])] : null}
            onChange={(dates) => {
              if (dates && dates[0] && dates[1]) {
                setDateRange([dates[0].format('YYYY-MM-DD'), dates[1].format('YYYY-MM-DD')])
              } else {
                setDateRange(null)
              }
              setQueryParams({ page: 1, page_size: queryParams.page_size })
            }}
          />
        }
        onRefresh={() => {
          void refetch()
          refreshStats()
        }}
        selectable
        renderSingleActions={(record, { clearSelection }) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<EyeOutlined />}
              onClick={() => router.push(`/safety/hazard-identification/${record.id}`)}
            >
              查看详情
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              loading={deleting}
              onClick={() => handleDeleteItems([record], clearSelection)}
            >
              删除
            </Button>
          </>
        )}
        renderBatchActions={(records, { clearSelection }) => (
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            loading={deleting}
            onClick={() => handleDeleteItems(records, clearSelection)}
          >
            批量删除 ({records.length})
          </Button>
        )}
        expandable={{
          expandedRowRender,
          expandedRowKeys,
          onExpandedRowsChange: (keys) => setExpandedRowKeys(keys as string[]),
          rowExpandable: () => true,
        }}
        pagination={{
          current: queryParams.page,
          pageSize: queryParams.page_size,
          total,
          showQuickJumper: true,
          onChange: (page, pageSize) => setQueryParams({ page, page_size: pageSize }),
        }}
      />

      <Modal
        title={
          <span>
            <ExportOutlined className="mr-2 text-[var(--brand-primary)]" />
            导出 PDF
          </span>
        }
        open={exportModalOpen}
        onCancel={() => {
          setExportModalOpen(false)
          setNaturalQuery('')
        }}
        width={520}
        footer={[
          <Button
            key="cancel"
            onClick={() => {
              setExportModalOpen(false)
              setNaturalQuery('')
            }}
          >
            取消
          </Button>,
          <Button
            key="export"
            type="primary"
            icon={<DownloadOutlined />}
            loading={exporting}
            onClick={handleExportPdf}
          >
            导出 PDF
          </Button>,
        ]}
      >
        <div className="flex flex-col gap-3">
          <div>
            <Text strong className="mb-1.5 block">
              筛选条件描述（留空导出全部）
            </Text>
            <Input.TextArea
              placeholder="例如：上月所有重大风险记录 / 合成岗位最近三个月数据"
              value={naturalQuery}
              onChange={(e) => setNaturalQuery(e.target.value)}
              rows={3}
            />
          </div>
          {exporting && (
            <div className="py-4 text-center">
              <Spin tip={exportStep || '正在导出…'} />
            </div>
          )}
        </div>
      </Modal>
    </PageContainer>
  )
}
