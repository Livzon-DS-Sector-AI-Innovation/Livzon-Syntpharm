import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import QualityPage from '@/app/(dashboard)/quality/page'
import { ModuleSettingsPage } from '@/components/module-settings'
import { server } from '../../mocks/server'
import {
  buildGrant,
  buildModuleSetting,
  buildRole,
  createSharedAuthHandlers,
} from '../../mocks/handlers/shared'
import {
  createQualityHandlers,
  DEFAULT_INSTRUMENTS,
  DEFAULT_REAGENTS,
} from '../../mocks/handlers/quality'
import { createRequestRecorder } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('质量模块首页与模块配置数据接线（quality & quality/settings）', () => {
  it('质量首页并发请求仪器与试剂列表，渲染统计与即将到期预警并支持刷新', async () => {
    const recorder = createRequestRecorder()
    const soonDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    server.use(
      ...createQualityHandlers(recorder, {
        instruments: [
          {
            ...DEFAULT_INSTRUMENTS[0],
            instrument_no: 'QC-HPLC-009',
            instrument_name: '岛津液相色谱仪',
            valid_until: soonDate,
            is_overdue: false,
          },
        ],
        reagents: [
          {
            ...DEFAULT_REAGENTS[0],
            reagent_name: '色谱纯乙腈',
            lot_no: 'ACN-202603',
            expiration_date: soonDate,
          },
        ],
      }),
    )

    renderWithProviders(<QualityPage />)

    expect(await screen.findByText('岛津液相色谱仪')).toBeInTheDocument()
    expect(screen.getByText('QC-HPLC-009')).toBeInTheDocument()
    expect(screen.getByText('色谱纯乙腈')).toBeInTheDocument()
    expect(screen.getByText('ACN-202603')).toBeInTheDocument()

    const insReqs = recorder.byPath('/api/v1/quality/instrument')
    expect(insReqs.length).toBeGreaterThanOrEqual(1)
    expect(insReqs[0].searchParams.get('page')).toBe('1')
    expect(insReqs[0].searchParams.get('page_size')).toBe('100')

    const reagReqs = recorder.byPath('/api/v1/quality/reagent/list')
    expect(reagReqs.length).toBeGreaterThanOrEqual(1)
    expect(reagReqs[0].searchParams.get('page_size')).toBe('100')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /刷\s*新/ }))

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/instrument').length).toBeGreaterThanOrEqual(2)
      expect(recorder.byPath('/api/v1/quality/reagent/list').length).toBeGreaterThanOrEqual(2)
    })
  })

  it('质量首页在仪器与试剂均为空时渲染空预警态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder, { instruments: [], reagents: [] }))

    renderWithProviders(<QualityPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/instrument').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/quality/reagent/list').length).toBeGreaterThanOrEqual(1)
    })
    expect((await screen.findAllByText('暂无预警')).length).toBe(2)
  })

  it('quality/settings 有权用户可加载权限管理、部门联系人配置与运行配置页签', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        user: { id: 'u-q-admin', name: '质量管理员', username: 'q_admin' },
        permissions: ['quality:admin:read', 'platform:module-setting:manage'],
        isSuperuser: true,
        roles: [
          buildRole({
            id: 'role-q-qa',
            code: 'quality:qa',
            name: '质量保证专员',
            module_code: 'quality',
          }),
        ],
        grants: [
          buildGrant({
            id: 'grant-q-1',
            role_id: 'role-q-qa',
            role_code: 'quality:qa',
            role_name: '质量保证专员',
            user_name: '王经理',
          }),
        ],
        moduleSettings: [
          buildModuleSetting({
            id: 'setting-q-1',
            module: 'quality',
            key: 'QUALITY_DEVIATION_OVERDUE_DAYS',
            label: '偏差默认超期天数',
            group_name: '偏差与合规',
            value: '30',
          }),
        ],
      }),
      ...createQualityHandlers(recorder),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'quality' })
    renderWithProviders(ui)

    expect(await screen.findByText('模块配置 · 质量管理')).toBeInTheDocument()
    expect((await screen.findAllByText('质量保证专员')).length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/identity/me').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/permission/my-permissions').length).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()

    // 页签：部门联系人配置（原 /quality/department-contacts）
    await user.click(screen.getByRole('tab', { name: '部门联系人配置' }))
    expect((await screen.findAllByText('合成车间')).length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/department-contacts').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/deviation/notify').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/deviation/ledger/statistics').length).toBeGreaterThanOrEqual(1)

    // 页签：运行配置
    await user.click(screen.getByRole('tab', { name: '运行配置' }))
    expect(await screen.findByText('偏差默认超期天数')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/settings').length).toBeGreaterThanOrEqual(1)
  })

  it('quality/settings 有权用户可加载仪器提醒、稳定性提醒与试剂库存提醒 3 个迁入页签', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        user: { id: 'u-q-admin', name: '质量管理员', username: 'q_admin' },
        permissions: ['quality:admin:read', 'platform:module-setting:manage'],
        isSuperuser: true,
      }),
      ...createQualityHandlers(recorder),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'quality' })
    renderWithProviders(ui)

    expect(await screen.findByText('模块配置 · 质量管理')).toBeInTheDocument()

    const user = userEvent.setup()

    // 页签：仪器提醒（原 /quality/instrument/settings，验证 instrument 信封解包修复）
    await user.click(screen.getByRole('tab', { name: '仪器提醒' }))
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/instrument/reminder-config').length).toBeGreaterThanOrEqual(1)
    })
    expect(await screen.findByDisplayValue('仪器校准飞书群提醒')).toBeInTheDocument()

    // 页签：稳定性提醒（原 /quality/stability/settings）
    await user.click(screen.getByRole('tab', { name: '稳定性提醒' }))
    expect(await screen.findByText('功能开发中...')).toBeInTheDocument()

    // 页签：试剂库存提醒（原 /quality/reagent/reminder）
    await user.click(screen.getByRole('tab', { name: '试剂库存提醒' }))
    expect(await screen.findByText('色谱纯乙腈')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/reagent-reminder/config').length).toBeGreaterThanOrEqual(1)
    const lowStockReqs = recorder.byPath('/api/v1/quality/reagent-reminder/low-stock')
    expect(lowStockReqs.length).toBeGreaterThanOrEqual(1)
    expect(lowStockReqs[0].searchParams.get('threshold')).toBe('3')
  })

  it('quality/settings 无权限用户查询模块联系人并展示受限提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        user: { id: 'u-q-guest', name: '普通用户', username: 'q_guest' },
        permissions: [],
        isSuperuser: false,
        moduleContacts: {
          module_code: 'quality',
          module_name: '质量管理',
          delegates: [{ user_id: 'u-qa-rep', name: '钱部长' }],
          owners: [],
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'quality' })
    renderWithProviders(ui)

    expect(await screen.findByText(/需要模块管理权限/)).toBeInTheDocument()
    expect(screen.getByText(/钱部长/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/permission/module-contacts/quality').length).toBeGreaterThanOrEqual(1)
  })
})
