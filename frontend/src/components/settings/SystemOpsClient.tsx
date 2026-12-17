'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useMemo,
  useState,
  type Key } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Button,
  Card,
  Descriptions,
  Drawer,
  Input,
  Modal,
  Popconfirm,
  Progress,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
} from 'antd'
import { DeleteOutlined, ReloadOutlined } from '@ant-design/icons'
import {
  batchSetApiSwitch,
  batchToggleScheduledTasks,
  clearLogs,
  deleteRedisKeys,
  fetchApiRoutes,
  fetchDbTableColumns,
  fetchDbTables,
  fetchHealth,
  fetchLogs,
  fetchRedisKeys,
  fetchRedisOverview,
  fetchResources,
  fetchScheduledTasks,
  fetchSystemInfo,
  setApiSwitch,
  toggleScheduledTask,
} from '@/actions/system-ops'
import type {
  ApiRouteItem,
  BatchResult,
  ComponentHealth,
  DbColumnItem,
  DbTableItem,
  LogItem,
  ScheduledTaskItem,
} from '@/types/system-ops'
import { usePermission } from '@/hooks/usePermission'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
import { PERM } from '@/lib/permissions/codes'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { DataTable, FieldHint, PageContainer, StatusBadge, type DataTableColumn } from '@/components/ui'
import { SettingsPageHeader } from './SettingsPageHeader'
import { HEALTH_STATUS, LOG_LEVEL } from './statusMeta'
import { BatchActionBar, BatchResultModal } from './BatchOperations'

const { Text } = Typography

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  if (minutes > 0) return `${minutes} 分`
  return `${seconds} 秒`
}

// ── Tab 1：服务健康 + 系统信息 ────────────────────────────────────

function HealthTab() {
  const refreshList = useListRefresh()
  const {
    data: healthData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.opsHealth,
    queryFn: fetchHealth,
    refetchInterval: 30000,
  })
  const { data: info, isError: infoError, error: infoErr, refetch: refetchInfo } = useQuery({
    queryKey: queryKeys.opsInfo,
    queryFn: fetchSystemInfo,
  })
  const health = healthData ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Text className="text-[length:var(--fs-body)] text-[var(--color-steel)]">
          每 30 秒自动刷新；redis 为共享实例（本机与 UAT 共用）
        </Text>
        <Button
          icon={<ReloadOutlined />}
          className="self-start"
          onClick={() => void refreshList([queryKeys.opsHealth, queryKeys.opsInfo])}
        >
          刷新
        </Button>
      </div>

      {isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {health.map((item: ComponentHealth) => (
          <Card key={item.name} size="small">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--color-charcoal)]">{item.name}</span>
              <StatusBadge tone={HEALTH_STATUS[item.status as keyof typeof HEALTH_STATUS]?.tone ?? 'neutral'}>
                {HEALTH_STATUS[item.status as keyof typeof HEALTH_STATUS]?.label ?? item.status}
              </StatusBadge>
            </div>
            <div className="mt-2 text-[length:var(--fs-caption)] text-[var(--color-steel)]">
              {[
                item.latency_ms != null ? `${item.latency_ms} ms` : null,
                item.uptime_seconds != null ? `运行时长 ${formatUptime(item.uptime_seconds)}` : null,
                item.detail,
              ]
                .filter(Boolean)
                .join(' · ') || '-'}
            </div>
          </Card>
        ))}
        {isLoading && health.length === 0 && <Card size="small" loading />}
      </div>
      )}

      {infoError ? (
        <DataUnavailable error={infoErr} onRetry={() => void refetchInfo()} />
      ) : info ? (
        <Card size="small" title="系统信息">
          <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
            <Descriptions.Item label="应用">{info.app_name}</Descriptions.Item>
            <Descriptions.Item label="环境">
              <StatusBadge tone="neutral">{info.app_env}</StatusBadge>
            </Descriptions.Item>
            <Descriptions.Item label="版本">{info.version}</Descriptions.Item>
            <Descriptions.Item label="Python">{info.python_version}</Descriptions.Item>
            <Descriptions.Item label="启动时间">{info.started_at?.replace('T', ' ').slice(0, 19)}</Descriptions.Item>
            <Descriptions.Item label="运行时长">{formatUptime(info.uptime_seconds)}</Descriptions.Item>
            <Descriptions.Item label="关键依赖" span="filled">
              {info.dependencies.map((d) => (
                <Tag key={d.name} className="mb-1">
                  {d.name} {d.version}
                </Tag>
              ))}
            </Descriptions.Item>
          </Descriptions>
        </Card>
      ) : null}
    </div>
  )
}

