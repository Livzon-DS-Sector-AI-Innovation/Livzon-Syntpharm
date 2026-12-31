'use client'

import { useState } from 'react'
import { Card, Descriptions, Drawer, Empty, Pagination, Space, Spin, Table, Tabs, Tag, Timeline } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { useIsMobile } from '@/hooks/useMediaQuery'
import {
  fetchQcEquipmentAuditLogsClient,
  fetchQcEquipmentDetailClient,
  fetchQcEquipmentReminderLogsClient,
} from '@/lib/api/client/qc-equipment'
import { queryKeys } from '@/lib/query/keys'
import type { QcAuditLogItem, QcEquipmentItem, QcReminderLogItem } from '@/types/qc-equipment'
import { AUDIT_ACTION_LABELS, DUE_STATE_META, STATUS_META, TRIGGER_TYPE_LABELS } from './columnDefs'

interface EquipmentDetailDrawerProps {
  equipmentId: string | null
  onClose: () => void
}

function renderDueTag(state: string, days: number | null | undefined) {
  const meta = DUE_STATE_META[state] ?? { label: state, color: 'default' }
  const suffix = days !== null && days !== undefined ? `（${days}天）` : ''
  return (
    <Tag color={meta.color}>
      {meta.label}
      {suffix}
    </Tag>
  )
}

