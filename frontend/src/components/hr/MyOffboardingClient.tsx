'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  List,
  Popconfirm,
  Row,
  Skeleton,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { fetchOffboardingFlowDetail, fetchOffboardingFlows } from '@/lib/api/client/hr'
import { isPermissionDeniedError } from '@/lib/api/errors'
import {
  MOCK_SCENARIO_OPTIONS,
  isOffboardingMockEnabled,
  mockFlowDetail,
  mockGetScenario,
  mockResubmitFlow,
  mockSelfFlows,
  mockSetScenario,
  mockSignClearance,
  mockWithdrawFlow,
  type MockScenarioKey,
} from '@/lib/hr/offboardingMock'
import { usePermission } from '@/hooks/usePermission'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import { updateOffboardingClearance } from '@/actions/hr'
import type { OffboardingClearanceItem, OffboardingFlowSummary } from '@/types/hr'
import OffboardingApplyDrawer from './OffboardingApplyDrawer'
import OffboardingDemoBar from './OffboardingDemoBar'
import OffboardingNodeTimeline from './OffboardingNodeTimeline'
import OffboardingStatusChain from './OffboardingStatusChain'

const APPROVAL_GUIDE = [
  { seq: 1, node: '员工发起申请', detail: '填写离职类别、原因、预计最后工作日，上传辞职申请书', limit: '提前 30 天 / 试用期 3 天' },
  { seq: 2, node: '部门负责人', detail: '确认真实性、交接安排与接替人', limit: '24 小时' },
  { seq: 3, node: '分管领导', detail: '评估业务影响，确认补人需求', limit: '24 小时' },
  { seq: 4, node: '安全环保部', detail: '是否接触职业危害、是否需离岗体检', limit: '24 小时（体检另计）' },
  { seq: 5, node: '员工确认', detail: '核对申请信息并在线签字', limit: '24 小时' },
  { seq: 6, node: '人事行政部', detail: '复核人员信息、核算最后工作日与社保公积金终止月份', limit: '24 小时' },
  { seq: 7, node: '总经理', detail: '仅主管级及以上适用，其他层级自动跳过', limit: '按管理要求' },
]

interface MyAction {
  key: string
  title: string
  description: string
  kind: 'clearance' | 'approval'
  disabled?: boolean
  disabledReason?: string
  item?: OffboardingClearanceItem
}

function formatTime(value?: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN') : '—'
}

function formatHours(value?: number | null): string {
  if (value === null || value === undefined) return '—'
  return value < 24 ? `${value.toFixed(1)} 小时` : `${(value / 24).toFixed(1)} 天`
}