// ── Tab 2：资源监控 ───────────────────────────────────────────────

function ResourcesTab() {
  const { data, isError, error, refetch } = useQuery({
    queryKey: queryKeys.opsResources,
    queryFn: fetchResources,
    refetchInterval: 30000,
  })

  if (isError) return <DataUnavailable error={error} onRetry={() => void refetch()} />
  if (!data) return <Card loading />

  const { disk, memory, load } = data
  return (
    <div className="space-y-4">
      <Card size="small" title={`磁盘（${disk.path}）`}>
        <Progress
          percent={disk.percent}
          status={disk.percent >= 85 ? 'exception' : 'normal'}
          format={(p) => `${p}%`}
        />
        <div className="mt-1 text-[length:var(--fs-body)] text-[var(--color-steel)]">
          总 {disk.total_gb} GB · 已用 {disk.used_gb} GB · 剩余{' '}
          <span className={disk.percent >= 85 ? 'font-semibold text-red-600' : ''}>{disk.free_gb} GB</span>
          {disk.percent >= 85 && ' · 磁盘紧张，建议 docker system prune'}
        </div>
      </Card>

      <Card size="small" title="内存">
        <Progress percent={memory.percent} status={memory.percent >= 90 ? 'exception' : 'normal'} />
        <div className="mt-1 text-[length:var(--fs-body)] text-[var(--color-steel)]">
          总 {memory.total_gb} GB · 已用 {memory.used_gb} GB · 可用 {memory.available_gb} GB
        </div>
      </Card>

      <Card size="small" title="系统负载">
        <Descriptions column={{ xs: 2, sm: 4 }} size="small">
          <Descriptions.Item label="1 分钟">{load.load1.toFixed(2)}</Descriptions.Item>
          <Descriptions.Item label="5 分钟">{load.load5.toFixed(2)}</Descriptions.Item>
          <Descriptions.Item label="15 分钟">{load.load15.toFixed(2)}</Descriptions.Item>
          <Descriptions.Item label="CPU 核数">{load.cpu_count}</Descriptions.Item>
        </Descriptions>
      </Card>
    </div>
  )
}

// ── Tab 3：缓存管理 ───────────────────────────────────────────────

function RedisTab() {
  const { message } = useAppError()
  const refreshList = useListRefresh()
  const [prefix, setPrefix] = useState('')
  const [queryPrefix, setQueryPrefix] = useState('')

  const { data: overview } = useQuery({
    queryKey: queryKeys.opsRedis,
    queryFn: fetchRedisOverview,
  })

  const {
    data: keysData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.opsRedisKeys(queryPrefix),
    queryFn: () => fetchRedisKeys(queryPrefix),
  })

  const handleDelete = async () => {
    if (queryPrefix.length < 2) {
      message.warning('前缀至少 2 个字符，禁止全库清理')
      return
    }
    try {
      const result = await deleteRedisKeys(queryPrefix)
      message.success(`已清理 ${result.deleted} 个 key（${result.pattern}）`)
      await refreshList([queryKeys.opsRedis, queryKeys.opsRedisKeys()])
    } catch (error) {
      if (error instanceof Error) message.error(formatError(error))
    }
  }

  const columns: DataTableColumn<{ key: string }>[] = [
    { title: 'Key', dataIndex: 'key', ellipsis: true, mono: true },
  ]

  return (
    <div className="settings-stagger space-y-4">
      {overview && (
        <Card size="small" title="Redis 概览">
          <Descriptions column={{ xs: 2, sm: 4 }} size="small">
            <Descriptions.Item label="Key 总数">{overview.dbsize}</Descriptions.Item>
            <Descriptions.Item label="内存占用">{overview.used_memory_human}</Descriptions.Item>
            <Descriptions.Item label="连接数">{overview.connected_clients}</Descriptions.Item>
            <Descriptions.Item label="版本">{overview.version}</Descriptions.Item>
            <Descriptions.Item label="命中">{overview.keyspace_hits}</Descriptions.Item>
            <Descriptions.Item label="未命中">{overview.keyspace_misses}</Descriptions.Item>
            <Descriptions.Item label="运行天数">{overview.uptime_in_days}</Descriptions.Item>
          </Descriptions>
        </Card>
      )}

      {isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
      <DataTable<{ key: string }>
        tableId="settings-ops-redis-keys"
        headerMeta="按前缀查询 / 清理"
        columns={columns}
        dataSource={(keysData?.keys ?? []).map((k) => ({ key: k }))}
        rowKey="key"
        loading={isLoading}
        search={{
          value: prefix,
          onChange: setPrefix,
          onSearch: () => setQueryPrefix(prefix),
          placeholder: 'key 前缀（留空 = 全部）',
        }}
        onResetFilters={() => {
          setPrefix('')
          setQueryPrefix('')
        }}
        toolbarExtra={
          <>
            <Button type="primary" onClick={() => setQueryPrefix(prefix)}>
              查询
            </Button>
            <Popconfirm
              title={`确认清理 ${queryPrefix || '(全部)'}* ？`}
              description="删除后不可恢复"
              onConfirm={handleDelete}
            >
              <Button danger icon={<DeleteOutlined />} disabled={queryPrefix.length < 2}>
                清理该前缀
              </Button>
            </Popconfirm>
          </>
        }
        pagination={{ pageSize: 20 }}
        locale={{
          emptyText: queryPrefix ? `无匹配 key（${queryPrefix}*）` : '暂无 key',
        }}
      />
      )}
      {keysData ? (
        <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
          共 {keysData.total_scanned} 个{keysData.truncated ? '（已截断，仅显示前 200）' : ''}
        </span>
      ) : null}
    </div>
  )
}

