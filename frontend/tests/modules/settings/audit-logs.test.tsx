import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SettingsAccessRecordsPage from '@/app/(dashboard)/settings/access-records/page'
import SettingsAuditPage from '@/app/(dashboard)/settings/audit/page'
import SettingsLoginLogsPage from '@/app/(dashboard)/settings/login-logs/page'
import { PERM } from '@/lib/permissions/codes'
import { server } from '../../mocks/server'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import {
  buildAccessEventItem,
  buildAuditLogItem,
  buildLoginLog,
  createSettingsHandlers,
} from '../../mocks/handlers/settings'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('settings（访问记录 + 操作记录 + 登录记录）数据接线测试', () => {
  it('RSC + Client Entry：settings/access-records/page.tsx 拉取访问事件并渲染目标文件与事件标签', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: false,
        permissions: [PERM.auditRead],
      }),
      ...createSettingsHandlers(recorder, {
        accessEvents: [
          buildAccessEventItem({
            user_name: '陈质量',
            event_type: 'download',
            target: '2026年12月采购订单.xlsx',
          }),
        ],
      }),
    )

    const ui = await SettingsAccessRecordsPage()
    renderWithProviders(ui)

    expect(await screen.findByText('2026年12月采购订单.xlsx')).toBeInTheDocument()
    expect(screen.getByText('陈质量')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/audit/access-events').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('RSC + Client Entry：settings/audit/page.tsx 拉取操作审计日志并渲染操作者与动作标签', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: false,
        permissions: [PERM.auditRead],
      }),
      ...createSettingsHandlers(recorder, {
        auditLogs: [
          buildAuditLogItem({
            user_name: '审计操作员',
            action: 'role.update',
            client_page_label: '系统管理 / 权限管理',
          }),
        ],
      }),
    )

    const ui = await SettingsAuditPage()
    renderWithProviders(ui)

    expect(await screen.findByText('审计操作员')).toBeInTheDocument()
    expect(screen.getByText('修改角色')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/audit/logs').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('RSC + Client Entry：settings/login-logs/page.tsx 拉取登录历史并解包渲染用户与 IP', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: false,
        permissions: [PERM.auditRead],
      }),
      ...createSettingsHandlers(recorder, {
        loginLogs: [
          buildLoginLog({
            user_name: '林登录',
            ip_address: '10.10.2.88',
            login_type: 'local',
            status: 'success',
          }),
        ],
      }),
    )

    const ui = await SettingsLoginLogsPage()
    renderWithProviders(ui)

    expect(await screen.findByText('林登录')).toBeInTheDocument()
    expect(screen.getByText('10.10.2.88')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/identity/login-logs').length).toBeGreaterThanOrEqual(1)
    })
  })
})
