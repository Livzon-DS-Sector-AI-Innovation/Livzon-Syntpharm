'use client'
import { PageHeader } from '@/components/ui'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useState,
  useEffect,
  useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import {App,
  Tabs,
  Button,
  Collapse,
  InputNumber,
  Space,
} from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import {
  Equipment, FailureCode, WorkOrder, WorkOrderStatistics, CalibrationPlan, CalibrationRecord,
  MaintenancePlan, Maintainer,
} from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import { queryKeys } from '@/lib/query/keys'
import {
  fetchWorkOrdersClient, fetchWorkOrderStatisticsClient,
  fetchFailureCodesClient, fetchCalibrationPlansClient, fetchCalibrationRecordsClient,
  fetchMaintenancePlansClient,
  fetchEquipmentsClient,
  fetchClaimTimeoutConfigClient,
} from '@/lib/api/client/equipment'
import { updateClaimTimeoutConfig } from '@/actions/equipment'
import { WorkOrderStatsCards } from './WorkOrderStatsCards'
import { WorkOrderTable } from './WorkOrderTable'
import { WorkOrderDrawer } from './WorkOrderDrawer'
import { WorkOrderDetailDrawer } from './WorkOrderDetailDrawer'
import { FailureCodePanel } from './FailureCodePanel'
import { FailureCodeDrawer } from './FailureCodeDrawer'
import { CalibrationPlanTable } from './CalibrationPlanTable'
import { CalibrationPlanDrawer } from './CalibrationPlanDrawer'
import { CalibrationRecordTable } from './CalibrationRecordTable'
import { CalibrationRecordDrawer } from './CalibrationRecordDrawer'
import { MaintenancePlanTable } from './MaintenancePlanTable'
import { MaintenancePlanDrawer } from './MaintenancePlanDrawer'
import { InspectionCompleteDrawer } from './InspectionCompleteDrawer'

const DEFAULT_CLAIM_TIMEOUT = { emergency: 15, high: 30, medium: 60, low: 120 }

interface MaintenancePageProps {
  initialEquipments: Equipment[]
  initialWorkOrders: WorkOrder[]
  initialWorkOrderTotal: number
  initialWorkOrderStatistics: WorkOrderStatistics
  initialFailureCodes: Record<'symptoms' | 'causes' | 'actions', FailureCode[]>
  initialCalibrationPlans: CalibrationPlan[]
  initialCalibrationPlanTotal: number
  initialCalibrationRecords: CalibrationRecord[]
  initialCalibrationRecordTotal: number
  initialMaintenancePlans: MaintenancePlan[]
  initialMaintenancePlanTotal: number
  initialMaintainers?: Maintainer[]
}