// ── Tab 4：任务清单 ───────────────────────────────────────────────

const kindLabel: Record<string, { label: string; color: string }> = {
  task: { label: '调度任务', color: 'blue' },
  generator: { label: '动态生成器', color: 'purple' },
  worker: { label: '后台进程', color: 'green' },
  loop: { label: '轮询循环', color: 'orange' },
}

function TasksTab() {
  const refreshList = useListRefresh()
  const { message } = useAppError()
  const { can, loading: permissionLoading } = usePermission()
  const canManage = !permissionLoading && can(PERM.opsManage)
  const [keyword, setKeyword] = useState('')
  // 批量启停：只有 task / generator 可切换，其他类型复选框置灰
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([])
  const [batching, setBatching] = useState(false)
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null)
  const {
    data: tasksData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.opsTasks,
    queryFn: fetchScheduledTasks,
  })
  const tasks = tasksData ?? []

  const handleToggle = async (name: string, enabled: boolean) => {
    try {
      await toggleScheduledTask(name, enabled)
      message.success(enabled ? '已启用' : '已禁用')
      await refreshList([queryKeys.opsTasks])
    } catch (e) {
      message.error(formatError(e, '切换失败'))
    }
  }

  const handleBatchToggle = async (enabled: boolean) => {
    if (!selectedRowKeys.length) return
    setBatching(true)
    try {
      const result = await batchToggleScheduledTasks(selectedRowKeys.map(String), enabled)
      setBatchResult(result)
      setSelectedRowKeys([])
      await refreshList([queryKeys.opsTasks])
      if (!result.failed.length) {
        message.success(`已${enabled ? '启用' : '禁用'} ${result.succeeded.length} 个任务`)
      }
    } catch (error) {
      message.error(formatError(error, '批量切换失败'))
    } finally {
      setBatching(false)
    }
  }

  const rowSelection = canManage
    ? {
        selectedRowKeys,
        onChange: (keys: Key[]) => setSelectedRowKeys(keys),
        getCheckboxProps: (task: ScheduledTaskItem) => ({
          disabled: task.kind !== 'task' && task.kind !== 'generator',
        }),
      }
    : undefined

  const columns: DataTableColumn<ScheduledTaskItem>[] = [
    { title: '任务名', dataIndex: 'name', width: 240 },
    {
      title: '类型',
      dataIndex: 'kind',
      width: 110,
      render: (v: string) => {
        const meta = kindLabel[v] ?? { label: v, color: 'default' }
        return <Tag color={meta.color}>{meta.label}</Tag>
      },
    },
    { title: '调度', dataIndex: 'schedule', width: 160, render: (v: string) => v || '-' },
    { title: '模块', dataIndex: 'module', width: 120, render: (v: string) => v || '-' },
    { title: '说明', dataIndex: 'description', ellipsis: true },
    ...(canManage
      ? [
          {
            title: '启用',
            key: 'enabled',
            width: 70,
            render: (_: unknown, task: ScheduledTaskItem) => {
              const togglable = task.kind === 'task' || task.kind === 'generator'
              if (!togglable) return null
              return (
                <Switch
                  size="small"
                  checked={task.enabled}
                  onChange={(checked) => handleToggle(task.name, checked)}
                />
              )
            },
          },
        ]
      : []),
  ]

  // 列表搜索：任务名 / 类型 / 调度 / 模块 / 说明（任务来自代码注册，前端过滤即可）
  const query = keyword.trim().toLowerCase()
  const visibleTasks = query
    ? tasks.filter((task) =>
        [
          task.name,
          kindLabel[task.kind]?.label ?? task.kind,
          task.schedule,
          task.module,
          task.description,
        ].some((value) => (value ?? '').toLowerCase().includes(query)),
      )
    : tasks

  return (
    <>
      <FieldHint className="mb-3">
        任务来自代码注册（调度引擎 / 后台进程 / 轮询循环）。执行历史需等执行记录表落地。
      </FieldHint>
      {isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
      <DataTable<ScheduledTaskItem>
        tableId="settings-ops-tasks"
        columns={columns}
        dataSource={visibleTasks}
        rowKey="name"
        loading={isLoading}
        rowSelection={rowSelection}
        scroll={{ x: 'max-content' }}
        search={{ value: keyword, onChange: setKeyword, placeholder: '搜索任务名、模块、说明' }}
        onResetFilters={() => setKeyword('')}
        onRefresh={() => void refreshList([queryKeys.opsTasks])}
        toolbarExtra={
          <BatchActionBar
            count={selectedRowKeys.length}
            loading={batching}
            onClear={() => setSelectedRowKeys([])}
          >
            <Button size="small" loading={batching} onClick={() => handleBatchToggle(true)}>
              批量启用
            </Button>
            <Button size="small" loading={batching} onClick={() => handleBatchToggle(false)}>
              批量禁用
            </Button>
          </BatchActionBar>
        }
        pagination={{ pageSize: 20 }}
      />
      )}
      <BatchResultModal result={batchResult} onClose={() => setBatchResult(null)} />
    </>
  )
}

