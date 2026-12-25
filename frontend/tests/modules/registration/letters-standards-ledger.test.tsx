import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import AuthorizationLetterPage from '@/app/(dashboard)/registration/authorization-letter/page'
import ReferenceStandardPage from '@/app/(dashboard)/registration/reference-standard/page'
import LedgerPage from '@/app/(dashboard)/registration/ledger/page'
import {
  fetchAuthorizationLetterFilterOptionsServer,
  fetchAuthorizationLettersServer,
  fetchProductsServer,
  fetchReferenceStandardsServer,
} from '@/actions/registration'
import { setTestNavigation } from '../../setup'
import { server } from '../../mocks/server'
import {
  buildAuthorizationLetter,
  buildDomesticApproval,
  buildOverseasApproval,
  buildReferenceStandard,
  createRegistrationHandlers,
} from '../../mocks/handlers/registration'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('registration/authorization-letter/page.tsx（授权书管理）数据接线测试', () => {
  it('Function Entry + RSC/Client Render Entry：服务端并发拉取列表/品种/筛选项，客户端按关键词重取', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        authorizationLetters: [
          buildAuthorizationLetter({
            id: 'letter-10',
            product_name: '注射用头孢他啶',
            registration_number: 'Y20260000777',
            preparation_unit: '国药集团致君制药有限公司',
          }),
        ],
      }),
    )

    // Function Entry
    const [lettersRes, productsRes, optionsRes] = await Promise.all([
      fetchAuthorizationLettersServer({ page: 1, page_size: 20, keyword: '头孢他啶', year: 2026 }),
      fetchProductsServer(),
      fetchAuthorizationLetterFilterOptionsServer(),
    ])
    expect(lettersRes.items).toHaveLength(1)
    expect(productsRes).toHaveLength(1)
    expect(optionsRes.years).toContain(2026)
    const fnCall = recorder.byPath('/api/v1/registration/authorization-letters')[0]
    expect(fnCall.searchParams.get('keyword')).toBe('头孢他啶')
    expect(fnCall.searchParams.get('year')).toBe('2026')
    recorder.clear()

    // RSC + Client Render Entry
    const ui = await AuthorizationLetterPage()
    renderWithProviders(ui)

    expect(await screen.findByText('注射用头孢他啶')).toBeInTheDocument()
    expect(screen.getByText('Y20260000777')).toBeInTheDocument()
    expect(screen.getByText('国药集团致君制药有限公司')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/registration/authorization-letters').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/registration/authorization-letters/products').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/registration/authorization-letters/filter-options').length).toBeGreaterThanOrEqual(1)

    // 客户端搜索触发带 keyword 参数的新请求
    const searchInput = screen.getByPlaceholderText('搜索：产品名称 / 制剂单位 / 制剂名称')
    await user.type(searchInput, '致君')

    await waitFor(
      () => {
        const calls = recorder.byPath('/api/v1/registration/authorization-letters')
        expect(calls.some((c) => c.searchParams.get('keyword') === '致君')).toBe(true)
      },
      { timeout: 5000 },
    )
  })
})

describe('registration/reference-standard/page.tsx（标准物质说明书管理）数据接线测试', () => {
  it('Function Entry + RSC/Client Render Entry：校验 drug_name 参数透传与首屏渲染', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        referenceStandards: [
          buildReferenceStandard({
            id: 'rs-20',
            drug_name: '瑞舒伐他汀钙',
            reference_substance_name: '瑞舒伐他汀钙对照品',
            batch_number: 'RS-2026-20',
          }),
        ],
      }),
    )

    // Function Entry：校验服务端 fetchReferenceStandards 透传 drug_name
    const fnRes = await fetchReferenceStandardsServer({ page: 1, page_size: 20, drug_name: '瑞舒伐他汀钙' })
    expect(fnRes.items).toHaveLength(1)
    const fnCall = recorder.byPath('/api/v1/registration/reference-standards')[0]
    expect(fnCall.searchParams.get('drug_name')).toBe('瑞舒伐他汀钙')
    recorder.clear()

    // RSC + Client Render Entry
    const ui = await ReferenceStandardPage()
    renderWithProviders(ui)

    expect(await screen.findByText('瑞舒伐他汀钙')).toBeInTheDocument()
    expect(screen.getByText('RS-2026-20')).toBeInTheDocument()

    const searchInput = screen.getByPlaceholderText('药品名称搜索')
    await user.type(searchInput, '瑞舒伐')
    await user.click(screen.getByRole('button', { name: '搜索' }))

    await waitFor(
      () => {
        const calls = recorder.byPath('/api/v1/registration/reference-standards')
        expect(calls.some((c) => c.searchParams.get('drug_name') === '瑞舒伐')).toBe(true)
      },
      { timeout: 5000 },
    )
  })
})

describe('registration/ledger/page.tsx（注册台账）数据接线测试', () => {
  it('默认加载国内批准台账并渲染记录行，按 URL ?type=overseas 切换请求海外批准台账', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        domesticApprovals: [
          buildDomesticApproval({
            id: 'dom-99',
            product_name: '头孢地尼原料药',
            registration_no: 'Y20250000999',
          }),
        ],
        overseasApprovals: [
          buildOverseasApproval({
            id: 'ovs-99',
            product_name: '美罗培南出口级',
            certificate_name: 'US DMF 认证',
          }),
        ],
      }),
    )

    const { unmount } = renderWithProviders(<LedgerPage />)

    expect(await screen.findByText('头孢地尼原料药')).toBeInTheDocument()
    expect(screen.getByText('Y20250000999')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/ledger/domestic-approvals')).toHaveLength(1)

    unmount()
    recorder.clear()

    // 按 URL 参数加载海外批准台账
    setTestNavigation({ search: 'type=overseas' })
    renderWithProviders(<LedgerPage />)

    expect(await screen.findByText('美罗培南出口级')).toBeInTheDocument()
    expect(screen.getByText('US DMF 认证')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/ledger/overseas-approvals')).toHaveLength(1)
  })

  it('后端 500 错误时在表格区展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createRegistrationHandlers(recorder))
    server.use(mockHttpError('/api/v1/registration/ledger/domestic-approvals', 500, undefined, 'get', recorder))

    renderWithProviders(<LedgerPage />)

    expect(await screen.findByText(/重新加载|重试/)).toBeInTheDocument()
    expect(screen.queryByText('头孢曲松钠')).not.toBeInTheDocument()
  })
})