function EquipmentDetailContent({
  equipmentId,
  eq,
  isMobile,
}: {
  equipmentId: string
  eq: QcEquipmentItem
  isMobile: boolean
}) {
  const [auditPage, setAuditPage] = useState(1)
  const [auditPageSize, setAuditPageSize] = useState(20)
  const [pushPage, setPushPage] = useState(1)
  const [pushPageSize, setPushPageSize] = useState(20)

  const auditQuery = useQuery({
    queryKey: queryKeys.qcEquipmentAuditLogs({
      equipment_id: equipmentId,
      page: auditPage,
      page_size: auditPageSize,
    }),
    queryFn: () =>
      fetchQcEquipmentAuditLogsClient({
        equipment_id: equipmentId,
        page: auditPage,
        page_size: auditPageSize,
      }),
    staleTime: 0,
  })

  const pushQuery = useQuery({
    queryKey: queryKeys.qcEquipmentReminderLogs({
      equipment_id: equipmentId,
      page: pushPage,
      page_size: pushPageSize,
    }),
    queryFn: () =>
      fetchQcEquipmentReminderLogsClient({
        equipment_id: equipmentId,
        page: pushPage,
        page_size: pushPageSize,
      }),
    staleTime: 0,
  })

  const auditItems = auditQuery.data?.data ?? []
  const auditTotal = auditQuery.data?.meta?.total ?? 0
  const pushItems = pushQuery.data?.data ?? []
  const pushTotal = pushQuery.data?.meta?.total ?? 0

  return (
    <Tabs
      items={[
        {
          key: 'profile',
          label: '设备档案',
          children: (
            <Space orientation="vertical" size="middle" className="w-full">
              <Descriptions bordered size="small" column={isMobile ? 1 : 2}>
                <Descriptions.Item label="设备编号">{eq.equipment_code}</Descriptions.Item>
                <Descriptions.Item label="设备名称">{eq.name}</Descriptions.Item>
                <Descriptions.Item label="设备状态">
                  <Tag color={STATUS_META[eq.status]?.color ?? 'default'}>
                    {STATUS_META[eq.status]?.label ?? eq.status}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="归属班组">{eq.team_name || '-'}</Descriptions.Item>
                <Descriptions.Item label="存放位置">{eq.location_name || '-'}</Descriptions.Item>
                <Descriptions.Item label="QC设备负责人">
                  {eq.owner_name ? <UserLabel name={eq.owner_name} avatarSize={22} /> : '-'}
                </Descriptions.Item>
                <Descriptions.Item label="生产厂家">{eq.manufacturer || '-'}</Descriptions.Item>
                <Descriptions.Item label="规格型号">{eq.model_spec || '-'}</Descriptions.Item>
                <Descriptions.Item label="出厂编号">{eq.serial_no || '-'}</Descriptions.Item>
                <Descriptions.Item label="固定资产编号">{eq.asset_no || '-'}</Descriptions.Item>
                <Descriptions.Item label="启用日期">{eq.commissioning_date || '-'}</Descriptions.Item>
                <Descriptions.Item label="备注">{eq.remarks || '-'}</Descriptions.Item>
              </Descriptions>

              <Card size="small" title="外部校准信息">
                <Descriptions size="small" column={isMobile ? 1 : 2}>
                  <Descriptions.Item label="是否需要外校">
                    {eq.need_ext_calibration ? '需要' : '免校'}
                  </Descriptions.Item>
                  <Descriptions.Item label="是否实物送外">
                    {eq.is_ext_physical_send ? (
                      <Tag color="warning">实物送外（提前{eq.ext_lead_days}天）</Tag>
                    ) : (
                      `常规（提前${eq.ext_lead_days}天）`
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label="校准周期">
                    {eq.ext_cal_cycle_months ? `${eq.ext_cal_cycle_months} 个月` : '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="到期状态">
                    {renderDueTag(eq.ext_due_state, eq.ext_days_remaining)}
                  </Descriptions.Item>
                  <Descriptions.Item label="上次外部校准">{eq.last_ext_cal_date || '-'}</Descriptions.Item>
                  <Descriptions.Item label="下次外部校准">{eq.next_ext_cal_date || '-'}</Descriptions.Item>
                  <Descriptions.Item label="外部校准机构" span={isMobile ? 1 : 2}>
                    {eq.ext_cal_agency || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="外部校准依据" span={isMobile ? 1 : 2}>
                    {eq.ext_cal_basis || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="外部校准参数" span={isMobile ? 1 : 2}>
                    {eq.ext_cal_params || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="已安排校准日期" span={isMobile ? 1 : 2}>
                    {eq.ext_planned_cal_date && eq.ext_planned_state !== 'none' ? (
                      <Space wrap>
                        <Tag color={eq.ext_planned_state === 'plan_overdue' ? 'error' : 'processing'}>
                          {eq.ext_planned_cal_date}
                        </Tag>
                        {eq.ext_planned_by_name ? (
                          <UserLabel name={eq.ext_planned_by_name} avatarSize={20} />
                        ) : null}
                        {eq.ext_planned_note ? <span>{eq.ext_planned_note}</span> : null}
                      </Space>
                    ) : (
                      '-'
                    )}
                  </Descriptions.Item>
                </Descriptions>
              </Card>

              <Card size="small" title="内部校准信息">
                <Descriptions size="small" column={isMobile ? 1 : 2}>
                  <Descriptions.Item label="是否需要内校">
                    {eq.need_int_calibration ? '需要' : '免校'}
                  </Descriptions.Item>
                  <Descriptions.Item label="校准周期">
                    {eq.int_cal_cycle_months ? `${eq.int_cal_cycle_months} 个月` : '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="上次内部校准">{eq.last_int_cal_date || '-'}</Descriptions.Item>
                  <Descriptions.Item label="下次内部校准">{eq.next_int_cal_date || '-'}</Descriptions.Item>
                  <Descriptions.Item label="到期状态" span={isMobile ? 1 : 2}>
                    {renderDueTag(eq.int_due_state, eq.int_days_remaining)}
                  </Descriptions.Item>
                  <Descriptions.Item label="内部校准依据" span={isMobile ? 1 : 2}>
                    {eq.int_cal_basis || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="内部校准参数" span={isMobile ? 1 : 2}>
                    {eq.int_cal_params || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="已安排校准日期" span={isMobile ? 1 : 2}>
                    {eq.int_planned_cal_date && eq.int_planned_state !== 'none' ? (
                      <Space wrap>
                        <Tag color={eq.int_planned_state === 'plan_overdue' ? 'error' : 'processing'}>
                          {eq.int_planned_cal_date}
                        </Tag>
                        {eq.int_planned_by_name ? (
                          <UserLabel name={eq.int_planned_by_name} avatarSize={20} />
                        ) : null}
                        {eq.int_planned_note ? <span>{eq.int_planned_note}</span> : null}
                      </Space>
                    ) : (
                      '-'
                    )}
                  </Descriptions.Item>
                </Descriptions>
              </Card>
            </Space>
          ),
        },
        {
          key: 'audit',
          label: `永久审计记录（${auditTotal}）`,
          children: auditQuery.isLoading ? (
            <div className="flex justify-center py-8">
              <Spin />
            </div>
          ) : auditQuery.isError ? (
            <DataUnavailable error={auditQuery.error} onRetry={() => void auditQuery.refetch()} />
          ) : auditItems.length === 0 ? (
            <Empty description="暂无审计记录" />
          ) : (
            <Space orientation="vertical" size="middle" className="w-full">
              <Timeline
                items={auditItems.map((log: QcAuditLogItem) => ({
                  key: log.id,
                  content: (
                    <div className="mb-2">
                      <Space wrap>
                        <Tag>{AUDIT_ACTION_LABELS[log.action] ?? log.action}</Tag>
                        <UserLabel name={log.operator_name} avatarSize={20} />
                        <span className="text-xs text-[var(--ant-color-text-secondary)]">
                          {new Date(log.created_at).toLocaleString('zh-CN')}
                        </span>
                        <Tag>{log.source}</Tag>
                      </Space>
                      {log.summary ? <div className="mt-1 text-sm">{log.summary}</div> : null}
                      {log.changed_fields && log.changed_fields.length > 0 ? (
                        <div className="mt-1 space-y-1 text-xs">
                          {log.changed_fields.map((cf) => (
                            <div key={cf.field}>
                              <strong>{cf.label}</strong>：{cf.old ?? '空'} → {cf.new ?? '空'}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ),
                }))}
              />
              {auditTotal > auditPageSize ? (
                <div className="flex justify-end">
                  <Pagination
                    size="small"
                    simple={isMobile}
                    current={auditPage}
                    pageSize={auditPageSize}
                    total={auditTotal}
                    showSizeChanger={!isMobile}
                    showTotal={isMobile ? undefined : (t) => `共 ${t} 条`}
                    onChange={(p, ps) => {
                      setAuditPage(p)
                      setAuditPageSize(ps)
                    }}
                  />
                </div>
              ) : null}
            </Space>
          ),
        },
        {
          key: 'reminders',
          label: `飞书推送记录（${pushTotal}）`,
          children: pushQuery.isError ? (
            <DataUnavailable error={pushQuery.error} onRetry={() => void pushQuery.refetch()} />
          ) : (
            <Table<QcReminderLogItem>
              rowKey="id"
              size="small"
              loading={pushQuery.isLoading}
              dataSource={pushItems}
              scroll={isMobile ? { x: 'max-content' } : undefined}
              pagination={{
                current: pushPage,
                pageSize: pushPageSize,
                total: pushTotal,
                simple: isMobile,
                showSizeChanger: !isMobile,
                showTotal: isMobile ? undefined : (t) => `共 ${t} 条`,
                onChange: (p, ps) => {
                  setPushPage(p)
                  setPushPageSize(ps)
                },
              }}
              columns={[
                {
                  title: '推送时间',
                  dataIndex: 'created_at',
                  width: 150,
                  render: (v: string) => new Date(v).toLocaleString('zh-CN'),
                },
                {
                  title: '校准类型',
                  dataIndex: 'cal_type',
                  width: 90,
                  render: (v: string) => (v === 'external' ? '外部校准' : '内部校准'),
                },
                {
                  title: '触发方式',
                  dataIndex: 'trigger_type',
                  width: 110,
                  render: (v: string) => TRIGGER_TYPE_LABELS[v] ?? v,
                },
                {
                  title: '接收人',
                  dataIndex: 'recipient_name',
                  width: 120,
                  render: (v: string) => (v ? <UserLabel name={v} avatarSize={20} /> : '-'),
                },
                {
                  title: '结果',
                  dataIndex: 'status',
                  width: 80,
                  render: (v: string) => (
                    <Tag color={v === 'sent' ? 'success' : 'error'}>
                      {v === 'sent' ? '成功' : '失败'}
                    </Tag>
                  ),
                },
              ]}
            />
          ),
        },
      ]}
    />
  )
}

export function EquipmentDetailDrawer({ equipmentId, onClose }: EquipmentDetailDrawerProps) {
  const isMobile = useIsMobile()
  const detailQuery = useQuery({
    queryKey: queryKeys.qcEquipmentDetail(equipmentId),
    queryFn: () => fetchQcEquipmentDetailClient(equipmentId as string),
    enabled: Boolean(equipmentId),
    staleTime: 0,
  })

  const eq = detailQuery.data

  return (
    <Drawer
      open={Boolean(equipmentId)}
      title={eq ? `${eq.equipment_code} · ${eq.name}` : '设备详情'}
      size={isMobile ? '100%' : 'large'}
      styles={{ body: { padding: isMobile ? 16 : undefined } }}
      onClose={onClose}
      destroyOnHidden
    >
      {detailQuery.isLoading ? (
        <div className="flex justify-center py-12">
          <Spin />
        </div>
      ) : detailQuery.isError ? (
        <DataUnavailable error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
      ) : equipmentId && eq ? (
        <EquipmentDetailContent key={equipmentId} equipmentId={equipmentId} eq={eq} isMobile={isMobile} />
      ) : null}
    </Drawer>
  )
}