// ── Tab 5：API 管理（启停开关）───────────────────────────────────

function ApiTab() {
  const { message } = useAppError()
  const refreshList = useListRefresh()

  // 权限：无「系统运维管理」权限时隐藏接口启停入口（只读信息仍可查看）
  const { can, loading: permissionLoading } = usePermission()
  const canManage = !permissionLoading && can(PERM.opsManage)
  const [keyword, setKeyword] = useState('')
  const [methodFilter, setMethodFilter] = useState<string | undefined>(undefined)
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [disableTarget, setDisableTarget] = useState<ApiRouteItem | null>(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  // 批量启停：保护名单内的接口复选框置灰
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([])
  const [batching, setBatching] = useState(false)
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null)

  const {
    data: routesData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.opsApiRoutes,
    queryFn: fetchApiRoutes,
  })
  const routes = useMemo(() => routesData ?? [], [routesData])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return routes.filter((r) => {
      if (kw && !r.route.toLowerCase().includes(kw) && !r.summary.toLowerCase().includes(kw)) {
        return false
      }
      if (methodFilter && r.method !== methodFilter) return false
      if (statusFilter === 'disabled' && !r.disabled) return false
      if (statusFilter === 'protected' && !r.protected) return false
      if (statusFilter === 'normal' && (r.disabled || r.protected)) return false
      return true
    })
  }, [routes, keyword, methodFilter, statusFilter])

  const handleDisable = async () => {
    if (!disableTarget) return
    try {
      setSaving(true)
      await setApiSwitch(disableTarget.method, disableTarget.route, false, reason || null)
      message.success(`已禁用 ${disableTarget.method} ${disableTarget.route}`)
      setDisableTarget(null)
      setReason('')
      await refreshList([queryKeys.opsApiRoutes])
    } catch (error) {
      if (error instanceof Error) message.error(formatError(error))
    } finally {
      setSaving(false)
    }
  }

  const handleEnable = async (record: ApiRouteItem) => {
    try {
      await setApiSwitch(record.method, record.route, true, null)
      message.success(`已启用 ${record.method} ${record.route}`)
      await refreshList([queryKeys.opsApiRoutes])
    } catch (error) {
      if (error instanceof Error) message.error(formatError(error))
    }
  }

  const handleBatchSwitch = async (enabled: boolean) => {
    if (!selectedRowKeys.length) return
    setBatching(true)
    try {
      // rowKey 形如 "GET /api/v1/xxx"，拆回 method + route
      const items = selectedRowKeys.map((key) => {
        const [method, ...rest] = String(key).split(' ')
        return { method, route: rest.join(' ') }
      })
      const result = await batchSetApiSwitch(items, enabled, enabled ? null : '批量禁用')
      setBatchResult(result)
      setSelectedRowKeys([])
      await refreshList([queryKeys.opsApiRoutes])
      if (!result.failed.length) {
        message.success(`已${enabled ? '启用' : '禁用'} ${result.succeeded.length} 个接口`)
      }
    } catch (error) {
      message.error(formatError(error, '批量切换失败'))
    } finally {
      setBatching(false)
    }
  }

  const rowSelection = canManage
    ? {
        selectedRowKeys,
        onChange: (keys: Key[]) => setSelectedRowKeys(keys),
        getCheckboxProps: (route: ApiRouteItem) => ({ disabled: route.protected }),
      }
    : undefined

  const columns: DataTableColumn<ApiRouteItem>[] = [
    {
      title: '方法',
      dataIndex: 'method',
      width: 90,
      render: (v: string) => <Tag color="geekblue">{v}</Tag>,
    },
    { title: '路径', dataIndex: 'route', width: 380, ellipsis: true },
    { title: '说明', dataIndex: 'summary', ellipsis: true },
    {
      title: '状态',
      key: 'status',
      width: 110,
      render: (_: unknown, r: ApiRouteItem) => {
        if (r.disabled) return <StatusBadge tone="neutral">已禁用</StatusBadge>
        if (r.protected) return <StatusBadge tone="info">保护名单</StatusBadge>
        return <StatusBadge tone="success">启用</StatusBadge>
      },
    },
    // 操作列：无运维管理权限时整列不出现
    ...(canManage
      ? [
          {
            title: '操作',
            key: 'actions',
            width: 130,
            fixed: 'right' as const,
            render: (_: unknown, r: ApiRouteItem) => {
              if (r.protected) return <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">不可禁用</span>
              if (r.disabled) {
                return (
                  <Popconfirm title="确认重新启用该接口？" onConfirm={() => handleEnable(r)}>
                    <Button size="small" type="primary">
                      启用
                    </Button>
                  </Popconfirm>
                )
              }
              return (
                <Button size="small" danger onClick={() => setDisableTarget(r)}>
                  禁用
                </Button>
              )
            },
          },
        ]
      : []),
  ]

  return (
    <>
      {isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
      <DataTable<ApiRouteItem>
        tableId="settings-ops-api-routes"
        columns={columns}
        dataSource={filtered}
        rowKey={(r) => `${r.method} ${r.route}`}
        loading={isLoading}
        rowSelection={rowSelection}
        scroll={{ x: 1000 }}
        search={{ value: keyword, onChange: setKeyword, placeholder: '搜索路径或说明' }}
        filters={[
          {
            key: 'methodFilter',
            label: '方法',
            type: 'select',
            options: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].map((m) => ({ value: m, label: m })),
          },
          {
            key: 'statusFilter',
            label: '状态',
            type: 'select',
            options: [
              { value: 'all', label: '全部状态' },
              { value: 'disabled', label: '已禁用' },
              { value: 'normal', label: '正常启用' },
              { value: 'protected', label: '保护名单' },
            ],
          },
        ]}
        filterValues={{ methodFilter, statusFilter }}
        onFilterChange={(key, value) => {
          if (key === 'methodFilter') setMethodFilter(value as string | undefined)
          if (key === 'statusFilter') setStatusFilter((value as string) ?? 'all')
        }}
        onResetFilters={() => {
          setKeyword('')
          setMethodFilter(undefined)
          setStatusFilter('all')
        }}
        onRefresh={() => void refreshList([queryKeys.opsApiRoutes])}
        headerMeta={`共 ${routes.length} 条，筛选后 ${filtered.length} 条；禁用后立即 403，无需重启`}
        toolbarExtra={
          <BatchActionBar
            count={selectedRowKeys.length}
            loading={batching}
            onClear={() => setSelectedRowKeys([])}
          >
            <Popconfirm
              title="确认批量禁用选中的接口？禁用后立即 403。"
              onConfirm={() => handleBatchSwitch(false)}
              okText="确认禁用"
              cancelText="取消"
            >
              <Button size="small" danger loading={batching}>
                批量禁用
              </Button>
            </Popconfirm>
            <Popconfirm title="确认批量启用选中的接口？" onConfirm={() => handleBatchSwitch(true)}>
              <Button size="small" loading={batching}>
                批量启用
              </Button>
            </Popconfirm>
          </BatchActionBar>
        }
        pagination={{ pageSize: 20 }}
      />
      )}

      <BatchResultModal result={batchResult} onClose={() => setBatchResult(null)} />

      <Modal
        title={`禁用接口：${disableTarget?.method} ${disableTarget?.route}`}
        open={!!disableTarget}
        onOk={handleDisable}
        onCancel={() => {
          setDisableTarget(null)
          setReason('')
        }}
        confirmLoading={saving}
        okText="确认禁用"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        width="min(480px, calc(100vw - 24px))"
      >
        <div className="mt-3 space-y-2">
          <FieldHint className="m-0">
            禁用后该接口对所有调用方立即返回 403；填写原因便于排查（记入操作记录）。
          </FieldHint>
          <Input.TextArea
            rows={3}
            placeholder="禁用原因（可选），例如：接口异常，临时下线排查"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </Modal>
    </>
  )
}