export function MaintenancePage({
  initialEquipments,
  initialWorkOrders, initialWorkOrderTotal, initialWorkOrderStatistics,
  initialFailureCodes,
  initialCalibrationPlans, initialCalibrationPlanTotal,
  initialCalibrationRecords, initialCalibrationRecordTotal,
  initialMaintenancePlans, initialMaintenancePlanTotal,
  initialMaintainers = [],
}: MaintenancePageProps) {
  const {
    maintenanceTab, setMaintenanceTab,
    workOrderStatusFilter, workOrderPriorityFilter, workOrderTypeFilter,
    workOrderPage, workOrderPageSize, workOrderStatistics,
    setWorkOrders, setWorkOrderTotal, setWorkOrderStatistics, setWorkOrderLoading,
    setFailureCodes,
    setCalibrationPlans, setCalibrationPlanTotal, setCalibrationPlanLoading,
    calibrationPlanStatusFilter, calibrationPlanPage, calibrationPlanPageSize,
    calibrationPlans,
    setCalibrationRecords, setCalibrationRecordTotal, setCalibrationRecordLoading,
    calibrationRecordPage, calibrationRecordPageSize,
    setMaintenancePlans, setMaintenancePlanTotal, setMaintenancePlanLoading,
    maintenancePlanStatusFilter, maintenancePlanPage, maintenancePlanPageSize,
    openWorkOrderDrawer,
    openMaintenancePlanDrawer,
  } = useEquipmentStore()

  // 超时配置：服务端值为准，编辑态存本地草稿（不在 effect 里回灌 state）
  const claimTimeoutQuery = useQuery({
    queryKey: queryKeys.equipmentClaimTimeoutConfig,
    queryFn: fetchClaimTimeoutConfigClient,
  })
  const [claimTimeoutDraft, setClaimTimeoutDraft] = useState<typeof DEFAULT_CLAIM_TIMEOUT | null>(null)
  const claimTimeoutConfig = claimTimeoutDraft ?? claimTimeoutQuery.data ?? DEFAULT_CLAIM_TIMEOUT

  const { message: configMsg } = useAppError()

  const handleSaveConfig = async () => {
    try {
      await updateClaimTimeoutConfig(claimTimeoutConfig)
      setClaimTimeoutDraft(null)
      await claimTimeoutQuery.refetch()
      configMsg.success('超时配置保存成功')
    } catch (error: unknown) {
      configMsg.error((error instanceof Error ? error.message : null) || '保存配置失败')
    }
  }

  // 设备列表（服务端没拿到时客户端回退取数，走 React Query）
  const equipmentsQuery = useQuery({
    queryKey: queryKeys.equipmentList({ page: 1, page_size: 200 }),
    queryFn: () => fetchEquipmentsClient({ page: 1, page_size: 200 }),
    enabled: initialEquipments.length === 0,
  })
  const equipments: Equipment[] = equipmentsQuery.data?.items ?? initialEquipments

  // 初始化 store：服务端下发的首屏数据在渲染期无法写入外部 store，
  // 只能用 effect 同步一次；这是 store 分发架构的一部分，不是「effect 取数」。
  useEffect(() => {
    setWorkOrders(initialWorkOrders)
    setWorkOrderTotal(initialWorkOrderTotal)
    setWorkOrderStatistics(initialWorkOrderStatistics)
    setFailureCodes('symptoms', initialFailureCodes.symptoms)
    setFailureCodes('causes', initialFailureCodes.causes)
    setFailureCodes('actions', initialFailureCodes.actions)
    setCalibrationPlans(initialCalibrationPlans)
    setCalibrationPlanTotal(initialCalibrationPlanTotal)
    setCalibrationRecords(initialCalibrationRecords)
    setCalibrationRecordTotal(initialCalibrationRecordTotal)
    setMaintenancePlans(initialMaintenancePlans)
    setMaintenancePlanTotal(initialMaintenancePlanTotal)
  }, [
    initialWorkOrders, initialWorkOrderTotal, initialWorkOrderStatistics,
    initialFailureCodes, initialCalibrationPlans, initialCalibrationPlanTotal,
    initialCalibrationRecords, initialCalibrationRecordTotal,
    initialMaintenancePlans, initialMaintenancePlanTotal,
    setWorkOrders, setWorkOrderTotal, setWorkOrderStatistics,
    setFailureCodes, setCalibrationPlans, setCalibrationPlanTotal,
    setCalibrationRecords, setCalibrationRecordTotal,
    setMaintenancePlans, setMaintenancePlanTotal,
  ])

  // ── 列表取数统一走 React Query；结果同步进 store（store 是多个子组件共享的外部状态） ──
  const workOrdersQuery = useQuery({
    queryKey: queryKeys.equipmentWorkOrders({
      status: workOrderStatusFilter,
      priority: workOrderPriorityFilter,
      order_type: workOrderTypeFilter,
      page: workOrderPage,
      page_size: workOrderPageSize,
    }),
    queryFn: async () => {
      const [ordersRes, stats] = await Promise.all([
        fetchWorkOrdersClient({
          status: workOrderStatusFilter || undefined,
          priority: workOrderPriorityFilter || undefined,
          order_type: workOrderTypeFilter || undefined,
          page: workOrderPage,
          page_size: workOrderPageSize,
        }),
        fetchWorkOrderStatisticsClient(),
      ])
      return { items: ordersRes.items, total: ordersRes.total, stats }
    },
    enabled: maintenanceTab === 'work-orders',
    refetchOnMount: 'always',
  })

  const calibrationPlansQuery = useQuery({
    queryKey: queryKeys.equipmentCalibrationPlans({
      status: calibrationPlanStatusFilter,
      page: calibrationPlanPage,
      page_size: calibrationPlanPageSize,
    }),
    queryFn: () =>
      fetchCalibrationPlansClient({
        status: calibrationPlanStatusFilter || undefined,
        page: calibrationPlanPage,
        page_size: calibrationPlanPageSize,
      }),
    enabled: maintenanceTab === 'calibration',
    refetchOnMount: 'always',
  })

  const calibrationRecordsQuery = useQuery({
    queryKey: queryKeys.equipmentCalibrationRecords({
      page: calibrationRecordPage,
      page_size: calibrationRecordPageSize,
    }),
    queryFn: () =>
      fetchCalibrationRecordsClient({
        page: calibrationRecordPage,
        page_size: calibrationRecordPageSize,
      }),
    enabled: maintenanceTab === 'calibration',
    refetchOnMount: 'always',
  })

  const maintenancePlansQuery = useQuery({
    queryKey: queryKeys.equipmentMaintenancePlans({
      status: maintenancePlanStatusFilter,
      page: maintenancePlanPage,
      page_size: maintenancePlanPageSize,
    }),
    queryFn: () =>
      fetchMaintenancePlansClient({
        status: maintenancePlanStatusFilter || undefined,
        page: maintenancePlanPage,
        page_size: maintenancePlanPageSize,
      }),
    enabled: maintenanceTab === 'maintenance-plans',
    refetchOnMount: 'always',
  })

  useEffect(() => {
    const payload = workOrdersQuery.data
    if (!payload) return
    setWorkOrders(payload.items)
    setWorkOrderTotal(payload.total)
    setWorkOrderStatistics(payload.stats)
  }, [workOrdersQuery.data, setWorkOrders, setWorkOrderTotal, setWorkOrderStatistics])

  useEffect(() => {
    setWorkOrderLoading(workOrdersQuery.isFetching)
  }, [workOrdersQuery.isFetching, setWorkOrderLoading])

  useEffect(() => {
    const payload = calibrationPlansQuery.data
    if (!payload) return
    setCalibrationPlans(payload.items)
    setCalibrationPlanTotal(payload.total)
  }, [calibrationPlansQuery.data, setCalibrationPlans, setCalibrationPlanTotal])

  useEffect(() => {
    setCalibrationPlanLoading(calibrationPlansQuery.isFetching)
  }, [calibrationPlansQuery.isFetching, setCalibrationPlanLoading])

  useEffect(() => {
    const payload = calibrationRecordsQuery.data
    if (!payload) return
    setCalibrationRecords(payload.items)
    setCalibrationRecordTotal(payload.total)
  }, [calibrationRecordsQuery.data, setCalibrationRecords, setCalibrationRecordTotal])

  useEffect(() => {
    setCalibrationRecordLoading(calibrationRecordsQuery.isFetching)
  }, [calibrationRecordsQuery.isFetching, setCalibrationRecordLoading])

  useEffect(() => {
    const payload = maintenancePlansQuery.data
    if (!payload) return
    setMaintenancePlans(payload.items)
    setMaintenancePlanTotal(payload.total)
  }, [maintenancePlansQuery.data, setMaintenancePlans, setMaintenancePlanTotal])

  useEffect(() => {
    setMaintenancePlanLoading(maintenancePlansQuery.isFetching)
  }, [maintenancePlansQuery.isFetching, setMaintenancePlanLoading])

  const { refetch: refetchWorkOrders } = workOrdersQuery
  const { refetch: refetchCalibrationPlans } = calibrationPlansQuery
  const { refetch: refetchCalibrationRecords } = calibrationRecordsQuery
  const { refetch: refetchMaintenancePlans } = maintenancePlansQuery

  const fetchWorkOrderData = useCallback(() => {
    void refetchWorkOrders()
  }, [refetchWorkOrders])

  const fetchFailureCodeData = useCallback(async () => {
    try {
      const [symptoms, causes, actions] = await Promise.all([
        fetchFailureCodesClient('symptoms'),
        fetchFailureCodesClient('causes'),
        fetchFailureCodesClient('actions'),
      ])
      setFailureCodes('symptoms', symptoms)
      setFailureCodes('causes', causes)
      setFailureCodes('actions', actions)
    } catch (e) {
      console.error('获取故障代码数据失败:', e)
    }
  }, [setFailureCodes])

  const fetchCalibrationPlanData = useCallback(() => {
    void refetchCalibrationPlans()
  }, [refetchCalibrationPlans])

  const fetchCalibrationRecordData = useCallback(() => {
    void refetchCalibrationRecords()
  }, [refetchCalibrationRecords])

  const fetchMaintenancePlanData = useCallback(() => {
    void refetchMaintenancePlans()
  }, [refetchMaintenancePlans])

  const tabItems = [
    {
      key: 'work-orders',
      label: '维修工单',
      children: (
        <div>
          <WorkOrderStatsCards statistics={workOrderStatistics} />

          <Collapse
            style={{ marginTop: 16, marginBottom: 16 }}
            items={[{
              key: 'timeout-config',
              label: '抢单超时配置',
              children: (
                <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  {[
                    { key: 'emergency', label: '紧急', color: '#e03131' },
                    { key: 'high', label: '高', color: '#dd5b00' },
                    { key: 'medium', label: '中', color: 'var(--brand-primary)' },
                    { key: 'low', label: '低', color: 'var(--text-secondary)' },
                  ].map(({ key, label, color }) => (
                    <div key={key}>
                      <div style={{ marginBottom: 4, fontSize: 13, color, fontWeight: 500 }}>{label}优先级</div>
                      <Space.Compact>
                        <InputNumber
                          min={1} max={1440}
                          value={claimTimeoutConfig[key as keyof typeof claimTimeoutConfig]}
                          onChange={(v) => setClaimTimeoutDraft({ ...claimTimeoutConfig, [key]: v || 15 })}
                        />
                        <Button disabled>分钟</Button>
                      </Space.Compact>
                    </div>
                  ))}
                  <Button type="primary" onClick={handleSaveConfig}>保存配置</Button>
                </div>
              ),
            }]}
          />

          <div style={{ marginTop: 16 }}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold" style={{ fontSize: 18, color: 'var(--text-primary)', lineHeight: 1.4, margin: 0 }}>
                工单列表
              </h2>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => openWorkOrderDrawer()}>
                新建工单
              </Button>
            </div>
            <WorkOrderTable onRefresh={fetchWorkOrderData} />
          </div>
        </div>
      ),
    },
    {
      key: 'failure-codes',
      label: '故障代码',
      children: <FailureCodePanel onRefresh={fetchFailureCodeData} />,
    },
    {
      key: 'calibration',
      label: '校准管理',
      children: (
        <Tabs
          defaultActiveKey="plans"
          items={[
            { key: 'plans', label: '校准计划', children: <CalibrationPlanTable onRefresh={fetchCalibrationPlanData} onRecordRefresh={fetchCalibrationRecordData} /> },
            { key: 'records', label: '校准记录', children: <CalibrationRecordTable onRefresh={fetchCalibrationRecordData} /> },
          ]}
        />
      ),
    },
    {
      key: 'maintenance-plans',
      label: '维护计划',
      children: (
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold" style={{ fontSize: 18, color: 'var(--text-primary)', lineHeight: 1.4, margin: 0 }}>
              维护计划列表
            </h2>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openMaintenancePlanDrawer()}>
              新建维护计划
            </Button>
          </div>
          <MaintenancePlanTable onRefresh={fetchMaintenancePlanData} equipments={equipments} />
        </div>
      ),
    },
  ]

  return (
    <>
      <App>
        <PageHeader title="维护保养" subtitle="工单管理 · 故障代码 · 校准计划 · 维护计划" />
        <div className="rounded-[var(--radius-panel)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
          <Tabs activeKey={maintenanceTab} onChange={setMaintenanceTab} items={tabItems} />
        </div>

        <WorkOrderDrawer equipments={equipments} symptoms={initialFailureCodes.symptoms} onRefresh={fetchWorkOrderData} />
        <WorkOrderDetailDrawer onRefresh={fetchWorkOrderData} maintainers={initialMaintainers} />
        <FailureCodeDrawer onRefresh={fetchFailureCodeData} />
        <CalibrationPlanDrawer equipments={equipments} onRefresh={fetchCalibrationPlanData} />
        <CalibrationRecordDrawer calibrationPlans={calibrationPlans} onRefresh={fetchCalibrationRecordData} />
        <MaintenancePlanDrawer equipments={equipments} onRefresh={fetchMaintenancePlanData} />
        <InspectionCompleteDrawer onRefresh={fetchWorkOrderData} />
      </App>
    </>
  )
}
