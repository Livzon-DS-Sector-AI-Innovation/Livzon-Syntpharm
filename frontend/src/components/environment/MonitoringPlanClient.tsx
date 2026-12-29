'use client'

import { useState } from 'react'
import { Alert, Button, Modal, Select, Space, Table, Tabs, Upload } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { uploadMonitoringPlanAction } from '@/actions/environment'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { PageContainer, PageHeader, StatCard, StatRow, StatusBadge } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import {
  fetchMonitoringPlanMatrix,
  getMonitoringPlanPendingExportUrl,
  getMonitoringPlanTemplateUrl,
} from '@/lib/api/client/environment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { EnvMonitoringPlanItemStatus, EnvMonitoringType } from '@/types/environment'

export default function MonitoringPlanClient() {
  const { message } = useAppError()
  const { can } = usePermission()
  const refresh = useListRefresh()

  const canUpload = can(PERM.envPlanUpload)
  const canExport = can(PERM.envPlanExport)

  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState<number>(currentYear)
  const [monitoringType, setMonitoringType] = useState<EnvMonitoringType | undefined>()
  const [outletName, setOutletName] = useState<string | undefined>()
  const [month, setMonth] = useState<number | undefined>()
  const [tab, setTab] = useState<'all' | 'pending'>('all')

  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadYear, setUploadYear] = useState<number>(currentYear)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [overwriteHint, setOverwriteHint] = useState<string | null>(null)

  const query = useQuery({
    queryKey: queryKeys.envMonitoringPlan(year, monitoringType, outletName, month, tab === 'pending'),
    queryFn: () =>
      fetchMonitoringPlanMatrix({
        year,
        monitoring_type: monitoringType,
        outlet_name: outletName,
        month,
        pending_only: tab === 'pending',
      }),
  })

  const data = query.data
  const yearOptions = Array.from(new Set([currentYear, currentYear - 1, ...(data?.available_years ?? [])]))
    .sort((a, b) => b - a)
    .map((y) => ({ label: `${y} 年`, value: y }))

  const doUpload = async (confirmOverwrite: boolean) => {
    if (!pendingFile) {
      message.warning('请先选择 Excel 计划表文件')
      return
    }
    const fd = new FormData()
    fd.append('year', String(uploadYear))
    fd.append('confirm_overwrite', confirmOverwrite ? 'true' : 'false')
    fd.append('file', pendingFile)

    setUploading(true)
    try {
      await uploadMonitoringPlanAction(fd)
      message.success(`${uploadYear} 年度自行监测计划已导入`)
      setUploadOpen(false)
      setPendingFile(null)
      setOverwriteHint(null)
      setYear(uploadYear)
      await refresh([queryKeys.envMonitoringPlan(), queryKeys.envOverview])
    } catch (err) {
      const text = err instanceof Error ? err.message : '导入失败'
      if (!confirmOverwrite && (text.includes('已存在') || text.includes('覆盖'))) {
        setOverwriteHint(text)
      } else {
        message.error(text)
      }
    } finally {
      setUploading(false)
    }
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="自行监测计划"
        subtitle="上传年度自行监测计划表（兼容竖表模板与 1月~12月 宽表），自动与已入账检测报告对照。"
        actions={
          <Space>
            <Button icon={<DownloadOutlined />} href={getMonitoringPlanTemplateUrl()}>
              下载模板
            </Button>
            {canExport && (
              <Button
                icon={<DownloadOutlined />}
                href={getMonitoringPlanPendingExportUrl({
                  year,
                  monitoring_type: monitoringType,
                  outlet_name: outletName,
                  month,
                })}
              >
                导出未检清单
              </Button>
            )}
            {canUpload && (
              <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>
                上传年度计划
              </Button>
            )}
          </Space>
        }
      />

      {query.isError ? (
        <DataUnavailable error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <div className="space-y-4">
          <StatRow>
            <StatCard label="当前年度" value={`${data?.year ?? year} 年`} hint={data?.plan ? `版本 v${data.plan.version}` : '暂未上传计划'} />
            <StatCard label="应检项目总数" value={data?.total_items ?? 0} tone="default" />
            <StatCard label="已检测" value={data?.completed_items ?? 0} tone="success" />
            <StatCard
              label="还未检测"
              value={data?.pending_items ?? 0}
              tone={(data?.pending_items ?? 0) > 0 ? 'warning' : 'success'}
            />
            <StatCard label="完成率" value={`${data?.completion_rate ?? 0}%`} tone="brand" />
          </StatRow>

          <div className="flex flex-wrap items-center gap-2">
            <Select className="w-28" value={year} onChange={setYear} options={yearOptions} />
            <Select
              allowClear
              className="w-28"
              placeholder="全部类型"
              value={monitoringType}
              onChange={setMonitoringType}
              options={[
                { label: '废气', value: 'gas' },
                { label: '废水', value: 'water' },
              ]}
            />
            <Select
              allowClear
              className="w-44"
              placeholder="全部排放口"
              value={outletName}
              onChange={setOutletName}
              options={(data?.available_outlets ?? []).map((o) => ({ label: o, value: o }))}
            />
            <Select
              allowClear
              className="w-28"
              placeholder="全部月份"
              value={month}
              onChange={setMonth}
              options={Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1}月`, value: i + 1 }))}
            />
          </div>

          <Tabs
            activeKey={tab}
            onChange={(k) => setTab(k as 'all' | 'pending')}
            items={[
              { key: 'all', label: '计划与完成对照' },
              { key: 'pending', label: `今年还未检测项目（${data?.pending_items ?? 0}）` },
            ]}
          />

          <Table<EnvMonitoringPlanItemStatus>
            rowKey="item_id"
            loading={query.isLoading}
            dataSource={data?.items ?? []}
            pagination={{ pageSize: 20, showSizeChanger: true, showTotal: (t) => `共 ${t} 项` }}
            columns={[
              {
                title: '类型',
                dataIndex: 'monitoring_type',
                width: 80,
                render: (v) => (v === 'gas' ? '废气' : '废水'),
              },
              { title: '排放口/点位', dataIndex: 'standard_outlet_name', width: 180 },
              { title: '计划月份', dataIndex: 'planned_month', width: 100, render: (v) => `${v} 月` },
              { title: '检测项目', dataIndex: 'standard_item_name', width: 160 },
              {
                title: '完成状态',
                dataIndex: 'completed',
                width: 110,
                render: (done: boolean) =>
                  done ? <StatusBadge tone="success">已检测</StatusBadge> : <StatusBadge tone="warning">未检测</StatusBadge>,
              },
              { title: '对应检测日期', dataIndex: 'matched_test_date', width: 120, render: (v) => v || '-' },
              {
                title: '检测数值',
                width: 140,
                render: (_v, r) =>
                  r.completed ? `${r.matched_raw_value ?? '-'} ${r.matched_unit ?? ''}`.trim() : '-',
              },
            ]}
          />
        </div>
      )}

      <Modal
        open={uploadOpen}
        title="上传年度自行监测计划"
        onCancel={() => {
          setUploadOpen(false)
          setPendingFile(null)
          setOverwriteHint(null)
        }}
        footer={
          <Space>
            <Button
              onClick={() => {
                setUploadOpen(false)
                setPendingFile(null)
                setOverwriteHint(null)
              }}
            >
              取消
            </Button>
            {overwriteHint ? (
              <Button type="primary" danger loading={uploading} onClick={() => doUpload(true)}>
                确认覆盖原计划
              </Button>
            ) : (
              <Button type="primary" loading={uploading} onClick={() => doUpload(false)}>
                上传并解析
              </Button>
            )}
          </Space>
        }
        destroyOnHidden
      >
        <div className="space-y-3">
          {overwriteHint && <Alert type="warning" showIcon message={overwriteHint} />}
          <div className="flex items-center gap-2">
            <span className="text-sm">计划年度：</span>
            <Select
              className="w-32"
              value={uploadYear}
              onChange={(y) => {
                setUploadYear(y)
                setOverwriteHint(null)
              }}
              options={[currentYear + 1, currentYear, currentYear - 1, currentYear - 2].map((y) => ({
                label: `${y} 年`,
                value: y,
              }))}
            />
          </div>
          <Upload
            accept=".xlsx,.xls"
            maxCount={1}
            beforeUpload={(file) => {
              setPendingFile(file)
              setOverwriteHint(null)
              return false
            }}
            onRemove={() => {
              setPendingFile(null)
              setOverwriteHint(null)
            }}
          >
            <Button icon={<UploadOutlined />}>选择 Excel 计划表文件</Button>
          </Upload>
          <p className="text-xs text-[var(--text-secondary)]">
            支持标准竖表模板（类型/排放口/检测项目/计划月份/备注）以及横表（类型/排放口/检测项目/1月..12月）。
          </p>
        </div>
      </Modal>
    </PageContainer>
  )
}
