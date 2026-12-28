import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import AlertsPage from '@/app/(dashboard)/energy/alerts/page'
import { server } from '../../mocks/server'
import {
  buildAlertRecord,
  buildAlertRule,
  createEnergyHandlers,
} from '../../mocks/handlers/energy'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('energy/alerts/page.tsx（预警管理）数据接线测试', () => {
  it('同时请求预警记录与预警规则接口并分别在两个 Tab 渲染对应数据行', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        alertRecords: [
          buildAlertRecord({
            id: 'rec-99',
            alert_time: '2026-12-20T00:00:00Z',
            trigger_value: 9420,
            threshold_value: 8000,
            unit: 'kWh',
            alert_level: 'critical',
            status: 'pending',
          }),
        ],
        alertRules: [
          buildAlertRule({
            id: 'rule-99',
            rule_name: '101车间日电耗上限',
            threshold_type: 'greater_than',
            threshold_value: 8000,
            unit: 'kWh',
          }),
        ],
      }),
    )

    renderWithProviders(<AlertsPage />)

    // 默认 Tab：预警记录
    expect(await screen.findByText('2026-12-20')).toBeInTheDocument()
    expect(screen.getByText('9420 kWh')).toBeInTheDocument()
    expect(screen.getByText('8000 kWh')).toBeInTheDocument()
    expect(screen.getByText('待处理')).toBeInTheDocument()

    const recordCalls = recorder.byPath('/api/v1/energy/alerts/records')
    expect(recordCalls).toHaveLength(1)
    expect(recordCalls[0].searchParams.get('page')).toBe('1')
    expect(recordCalls[0].searchParams.get('page_size')).toBe('10')

    const ruleCalls = recorder.byPath('/api/v1/energy/alerts/rules')
    expect(ruleCalls).toHaveLength(1)
    expect(ruleCalls[0].searchParams.get('page')).toBe('1')
    expect(ruleCalls[0].searchParams.get('page_size')).toBe('10')

    // 切换到「预警规则」Tab
    await user.click(screen.getByRole('tab', { name: '预警规则' }))
    expect(await screen.findByText('101车间日电耗上限')).toBeInTheDocument()
    expect(screen.getByText('> 8000 kWh')).toBeInTheDocument()
  })

  it('预警记录为空时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        alertRecords: [],
        alertRules: [],
      }),
    )

    renderWithProviders(<AlertsPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/energy/alerts/records')).toHaveLength(1)
    })
    expect((await screen.findAllByText(/暂无预警记录|暂无数据|No data/i)).length).toBeGreaterThan(0)
  })
})