// ── Tab 6：日志管理 ──────────────────────────────────────────────

function LogsTab() {
  const { message } = useAppError()
  const refreshList = useListRefresh()
  const [levels, setLevels] = useState<string[]>([])
  const [keyword, setKeyword] = useState('')
  const [autoRefresh, setAutoRefresh] = useState(false)

  const levelParam = levels.join(',')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.opsLogs(levelParam, keyword),
    queryFn: () => fetchLogs(levelParam, keyword),
    refetchInterval: autoRefresh ? 5000 : false,
  })

  const handleClear = async () => {
    try {
      const result = await clearLogs()
      message.success(`已清空 ${result.cleared} 条缓冲日志`)
      await refreshList([queryKeys.opsLogs()])
    } catch (error) {
      if (error instanceof Error) message.error(formatError(error))
    }
  }

  const columns: DataTableColumn<LogItem>[] = [
    { title: '时间', dataIndex: 'timestamp', width: 170, mono: true },
    {
      title: '级别',
      dataIndex: 'level',
      width: 100,
      render: (v: string) => {
        const meta = LOG_LEVEL[v as keyof typeof LOG_LEVEL]
        return <StatusBadge tone={meta?.tone ?? 'neutral'}>{meta?.label ?? v}</StatusBadge>
      },
    },
    { title: '来源', dataIndex: 'logger', width: 280, ellipsis: true },
    { title: '消息', dataIndex: 'message', ellipsis: true },
    {
      title: '请求ID',
      dataIndex: 'request_id',
      width: 100,
      render: (v: string) => (v && v !== '-' ? v.slice(0, 8) : '-'),
    },
  ]

  return (
    <>
      <div className="mb-3 rounded-md bg-[var(--color-surface-soft)] px-3 py-2 text-[length:var(--fs-caption)] text-[var(--color-steel)]">
        当前展示的是内存缓冲（最近约 2000 条，服务重启后清空）。完整历史：生产环境按模块落盘到
        <Text code className="mx-1">logs/*.log</Text>（10MB×轮转）；本地开发可查看后端容器的 stdout 日志
        （<Text code>docker logs local-backend</Text>）。
      </div>

      {isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
      <DataTable<LogItem>
        tableId="settings-ops-logs"
        columns={columns}
        dataSource={data?.items ?? []}
        rowKey={(r: LogItem) => String(r.seq)}
        loading={isLoading}
        scroll={{ x: 1100 }}
        search={{ value: keyword, onChange: setKeyword, placeholder: '搜索消息 / 来源' }}
        filters={[
          {
            key: 'levels',
            label: '级别',
            type: 'multiSelect',
            placeholder: '级别（默认全部）',
            options: ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'].map((lv) => ({ value: lv, label: lv })),
          },
        ]}
        filterValues={{ levels }}
        onFilterChange={(key, value) => {
          if (key === 'levels') setLevels((value as string[]) ?? [])
        }}
        onResetFilters={() => {
          setKeyword('')
          setLevels([])
        }}
        extraFilters={
          <Space size={8}>
            <span className="text-[length:var(--fs-body)] text-[var(--color-steel)]">自动刷新</span>
            <Switch checked={autoRefresh} onChange={setAutoRefresh} size="small" />
          </Space>
        }
        onRefresh={() => void refreshList([queryKeys.opsLogs()])}
        headerMeta={`内存环形缓冲：最多 2000 条、重启清空（不落盘，避免磁盘压力）。当前 ${data?.buffer_size ?? 0} 条、筛选后 ${data?.total ?? 0} 条`}
        toolbarExtra={
          <Popconfirm title="确认清空内存日志缓冲？" onConfirm={handleClear}>
            <Button danger icon={<DeleteOutlined />}>
              清空缓冲
            </Button>
          </Popconfirm>
        }
        pagination={{ pageSize: 20 }}
      />
      )}
    </>
  )
}

// ── Tab 7：数据库（只读：概览 + 表清单 + 字段详情） ────────────────

/** 字节 → 人类可读 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`
}

/** postgres 类型 → 易读简写（character varying(255) → varchar(255)） */
const TYPE_ALIAS: Record<string, string> = {
  'character varying': 'varchar',
  character: 'char',
  'timestamp with time zone': 'timestamptz',
  'timestamp without time zone': 'timestamp',
  'double precision': 'float8',
  integer: 'int',
  boolean: 'bool',
}

function shortType(dataType: string): string {
  const matched = Object.keys(TYPE_ALIAS).find((key) => dataType.startsWith(key))
  return matched ? dataType.replace(matched, TYPE_ALIAS[matched]) : dataType
}

function DbTab() {
  const [keyword, setKeyword] = useState('')
  const [keywordInput, setKeywordInput] = useState('')
  const [detail, setDetail] = useState<DbTableItem | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.opsDbTables,
    queryFn: fetchDbTables,
  })

  // 字段按需加载：点开某张表才去查它的列（避免首屏背 4000+ 列）
  const { data: columns, isFetching: columnsLoading } = useQuery({
    queryKey: queryKeys.opsDbColumns(detail?.schema, detail?.table),
    queryFn: () => fetchDbTableColumns(detail?.schema ?? '', detail?.table ?? ''),
    enabled: !!detail,
  })

  const items = (data?.items ?? []).filter((item) => {
    if (!keyword) return true
    const kw = keyword.toLowerCase()
    return item.table.toLowerCase().includes(kw) || item.schema.toLowerCase().includes(kw)
  })

  const overview = data?.overview

  return (
    <div className="settings-stagger space-y-4">
      {overview && (
        <Card size="small">
          <Descriptions column={{ xs: 1, sm: 2, md: 3 }} size="small">
            <Descriptions.Item label="数据库">{overview.database}</Descriptions.Item>
            <Descriptions.Item label="版本">{overview.version}</Descriptions.Item>
            <Descriptions.Item label="迁移版本">
              {overview.migration_version ?? '—'}
            </Descriptions.Item>
            <Descriptions.Item label="库大小">{formatBytes(overview.size_bytes)}</Descriptions.Item>
            <Descriptions.Item label="表数量">{overview.table_count}</Descriptions.Item>
            <Descriptions.Item label="连接数">
              {overview.connections} / {overview.max_connections}
            </Descriptions.Item>
            <Descriptions.Item label="缓存命中率">{overview.cache_hit_percent}%</Descriptions.Item>
          </Descriptions>
        </Card>
      )}

      <FieldHint className="mb-3">
        只读视图：仅展示表结构与体积，不含任何数据内容；行数为统计估算值（ANALYZE 后准确）。
      </FieldHint>

      {isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
      <DataTable<DbTableItem>
        tableId="settings-ops-db-tables"
        rowKey={(row: DbTableItem) => `${row.schema}.${row.table}`}
        loading={isLoading}
        dataSource={items}
        scroll={{ x: 900 }}
        search={{
          value: keywordInput,
          onChange: setKeywordInput,
          onSearch: (value) => setKeyword(value),
          placeholder: '搜索表名 / schema',
        }}
        onResetFilters={() => {
          setKeyword('')
          setKeywordInput('')
        }}
        pagination={{ pageSize: 20 }}
        columns={[
          {
            title: '表名',
            key: 'table',
            width: 280,
            render: (_: unknown, row: DbTableItem) => (
              <div>
                <div className="font-medium text-[var(--color-charcoal)]">{row.table}</div>
                <Text className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">{row.schema}</Text>
              </div>
            ),
          },
          {
            title: '估算行数',
            dataIndex: 'est_rows',
            width: 110,
            align: 'right' as const,
            render: (value: number) => <span className="tabular-nums">{value.toLocaleString('zh-CN')}</span>,
          },
          {
            title: '占用',
            dataIndex: 'total_bytes',
            width: 100,
            align: 'right' as const,
            render: (value: number) => <span className="tabular-nums">{formatBytes(value)}</span>,
          },
          {
            title: '列数',
            dataIndex: 'column_count',
            width: 80,
            align: 'right' as const,
            render: (value: number) => <span className="tabular-nums">{value}</span>,
          },
          {
            title: '最后分析',
            dataIndex: 'last_analyze',
            width: 170,
            render: (value: string | null) =>
              value ? value.replace('T', ' ').slice(0, 19) : <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">从未</span>,
          },
          {
            title: '操作',
            key: 'actions',
            width: 90,
            fixed: 'right' as const,
            render: (_: unknown, row: DbTableItem) => (
              <Button size="small" onClick={() => setDetail(row)}>
                详情
              </Button>
            ),
          },
        ]}
      />
      )}

      <Drawer
        title={detail ? `${detail.schema}.${detail.table}` : '表字段'}
        size="min(880px, 100vw)"
        open={!!detail}
        onClose={() => setDetail(null)}
      >
        {detail && (
          <div className="space-y-3">
            <Space size="large" wrap>
              <Text className="text-[length:var(--fs-body)] text-[var(--color-steel)]">
                估算行数 {detail.est_rows.toLocaleString('zh-CN')}
              </Text>
              <Text className="text-[length:var(--fs-body)] text-[var(--color-steel)]">
                占用 {formatBytes(detail.total_bytes)}
              </Text>
              <Text className="text-[length:var(--fs-body)] text-[var(--color-steel)]">
                字段 {columns?.items.length ?? detail.column_count} 个
              </Text>
            </Space>
            <DataTable<DbColumnItem>
              tableId="settings-ops-db-columns"
              showTools={false}
              rowKey={(row: DbColumnItem) => String(row.ordinal)}
              loading={columnsLoading}
              dataSource={columns?.items ?? []}
              pagination={false}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: '#', dataIndex: 'ordinal', width: 50 },
                { title: '字段名', dataIndex: 'name', width: 200 },
                {
                  title: '类型',
                  dataIndex: 'data_type',
                  width: 170,
                  render: (value: string) => <Text code>{shortType(value)}</Text>,
                },
                {
                  title: '可空',
                  dataIndex: 'nullable',
                  width: 70,
                  render: (value: boolean) => (value ? '是' : '否'),
                },
                {
                  title: '默认值',
                  dataIndex: 'default',
                  width: 130,
                  render: (value: string | null) => value ?? '-',
                },
                {
                  title: '注释',
                  dataIndex: 'comment',
                  render: (value: string | null) => value ?? '-',
                },
              ]}
            />
          </div>
        )}
      </Drawer>
    </div>
  )
}

// ── 主组件 ────────────────────────────────────────────────────────

export default function SystemOpsClient() {
  return (
    <PageContainer variant="list">
      <SettingsPageHeader
        title="系统运维"
        description="服务健康、资源监控、缓存管理、后台任务清单与数据库结构。"
      />
      <Tabs
        defaultActiveKey="health"
        items={[
          { key: 'health', label: '服务健康', children: <HealthTab /> },
          { key: 'resources', label: '资源监控', children: <ResourcesTab /> },
          { key: 'redis', label: '缓存管理', children: <RedisTab /> },
          { key: 'tasks', label: '任务清单', children: <TasksTab /> },
          { key: 'api', label: 'API 管理', children: <ApiTab /> },
          { key: 'logs', label: '日志管理', children: <LogsTab /> },
          { key: 'db', label: '数据库', children: <DbTab /> },
        ]}
      />
    </PageContainer>
  )
}
