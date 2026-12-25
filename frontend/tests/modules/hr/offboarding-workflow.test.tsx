import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OffboardingFlowsPage from '@/app/(dashboard)/hr/offboarding/flows/page'
import OffboardingFlowDetailPage from '@/app/(dashboard)/hr/offboarding/flows/[id]/page'
import OffboardingBoardPage from '@/app/(dashboard)/hr/offboarding/board/page'
import OffboardingReconciliationPage from '@/app/(dashboard)/hr/offboarding/reconciliation/page'
import OffboardingTodosPage from '@/app/(dashboard)/hr/offboarding/todos/page'
import MyOffboardingPage from '@/app/(dashboard)/hr/offboarding/my/page'
import MyOffboardingFlowDetailPage from '@/app/(dashboard)/hr/offboarding/my/[id]/page'
import { fetchOffboardingFlowsAction } from '@/actions/hr'
import { server } from '../../mocks/server'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import {
  buildOffboardingBoard,
  buildOffboardingFlowDetail,
  buildOffboardingFlowSummary,
  buildOffboardingReconciliationItem,
  buildOffboardingTodos,
  createOffboardingHandlers,
} from '../../mocks/handlers/hr'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

const ALL_OFFBOARDING_PERMS = [
  'hr:departure-records:read',
  'hr:offboarding:read',
  'hr:offboarding:manage',
  'hr:offboarding:clearance',
  'hr:offboarding:certificate',
  'hr:offboarding:action',
  'hr:offboarding:self',
]