export default function MyOffboardingClient() {
  const router = useRouter()
  const { message } = App.useApp()
  const queryClient = useQueryClient()
  const { user, loading: userLoading } = usePermission()
  const access = useOffboardingAccess()
  const mockEnabled = isOffboardingMockEnabled()
  const [applyOpen, setApplyOpen] = useState(false)
  const [signing, setSigning] = useState<string | null>(null)
  const [scenario, setScenario] = useState<MockScenarioKey>(() =>
    mockEnabled ? mockGetScenario() : 'approving',
  )

  const {
    data: flowData,
    isFetching: flowFetching,
    error: flowError,
    refetch: refetchFlows,
  } = useQuery({
    queryKey: ['hr-my-offboarding', user?.name, mockEnabled, scenario],
    queryFn: async () => {
      if (mockEnabled && user?.name) return mockSelfFlows(user.name)
      return fetchOffboardingFlows({ keyword: user?.name ?? '', page: 1, page_size: 20 })
    },
    enabled: !!user?.name,
    retry: false,
    staleTime: 0,
    refetchInterval: mockEnabled ? false : 60_000,
  })

  const flows = flowData?.items ?? []
  const currentFlow: OffboardingFlowSummary | null = flows[0] ?? null

  const {
    data: detail,
    isFetching: detailFetching,
    error: detailError,
  } = useQuery({
    queryKey: ['hr-my-offboarding-detail', currentFlow?.id, mockEnabled],
    queryFn: async () => {
      if (!currentFlow) return null
      if (mockEnabled) return mockFlowDetail(currentFlow.id)
      return fetchOffboardingFlowDetail(currentFlow.id)
    },
    enabled: !!currentFlow && (mockEnabled || access.canReadFlows),
    retry: false,
    staleTime: 0,
  })

  const flowForbidden = isPermissionDeniedError(flowError)
  const detailForbidden = isPermissionDeniedError(detailError)

  const myActions = useMemo<MyAction[]>(() => {
    if (!detail) return []
    const actions: MyAction[] = []
    const clearance = [...detail.clearance_items].sort((a, b) => a.seq - b.seq)

    clearance
      .filter((item) => item.can_operate && !item.signed)
      .forEach((item) => {
        const previous = clearance.find((row) => row.seq === item.seq - 1)
        const blocked = !!previous && !previous.signed
        actions.push({
          key: `clearance-${item.id}`,
          title: `清退签字：${item.node_name}`,
          description: blocked
            ? `等待上一节点「${previous?.node_name ?? '—'}」完成`
            : '请核对物品与账号状态后签字，签字后自动进入下一节点',
          kind: 'clearance',
          disabled: blocked,
          disabledReason: blocked ? `未签字不得进入下一节点，请等待「${previous?.node_name ?? '—'}」` : undefined,
          item,
        })
      })

    detail.nodes
      .filter((node) => node.status === 'active' && node.owner_name && node.owner_name === user?.name)
      .forEach((node) => {
        actions.push({
          key: `node-${node.round}-${node.seq}`,
          title: `待我审批：${node.node_name}`,
          description: '审批在飞书侧完成，平台展示同步结果',
          kind: 'approval',
          disabled: true,
          disabledReason: '审批请前往飞书办理',
        })
      })

    return actions
  }, [detail, user?.name])

  const blocking = useMemo(() => {
    if (!detail) return null
    const clearance = [...detail.clearance_items].sort((a, b) => a.seq - b.seq)
    const blocked = clearance.find((item) => {
      if (item.signed) return false
      const previous = clearance.find((row) => row.seq === item.seq - 1)
      return !!previous && !previous.signed
    })
    if (!blocked) return null
    return { blocked, previous: clearance.find((row) => row.seq === blocked.seq - 1) }
  }, [detail])

  const canSeeDetail = mockEnabled || access.canReadFlows

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['hr-my-offboarding'] })
    await queryClient.invalidateQueries({ queryKey: ['hr-my-offboarding-detail'] })
    await refetchFlows()
  }

  const handleScenarioChange = (value: MockScenarioKey) => {
    mockSetScenario(value)
    setScenario(value)
    void refreshAll()
    message.success(`已切换到「${MOCK_SCENARIO_OPTIONS.find((item) => item.value === value)?.label ?? value}」演示场景`)
  }

  const handleSign = async (item: OffboardingClearanceItem) => {
    if (mockEnabled) {
      const result = mockSignClearance(currentFlow?.id ?? '', item.id)
      if (!result.ok) {
        message.warning(result.reason ?? '暂不可签字')
        return
      }
      message.success('已签字，流程进入下一节点')
      await refreshAll()
      return
    }
    setSigning(item.id)
    try {
      await updateOffboardingClearance(item.id, { action: 'sign', sign_method: 'online' })
      message.success('已签字，流程进入下一节点')
      await refreshAll()
    } catch (error) {
      message.error(error instanceof Error ? error.message : '签字失败')
    } finally {
      setSigning(null)
    }
  }

  const handleWithdraw = async () => {
    if (!currentFlow) return
    if (mockEnabled) {
      if (mockWithdrawFlow(currentFlow.id)) {
        message.success('已撤回：不生成台账记录，历史申请仍可查询')
        await refreshAll()
      } else {
        message.warning('当前状态不可撤回')
      }
      return
    }
    message.info('撤回接口接入后可用')
  }

  const handleResubmit = async () => {
    if (!currentFlow) return
    if (mockEnabled) {
      if (mockResubmitFlow(currentFlow.id)) {
        message.success('已重新提交：保留第 1 轮驳回痕迹，从部门负责人节点继续审批')
        await refreshAll()
      } else {
        message.warning('当前状态不可重新提交')
      }
      return
    }
    message.info('重新提交接口接入后可用')
  }

  const historyColumns: ColumnsType<OffboardingFlowSummary> = [
    { title: '流程号', dataIndex: 'flow_no', width: 140 },
    { title: '离职类别', dataIndex: 'leave_category', width: 110 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: string, row) => (
        <Tag color={value === 'closed' ? 'green' : value === 'withdrawn' || value === 'rejected' ? 'red' : 'blue'}>
          {row.status_label}
        </Tag>
      ),
    },
    { title: '最后工作日', dataIndex: 'leave_date', width: 120, render: (value?: string | null) => value ?? '—' },
    {
      title: '发起时间',
      dataIndex: 'created_at',
      width: 170,
      render: (value?: string | null) => formatTime(value),
    },
    ...(canSeeDetail
      ? [
          {
            title: '操作',
            key: 'action',
            width: 90,
            render: (_: unknown, row: OffboardingFlowSummary) => (
              <Button type="link" size="small" onClick={() => router.push(`/hr/offboarding/flows/${row.id}`)}>
                查看
              </Button>
            ),
          },
        ]
      : []),
  ]

  if (userLoading || access.loading) {
    return (
      <div className="space-y-4">
        <Skeleton active paragraph={{ rows: 3 }} />
        <Skeleton active paragraph={{ rows: 5 }} />
      </div>
    )
  }

  const status = currentFlow?.status ?? ''
  const canWithdraw = status === 'approving'
  const canResubmit = status === 'rejected'

  return (
    <div className="space-y-4">
      {mockEnabled ? <OffboardingDemoBar value={scenario} onChange={handleScenarioChange} /> : null}

      <Card
        title={
          <Space wrap>
            <span>离职申请</span>
            {currentFlow && ['draft', 'approving', 'handover_pending', 'clearance_in_progress', 'closing'].includes(status) ? (
              <Tag color="processing">有在办流程</Tag>
            ) : null}
          </Space>
        }
        extra={
          <Tooltip
            title={
              !mockEnabled && currentFlow && ['draft', 'approving', 'handover_pending', 'clearance_in_progress', 'closing'].includes(status)
                ? '已有在办流程，办结后可再次发起'
                : undefined
            }
          >
            <Button
              type="primary"
              disabled={
                !mockEnabled &&
                Boolean(
                  currentFlow &&
                    ['draft', 'approving', 'handover_pending', 'clearance_in_progress', 'closing'].includes(status),
                )
              }
              onClick={() => setApplyOpen(true)}
            >
              发起离职申请
            </Button>
          </Tooltip>
        }
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <div className="text-xs text-gray-500">提前期要求</div>
            <div className="text-sm">转正员工 30 天 / 试用期员工 3 天</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">审批节点</div>
            <div className="text-sm">部门负责人 → 分管领导 → 安环部 → 员工确认 → 人事行政部</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">主管级及以上</div>
            <div className="text-sm">增加总经理审批，其他层级自动跳过</div>
          </div>
        </div>
        <div className="mt-3 text-xs text-gray-500">
          被动离职、合同到期不续签仍走纸质流程，仅登记结果进台账，不在平台发起。
        </div>
      </Card>

      {flowForbidden ? (
        <Alert
          type="info"
          showIcon
          message="暂无权限查看离职流程明细"
          description="当前账号没有离职流程查看权限，请联系人事行政部了解进度；下方仍可发起离职申请。"
        />
      ) : null}

      {currentFlow ? (
        <>
          <Card
            title={
              <Space wrap>
                <span>我的离职进度</span>
                <Tag color="blue">{currentFlow.flow_no}</Tag>
                {currentFlow.is_stuck ? <Tag color="red">卡点</Tag> : null}
                {currentFlow.is_overdue && !currentFlow.is_stuck ? <Tag color="orange">超时</Tag> : null}
              </Space>
            }
            extra={
              <Space wrap>
                {canWithdraw ? (
                  <Popconfirm
                    title="撤回后流程终止，不生成台账记录"
                    description="历史申请仍可查询。确认撤回？"
                    okText="确认撤回"
                    cancelText="取消"
                    onConfirm={handleWithdraw}
                  >
                    <Button danger size="small">
                      撤回申请
                    </Button>
                  </Popconfirm>
                ) : null}
                {canResubmit ? (
                  <Popconfirm
                    title="重新提交后从部门负责人节点继续审批"
                    description="第 1 轮驳回修改痕迹会保留。确认重新提交？"
                    okText="重新提交"
                    cancelText="取消"
                    onConfirm={handleResubmit}
                  >
                    <Button type="primary" size="small">
                      重新提交
                    </Button>
                  </Popconfirm>
                ) : null}
              </Space>
            }
            loading={flowFetching && !flowData}
          >
            <OffboardingStatusChain status={status} statusLabel={currentFlow.status_label} />
            <Descriptions className="mt-4" size="small" column={{ xs: 1, md: 3 }} bordered>
              <Descriptions.Item label="当前节点">{currentFlow.current_node_name ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="进入时间">{formatTime(currentFlow.current_node_entered_at)}</Descriptions.Item>
              <Descriptions.Item label="停留时长">{formatHours(currentFlow.elapsed_hours)}</Descriptions.Item>
              <Descriptions.Item label="下一责任人">
                {currentFlow.next_owner_names?.length ? currentFlow.next_owner_names.join('、') : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="预计最后工作日">{currentFlow.leave_date ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="流程号">{currentFlow.flow_no}</Descriptions.Item>
              <Descriptions.Item label="数据来源">
                <Tag color="blue">飞书同步</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="最后同步">{formatTime(currentFlow.last_synced_at)}</Descriptions.Item>
              <Descriptions.Item label="演示场景">
                {mockEnabled ? (MOCK_SCENARIO_OPTIONS.find((item) => item.value === scenario)?.label ?? '—') : '—'}
              </Descriptions.Item>
            </Descriptions>
            <div className="mt-2 text-xs text-gray-500">
              当前按姓名匹配本人流程，属临时方案；后端提供 mine 参数后切换为按账号绑定。
            </div>
          </Card>

          {status === 'withdrawn' ? (
            <Alert
              type="info"
              showIcon
              message="该申请已撤回"
              description="撤回不生成台账记录，历史申请仍可在下方查询；如需再次离职请重新发起。"
            />
          ) : null}

          {status === 'rejected' ? (
            <Alert
              type="error"
              showIcon
              message="申请被部门负责人驳回"
              description="修改后点击「重新提交」，审批链从第 2 个节点（部门负责人）继续，第 1 轮驳回痕迹保留。"
            />
          ) : null}

          {blocking ? (
            <Alert
              type="warning"
              showIcon
              message={`清退串行阻断：第 ${blocking.blocked.seq} 节点「${blocking.blocked.node_name}」暂不可提交`}
              description={`请等待第 ${blocking.previous?.seq} 节点「${blocking.previous?.node_name}」完成签字后再操作。`}
            />
          ) : null}

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={14}>
              <Card
                title="流程节点进度"
                loading={detailFetching && !detail}
                extra={<span className="text-xs text-gray-500">数据来自飞书同步</span>}
              >
                {!canSeeDetail ? (
                  <Empty description="节点明细需人事授权查看，可联系人事行政部了解进度" />
                ) : detailForbidden ? (
                  <Alert
                    type="info"
                    showIcon
                    message="暂无权限查看离职流程明细"
                    description="当前账号没有离职流程查看权限，请联系人事行政部。"
                  />
                ) : detail ? (
                  <OffboardingNodeTimeline nodes={detail.nodes} />
                ) : (
                  <Empty description="暂无节点数据（等待飞书同步）" />
                )}
              </Card>
            </Col>
            <Col xs={24} lg={10}>
              <Card title={`待我办理（${myActions.length}）`} loading={detailFetching && !detail}>
                {!canSeeDetail ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="需人事授权后查看待办" />
                ) : myActions.length ? (
                  <List
                    dataSource={myActions}
                    renderItem={(action) => (
                      <List.Item
                        actions={
                          action.kind === 'clearance'
                            ? [
                                <Tooltip key="sign" title={action.disabledReason}>
                                  <Button
                                    size="small"
                                    type="primary"
                                    disabled={action.disabled}
                                    loading={signing === action.item?.id}
                                    onClick={() => action.item && handleSign(action.item)}
                                  >
                                    签字
                                  </Button>
                                </Tooltip>,
                              ]
                            : [
                                <Button
                                  key="feishu"
                                  size="small"
                                  onClick={() => message.info('审批请在飞书办理，平台只展示同步结果')}
                                >
                                  去飞书
                                </Button>,
                              ]
                        }
                      >
                        <List.Item.Meta
                          title={
                            <Space wrap>
                              <span>{action.title}</span>
                              {action.disabled && action.kind === 'clearance' ? <Tag>等待前序</Tag> : null}
                            </Space>
                          }
                          description={<span className="text-xs">{action.description}</span>}
                        />
                      </List.Item>
                    )}
                  />
                ) : (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前没有需要你办理的事项" />
                )}
              </Card>
            </Col>
          </Row>
        </>
      ) : flowForbidden ? null : (
        <Card>
          <Empty description={flowFetching ? '正在查询你的离职流程…' : '暂无离职流程'}>
            <Button type="primary" onClick={() => setApplyOpen(true)}>
              发起离职申请
            </Button>
          </Empty>
        </Card>
      )}

      <Card title="审批与清退流程说明">
        <Table
          rowKey="seq"
          size="small"
          pagination={false}
          dataSource={APPROVAL_GUIDE}
          columns={[
            { title: '序', dataIndex: 'seq', width: 50 },
            { title: '节点', dataIndex: 'node', width: 130 },
            { title: '审什么', dataIndex: 'detail' },
            { title: '时限', dataIndex: 'limit', width: 190 },
          ]}
        />
        <div className="mt-3 text-xs text-gray-500">
          物资清退按序串行：部门负责人 → 部门考勤员 → 网络管理员 → 宿舍管理员 → 培训主管 → 财务 → 薪酬主管 →
          招聘主管 → 员工或委托人 → 人事行政部；未签字不能进入下一节点。
        </div>
      </Card>

      <Card title="我的申请记录">
        {flows.length ? (
          <Table<OffboardingFlowSummary>
            rowKey="id"
            size="middle"
            loading={flowFetching}
            pagination={false}
            scroll={{ x: 760 }}
            columns={historyColumns}
            dataSource={flows}
          />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={flowForbidden ? '暂无权限查看申请记录' : '暂无记录'} />
        )}
      </Card>

      <OffboardingApplyDrawer
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        applicant={{
          name: user?.name ?? '—',
          employeeNo: user?.employee_no ?? null,
          department: user?.department ?? null,
          position: user?.position ?? null,
        }}
      />
    </div>
  )
}