'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, Input, Select, Table, Tabs, Tag } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { UserLabel } from '@/components/common/UserAvatar'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { usePermission } from '@/hooks/usePermission'
import {
  fetchQcEquipmentAuditLogsClient,
  fetchQcEquipmentReminderLogsClient,
} from '@/lib/api/client/qc-equipment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { QcAuditLogItem, QcReminderLogItem } from '@/types/qc-equipment'
import { AUDIT_ACTION_LABELS, TRIGGER_TYPE_LABELS } from './columnDefs'
import { ReminderRecipientsPanel } from './ReminderRecipientsPanel'

export function AuditAndPushLogsTab() {
  const { can, loading: permLoading } = usePermission()
  const isMobile = useIsMobile()

  const [pushKeywordInput, setPushKeywordInput] = useState('')
  const [pushKeyword, setPushKeyword] = useState('')
  const pushDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [pushCalType, setPushCalType] = useState<string | undefined>()
  const [pushStatus, setPushStatus] = useState<string | undefined>()
  const [pushPage, setPushPage] = useState(1)

  const [auditKeywordInput, setAuditKeywordInput] = useState('')
  const [auditKeyword, setAuditKeyword] = useState('')
  const auditDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [auditAction, setAuditAction] = useState<string | undefined>()
  const [auditPage, setAuditPage] = useState(1)

  useEffect(() => {
    return () => {
      if (pushDebounceRef.current) clearTimeout(pushDebounceRef.current)
      if (auditDebounceRef.current) clearTimeout(auditDebounceRef.current)
    }
  }, [])

  const handlePushKeywordChange = (nextValue: string) => {
    setPushKeywordInput(nextValue)
    if (pushDebounceRef.current) clearTimeout(pushDebounceRef.current)
    if (nextValue === '') {
      setPushKeyword('')
      setPushPage(1)
      return
    }
    pushDebounceRef.current = setTimeout(() => {
      setPushKeyword(nextValue)
      setPushPage(1)
    }, 300)
  }

  const handlePushKeywordSearch = (nextValue: string) => {
    if (pushDebounceRef.current) clearTimeout(pushDebounceRef.current)
    setPushKeywordInput(nextValue)
    setPushKeyword(nextValue)
    setPushPage(1)
  }

  const handleAuditKeywordChange = (nextValue: string) => {
    setAuditKeywordInput(nextValue)
    if (auditDebounceRef.current) clearTimeout(auditDebounceRef.current)
    if (nextValue === '') {
      setAuditKeyword('')
      setAuditPage(1)
      return
    }
    auditDebounceRef.current = setTimeout(() => {
      setAuditKeyword(nextValue)
      setAuditPage(1)
    }, 300)
  }

  const handleAuditKeywordSearch = (nextValue: string) => {
    if (auditDebounceRef.current) clearTimeout(auditDebounceRef.current)
    setAuditKeywordInput(nextValue)
    setAuditKeyword(nextValue)
    setAuditPage(1)
  }

  const pushQuery = useQuery({
    queryKey: queryKeys.qcEquipmentReminderLogs({
      keyword: pushKeyword || undefined,
      cal_type: pushCalType,
      status: pushStatus,
      page: pushPage,
      page_size: 20,
    }),
    queryFn: () =>
      fetchQcEquipmentReminderLogsClient({
        keyword: pushKeyword || undefined,
        cal_type: pushCalType,
        status: pushStatus,
        page: pushPage,
        page_size: 20,
      }),
    staleTime: 0,
  })

  const auditQuery = useQuery({
    queryKey: queryKeys.qcEquipmentAuditLogs({
      keyword: auditKeyword || undefined,
      action: auditAction,
      page: auditPage,
      page_size: 20,
    }),
    queryFn: () =>
      fetchQcEquipmentAuditLogsClient({
        keyword: auditKeyword || undefined,
        action: auditAction,
        page: auditPage,
        page_size: 20,
      }),
    staleTime: 0,
  })

  return (
    <Tabs
      type="card"
      size={isMobile ? 'small' : 'middle'}
      items={[
        {
          key: 'reminders',
          label: '飞书推送记录',
          children: (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
                <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
                  <div className="w-full shrink-0 md:w-64">
                    <Input.Search
                      allowClear
                      className="w-full"
                      placeholder="搜索设备编号 / 名称 / 接收人"
                      value={pushKeywordInput}
                      onChange={(e) => handlePushKeywordChange(e.target.value)}
                      onSearch={handlePushKeywordSearch}
                    />
                  </div>
                  <div className="min-w-0 flex-1 md:w-36 md:flex-none">
                    <Select
                      allowClear
                      className="w-full"
                      placeholder="校准类型"
                      value={pushCalType}
                      options={[
                        { value: 'external', label: '外部校准' },
                        { value: 'internal', label: '内部校准' },
                      ]}
                      onChange={(v) => {
                        setPushCalType(v)
                        setPushPage(1)
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1 md:w-32 md:flex-none">
                    <Select
                      allowClear
                      className="w-full"
                      placeholder="发送结果"
                      value={pushStatus}
                      options={[
                        { value: 'sent', label: '成功' },
                        { value: 'failed', label: '失败' },
                      ]}
                      onChange={(v) => {
                        setPushStatus(v)
                        setPushPage(1)
                      }}
                    />
                  </div>
                </div>
                <Button
                  className="self-end md:self-auto"
                  icon={<ReloadOutlined />}
                  onClick={() => void pushQuery.refetch()}
                />
              </div>

              {pushQuery.isError ? (
                <DataUnavailable error={pushQuery.error} onRetry={() => void pushQuery.refetch()} />
              ) : (
                <Table<QcReminderLogItem>
                  rowKey="id"
                  size="small"
                  loading={pushQuery.isLoading}
                  dataSource={pushQuery.data?.data ?? []}
                  scroll={{ x: 'max-content' }}
                  pagination={{
                    current: pushPage,
                    pageSize: 20,
                    total: pushQuery.data?.meta?.total ?? 0,
                    simple: isMobile,
                    onChange: (p) => setPushPage(p),
                  }}
                  columns={[
                    {
                      title: '推送时间',
                      dataIndex: 'created_at',
                      width: 165,
                      render: (v: string) => new Date(v).toLocaleString('zh-CN'),
                    },
                    { title: '设备编号', dataIndex: 'equipment_code', width: 130 },
                    { title: '设备名称', dataIndex: 'equipment_name', width: 160, ellipsis: true },
                    {
                      title: '校准类型',
                      dataIndex: 'cal_type',
                      width: 95,
                      render: (v: string) => (v === 'external' ? '外部校准' : '内部校准'),
                    },
                    {
                      title: '触发方式',
                      dataIndex: 'trigger_type',
                      width: 120,
                      render: (v: string) => TRIGGER_TYPE_LABELS[v] ?? v,
                    },
                    {
                      title: '接收人',
                      dataIndex: 'recipient_name',
                      width: 130,
                      render: (v: string) => (v ? <UserLabel name={v} avatarSize={20} /> : '-'),
                    },
                    {
                      title: '状态',
                      dataIndex: 'status',
                      width: 80,
                      render: (v: string) => (
                        <Tag color={v === 'sent' ? 'success' : 'error'}>{v === 'sent' ? '成功' : '失败'}</Tag>
                      ),
                    },
                    {
                      title: '触发人',
                      dataIndex: 'triggered_by_name',
                      width: 120,
                      render: (v: string | null) =>
                        v ? <UserLabel name={v} avatarSize={20} /> : <Tag>定时任务</Tag>,
                    },
                    {
                      title: '失败原因',
                      dataIndex: 'error_message',
                      width: 200,
                      ellipsis: true,
                      render: (v: string | null) => v || '-',
                    },
                  ]}
                />
              )}
            </div>
          ),
        },
        {
          key: 'audit',
          label: 'ALCOA+ 永久审计日志',
          children: (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
                <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
                  <div className="w-full shrink-0 md:w-64">
                    <Input.Search
                      allowClear
                      className="w-full"
                      placeholder="搜索设备编号 / 操作人 / 摘要"
                      value={auditKeywordInput}
                      onChange={(e) => handleAuditKeywordChange(e.target.value)}
                      onSearch={handleAuditKeywordSearch}
                    />
                  </div>
                  <div className="w-full shrink-0 md:w-44">
                    <Select
                      allowClear
                      className="w-full"
                      placeholder="按操作类型筛选"
                      value={auditAction}
                      options={Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => ({
                        value,
                        label,
                      }))}
                      onChange={(v) => {
                        setAuditAction(v)
                        setAuditPage(1)
                      }}
                    />
                  </div>
                </div>
                <Button
                  className="self-end md:self-auto"
                  icon={<ReloadOutlined />}
                  onClick={() => void auditQuery.refetch()}
                />
              </div>

              {auditQuery.isError ? (
                <DataUnavailable error={auditQuery.error} onRetry={() => void auditQuery.refetch()} />
              ) : (
                <Table<QcAuditLogItem>
                  rowKey="id"
                  size="small"
                  loading={auditQuery.isLoading}
                  dataSource={auditQuery.data?.data ?? []}
                  scroll={{ x: 'max-content' }}
                  pagination={{
                    current: auditPage,
                    pageSize: 20,
                    total: auditQuery.data?.meta?.total ?? 0,
                    simple: isMobile,
                    onChange: (p) => setAuditPage(p),
                  }}
                  columns={[
                    {
                      title: '操作时间',
                      dataIndex: 'created_at',
                      width: 165,
                      render: (v: string) => new Date(v).toLocaleString('zh-CN'),
                    },
                    {
                      title: '动作',
                      dataIndex: 'action',
                      width: 120,
                      render: (v: string) => <Tag>{AUDIT_ACTION_LABELS[v] ?? v}</Tag>,
                    },
                    { title: '设备编号', dataIndex: 'equipment_code', width: 130, render: (v: string | null) => v || '-' },
                    {
                      title: '操作人',
                      dataIndex: 'operator_name',
                      width: 130,
                      render: (v: string) => <UserLabel name={v} avatarSize={20} />,
                    },
                    { title: '来源', dataIndex: 'source', width: 110, render: (v: string) => <Tag>{v}</Tag> },
                    { title: '摘要', dataIndex: 'summary', width: 220, ellipsis: true },
                    {
                      title: '字段变更明细（旧值 → 新值）',
                      dataIndex: 'changed_fields',
                      width: 340,
                      render: (fields: QcAuditLogItem['changed_fields']) =>
                        fields && fields.length > 0 ? (
                          <div className="space-y-0.5 text-xs">
                            {fields.map((f) => (
                              <div key={f.field}>
                                <strong>{f.label}</strong>：{f.old ?? '空'} → {f.new ?? '空'}
                              </div>
                            ))}
                          </div>
                        ) : (
                          '-'
                        ),
                    },
                  ]}
                />
              )}
            </div>
          ),
        },
        {
          key: 'recipients',
          label: '提醒接收人配置',
          children: (
            <ReminderRecipientsPanel canManage={!permLoading && can(PERM.qcEquipmentApprove)} />
          ),
        },
      ]}
    />
  )
}
