import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import PurchaseRequestCategoryPage from '@/app/(dashboard)/procurement/request/[category]/page'
import PurchaseApprovalPage from '@/app/(dashboard)/procurement/approval/[category]/[step]/page'
import { PurchaseRequestFormClient } from '@/components/procurement/PurchaseRequestFormClient'
import { PurchaseApprovalClient } from '@/components/procurement/PurchaseApprovalClient'
import { server } from '../../mocks/server'
import {
  buildPurchaseRequest,
  createProcurementHandlers,
} from '../../mocks/handlers/procurement'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('procurement（采购申请 [category] + 采购审批 [category]/[step]）数据接线测试', () => {
  it('Function + Render Entry：request/[category]/page.tsx 透传 category 参数，无效分类触发 notFound', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createProcurementHandlers(recorder, {
        purchaseRequests: [
          buildPurchaseRequest({ id: 'pr-hw-1', category: 'hardware', request_department: '101合成车间' }),
        ],
      }),
    )

    // 合法分类：验证服务端发起带 category=hardware 的 GET 请求
    const element = await PurchaseRequestCategoryPage({
      params: Promise.resolve({ category: 'hardware' }),
    })
    expect(element).toBeTruthy()
    const call = recorder.byPath('/api/v1/procurement/purchase-requests')[0]
    expect(call.searchParams.get('category')).toBe('hardware')
    expect(call.searchParams.get('page')).toBe('1')

    // 非法分类：触发 notFound()
    await expect(
      PurchaseRequestCategoryPage({ params: Promise.resolve({ category: 'unknown-cat' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')

    // 渲染表单与历史申请列表
    renderWithProviders(
      <PurchaseRequestFormClient
        category="hardware"
        categoryLabel="五金材料"
        initialRequests={[
          buildPurchaseRequest({ id: 'pr-hw-1', category: 'hardware', request_department: '101合成车间' }),
        ]}
        initialTotal={1}
      />,
    )

    expect(screen.getByText('101合成车间')).toBeInTheDocument()
  })

  it('Function + Render Entry：approval/[category]/[step]/page.tsx 传审批角色与待审批视图，切换页签触发客户端重拉', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createProcurementHandlers(recorder, {
        purchaseRequests: [
          buildPurchaseRequest({
            id: 'pr-app-1',
            category: 'hardware',
            request_department: '设备维护组',
            status: 'pending_department_head',
          }),
        ],
      }),
    )

    // 1. 合法路由参数
    const element = await PurchaseApprovalPage({
      params: Promise.resolve({ category: 'hardware', step: 'department-head' }),
    })
    expect(element).toBeTruthy()
    const ssrCall = recorder.byPath('/api/v1/procurement/purchase-requests')[0]
    expect(ssrCall.searchParams.get('category')).toBe('hardware')
    expect(ssrCall.searchParams.get('approval_role')).toBe('department_head')
    expect(ssrCall.searchParams.get('approval_view')).toBe('pending')

    // 2. 非法步骤参数触发 notFound()
    await expect(
      PurchaseApprovalPage({
        params: Promise.resolve({ category: 'hardware', step: 'invalid-step' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND')

    // 3. 切换「审批完成」视图触发客户端 GET ?approval_view=completed 并展示返回行
    server.use(
      ...createProcurementHandlers(recorder, {
        purchaseRequests: [
          buildPurchaseRequest({
            id: 'pr-done-1',
            category: 'hardware',
            request_department: '精制包装车间',
            status: 'approved',
          }),
        ],
      }),
    )

    renderWithProviders(
      <PurchaseApprovalClient
        category="hardware"
        categoryLabel="五金材料"
        approvalRole="department_head"
        initialRequests={[
          buildPurchaseRequest({
            id: 'pr-app-1',
            request_department: '设备维护组',
            status: 'pending_department_head',
          }),
        ]}
        initialTotal={1}
      />,
    )

    expect(screen.getByText('设备维护组')).toBeInTheDocument()

    await user.click(screen.getByText('审批完成'))

    expect(await screen.findByText('精制包装车间')).toBeInTheDocument()
    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/procurement/purchase-requests')
      expect(calls.some((c) => c.searchParams.get('approval_view') === 'completed')).toBe(true)
    })
  })
})