describe('hr 离职流程接入平台数据接线（TC-01 ~ TC-12）', () => {
  it('OffboardingFlowsPage (/hr/offboarding/flows)：列表渲染、空态与 500 错误抛错', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, { permissions: ALL_OFFBOARDING_PERMS }),
      ...createOffboardingHandlers(recorder, {
        flows: [
          buildOffboardingFlowSummary({
            id: 'flow-list-1',
            flow_no: 'LZ-20261224-0008',
            name: '张流程',
            status: 'clearance_in_progress',
            current_node_name: '清退：网络管理员',
            is_stuck: true,
            stuck_workdays: 3,
          }),
        ],
        flowsTotal: 1,
      }),
    )

    const ui = await OffboardingFlowsPage()
    expect(recorder.byPath('/api/v1/hr/offboarding/flows')).toHaveLength(1)

    const { unmount } = renderWithProviders(ui)
    expect(await screen.findByText('LZ-20261224-0008')).toBeInTheDocument()
    expect(screen.getByText('张流程')).toBeInTheDocument()
    expect(screen.getByText('清退：网络管理员')).toBeInTheDocument()
    expect(screen.getByText('卡点 3d')).toBeInTheDocument()
    unmount()

    server.use(mockHttpError('/api/v1/hr/offboarding/flows', 500))
    await expect(fetchOffboardingFlowsAction({ page: 1, page_size: 20 })).rejects.toThrow()
  })

  it('OffboardingFlowDetailPage (/hr/offboarding/flows/[id])：冻结组织、驳回历史、清退账号停用、缺项与证明版本', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, { permissions: ALL_OFFBOARDING_PERMS }),
      ...createOffboardingHandlers(recorder, {
        flowDetail: buildOffboardingFlowDetail({
          id: 'flow-det-1',
          flow_no: 'LZ-20261224-0099',
          name: '李详情',
          status: 'closing',
          department_changed_since_submit: true,
          missing_fields: ['身份证号'],
          previous_rejected_rounds: [
            {
              flow_id: 'flow-old-1',
              flow_no: 'LZ-20261201-0002',
              status: 'rejected',
              submitted_at: '2026-12-01T02:00:00Z',
              nodes: [],
            },
          ],
          clearance_items: [
            {
              id: 'cl-3',
              flow_id: 'flow-det-1',
              seq: 3,
              node_code: 'network_admin',
              node_name: '网络管理员',
              status: 'active',
              signed: false,
              supports_account_disable: true,
              account_disabled: false,
              account_disable_records: [
                { system: '门禁', disabled: true, auto_disabled: false },
                { system: 'ERP', disabled: false, auto_disabled: false },
              ],
            },
          ],
          certificates: [
            {
              id: 'cert-1',
              flow_id: 'flow-det-1',
              version: 1,
              certificate_no: 'LZ-2026-0099-V1',
              is_current: true,
              storage_backend: 'local',
              object_key: 'offboarding/certificates/LZ-20261224-0099-v1.docx',
              file_name: '离职证明-李详情-v1.docx',
              generated_at: '2026-12-24T08:00:00Z',
            },
          ],
        }),
      }),
    )

    const ui = await OffboardingFlowDetailPage({ params: Promise.resolve({ id: 'flow-det-1' }) })
    renderWithProviders(ui)

    expect(await screen.findByText(/审批链取自提交时组织关系（员工提交后发生部门调动）/)).toBeInTheDocument()
    expect(screen.getByText(/办结前需补录以下信息：身份证号/)).toBeInTheDocument()
    expect(screen.getByText('LZ-20261201-0002')).toBeInTheDocument()
    expect(screen.getByText('3. 网络管理员')).toBeInTheDocument()
    expect(screen.getByText('ERP')).toBeInTheDocument()
    expect(screen.getByText('V1 · LZ-2026-0099-V1')).toBeInTheDocument()
    // 当前阶段详情页只读：不出现任何编辑入口
    for (const label of [
      '确认办结',
      '归档',
      '标记完成',
      '生成离职证明',
      '重开新版本',
      '作废',
      '保存补录信息',
      '签字确认',
      '改责任人',
      '退回',
      '手动催办',
    ]) {
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument()
    }
    expect(screen.getByText('共 1 个清退节点，按顺序串行签字。')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /返回列表/ })).toHaveAttribute('href', '/hr/offboarding/flows')
  })

  it('OffboardingBoardPage (/hr/offboarding/board)：统计指标渲染与部门下钻请求', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, { permissions: ALL_OFFBOARDING_PERMS }),
      ...createOffboardingHandlers(recorder, {
        board: buildOffboardingBoard({
          stats: {
            in_progress_count: 5,
            stuck_count: 2,
            approving_count: 2,
            clearance_count: 2,
            closing_count: 1,
            threshold_workdays: 2,
          },
          by_department: [
            { department_level1: '生产部', in_progress_count: 3, stuck_count: 1 },
            { department_level1: '质量部', in_progress_count: 2, stuck_count: 1 },
          ],
        }),
      }),
    )

    const ui = await OffboardingBoardPage()
    renderWithProviders(ui)

    expect(await screen.findByRole('heading', { name: '离职卡点看板' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '质量部（1/2）' }))
    await waitFor(() => {
      const drillReqs = recorder
        .byPath('/api/v1/hr/offboarding/board')
        .filter((r) => r.searchParams.get('department_level1') === '质量部')
      expect(drillReqs.length).toBeGreaterThanOrEqual(1)
    })
  })

  it('OffboardingReconciliationPage (/hr/offboarding/reconciliation)：异常列表与一键补建入口', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, { permissions: ALL_OFFBOARDING_PERMS }),
      ...createOffboardingHandlers(recorder, {
        reconciliation: [buildOffboardingReconciliationItem({ applicant_name: '郑漏单' })],
        reconciliationTotal: 1,
      }),
    )

    const ui = await OffboardingReconciliationPage()
    renderWithProviders(ui)

    expect(await screen.findByText('MISS-2026-001')).toBeInTheDocument()
    expect(screen.getByText('郑漏单')).toBeInTheDocument()
    expect(screen.getByText('平台漏单')).toBeInTheDocument()
  })

  it('OffboardingTodosPage (/hr/offboarding/todos) 与 MyOffboardingPage (/hr/offboarding/my)：分组待办与员工自助列表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, { permissions: ALL_OFFBOARDING_PERMS }),
      ...createOffboardingHandlers(recorder, {
        todos: buildOffboardingTodos({ total: 1 }),
        myFlows: [buildOffboardingFlowSummary({ flow_no: 'LZ-MY-0001', status: 'withdrawn' })],
        myFlowsTotal: 1,
      }),
    )

    const todosUi = await OffboardingTodosPage()
    const { unmount } = renderWithProviders(todosUi)
    expect(await screen.findByText('当前待办共 1 项')).toBeInTheDocument()
    expect(screen.getByText('LZ-20261224-0001')).toBeInTheDocument()
    unmount()

    const myUi = await MyOffboardingPage()
    renderWithProviders(myUi)
    expect(await screen.findByText('LZ-MY-0001')).toBeInTheDocument()
    expect(screen.getByText('已撤回')).toBeInTheDocument()
    expect(screen.queryByText('新建预填草稿')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /发起离职审批/ })).toHaveAttribute(
      'href',
      'https://applink.feishu.cn/T9cuIFHV1wwq',
    )
    expect(screen.getByRole('link', { name: /查看节点/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/hr/offboarding/my/'),
    )
    expect(recorder.byPath('/api/v1/hr/offboarding/apply-link')).toHaveLength(1)
  })

  it('MyOffboardingFlowDetailPage (/hr/offboarding/my/[id])：本人离职流程节点只读展示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, { permissions: ['hr:offboarding:self'], isSuperuser: false }),
      ...createOffboardingHandlers(recorder, {
        flowDetail: buildOffboardingFlowDetail({
          id: 'flow-my-1',
          flow_no: 'LZ-MY-0001',
          current_node_name: '部门负责人审批',
          nodes: [
            {
              id: 'node-1',
              flow_id: 'flow-my-1',
              seq: 1,
              node_code: 'dept_leader',
              node_name: '部门负责人审批',
              node_type: 'approval',
              round: 1,
              status: 'active',
              owner_name: '王经理',
              entered_at: '2026-12-24T02:00:00Z',
              is_overdue: false,
            },
          ],
        }),
      }),
    )

    const ui = await MyOffboardingFlowDetailPage({ params: Promise.resolve({ id: 'flow-my-1' }) })
    renderWithProviders(ui)
    expect(await screen.findByText('我的离职流程')).toBeInTheDocument()
    expect(screen.getByText(/R1-1 部门负责人审批/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /返回列表/ })).toHaveAttribute('href', '/hr/offboarding/my')
    expect(recorder.byPath('/api/v1/hr/offboarding/my-flows/flow-my-1').length).toBeGreaterThanOrEqual(1)
  })

  it('仅持员工自助权限：我的离职可进入，管理页渲染无权限边界', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, { permissions: ['hr:offboarding:self'], isSuperuser: false }),
      ...createOffboardingHandlers(recorder),
    )

    const myUi = await MyOffboardingPage()
    const { unmount } = renderWithProviders(myUi)
    expect(await screen.findByText('发起离职审批')).toBeInTheDocument()
    unmount()

    const flowsUi = await OffboardingFlowsPage()
    renderWithProviders(flowsUi)
    expect(screen.getByText(/访问离职流程需要/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/offboarding/flows')).toHaveLength(0)
  })
})
