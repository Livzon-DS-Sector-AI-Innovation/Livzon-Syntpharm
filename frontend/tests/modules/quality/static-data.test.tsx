import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import StaticDataPage from '@/app/(dashboard)/quality/static-data/page'
import ChromColumnPage from '@/app/(dashboard)/quality/static-data/chrom-column/page'
import HplcReferencePage from '@/app/(dashboard)/quality/static-data/hplc-reference/page'
import MediumPage from '@/app/(dashboard)/quality/static-data/medium/page'
import StandardPage from '@/app/(dashboard)/quality/static-data/standard/page'
import StorageConditionPage from '@/app/(dashboard)/quality/static-data/storage-condition/page'
import StaticDataDetailPage from '@/app/(dashboard)/quality/static-data/[module]/[id]/page'
import { server } from '../../mocks/server'
import {
  createQualityHandlers,
  DEFAULT_CHROM_COLUMNS,
  DEFAULT_HPLC_REFERENCES,
  DEFAULT_MEDIUMS,
  DEFAULT_STATIC_STANDARDS,
  DEFAULT_STORAGE_CONDITIONS,
} from '../../mocks/handlers/quality'
import { createRequestRecorder } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'
import { setTestNavigation } from '../../setup'

describe('质量静态数据 7 个页面数据接线（quality/static-data/*）', () => {

  it('quality/static-data 总览页：默认加载液相对照品并支持切换贮存条件与色谱柱页签', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    renderWithProviders(<StaticDataPage />)

    expect(await screen.findByText('REF-ILP-001')).toBeInTheDocument()
    expect(screen.getByText('艾普拉唑对照品')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/static-data/hplc-reference').length).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /贮存条件/ }))
    expect(await screen.findByText('SC-COOL')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/static-data/storage-condition').length).toBeGreaterThanOrEqual(1)

    await user.click(screen.getByRole('tab', { name: /色谱柱/ }))
    expect(await screen.findByText('COL-C18-001')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/static-data/chrom-column').length).toBeGreaterThanOrEqual(1)
  })

  it('quality/static-data/chrom-column 色谱柱页（TC-014 分页）：加载列表与统计并支持翻页到第 2 页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        chromColumns: DEFAULT_CHROM_COLUMNS,
        chromColumnsTotal: 30,
      }),
    )

    renderWithProviders(<ChromColumnPage />)

    expect(await screen.findByText('COL-C18-001')).toBeInTheDocument()
    expect(screen.getByText('Waters')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/static-data/chrom-column')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/static-data/hplc-reference 液相对照品页（TC-014 分页与复标提醒）：加载列表、统计与 need-recal 提醒', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        hplcReferences: DEFAULT_HPLC_REFERENCES,
        hplcReferencesTotal: 30,
        hplcNeedRecal: DEFAULT_HPLC_REFERENCES,
      }),
    )

    renderWithProviders(<HplcReferencePage />)

    expect(await screen.findByText('REF-ILP-001')).toBeInTheDocument()
    expect(screen.getByText('艾普拉唑对照品')).toBeInTheDocument()
    expect(
      recorder.byPath('/api/v1/quality/static-data/hplc-reference/need-recal').length,
    ).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/static-data/hplc-reference')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/static-data/medium 培养基页（TC-014 分页）：请求列表与 medium/stats 并支持翻页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        mediums: DEFAULT_MEDIUMS,
        mediumsTotal: 30,
      }),
    )

    renderWithProviders(<MediumPage />)

    expect(await screen.findByText('MED-TSA-001')).toBeInTheDocument()
    expect(screen.getByText('胰酪大豆胨琼脂培养基')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/static-data/medium/stats').length).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/static-data/medium')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/static-data/standard 标准品页（TC-014 分页）：请求列表与 standard/stats 并支持翻页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        staticStandards: DEFAULT_STATIC_STANDARDS,
        staticStandardsTotal: 30,
      }),
    )

    renderWithProviders(<StandardPage />)

    expect(await screen.findByText('STD-USP-001')).toBeInTheDocument()
    expect(screen.getByText('枸橼酸铋钾工作标准品')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/static-data/standard/stats').length).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/static-data/standard')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/static-data/storage-condition 贮存条件页（TC-014 分页）：请求列表与统计并支持翻页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        storageConditions: DEFAULT_STORAGE_CONDITIONS,
        storageConditionsTotal: 30,
      }),
    )

    renderWithProviders(<StorageConditionPage />)

    expect((await screen.findAllByText('SC-COOL')).length).toBeGreaterThanOrEqual(1)
    expect((await screen.findAllByText('阴凉避光保存')).length).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/static-data/storage-condition')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/static-data/[module]/[id] 动态详情页：加载字典选项与指定模块记录并回填表单', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { module: 'chrom-column', id: '1' } })
    server.use(...createQualityHandlers(recorder))

    renderWithProviders(<StaticDataDetailPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/static-data/chrom-column/1').length).toBeGreaterThanOrEqual(1)
      expect(
        recorder.byPath('/api/v1/quality/static-data/storage-condition/options').length,
      ).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/quality/static-data/unit/options').length).toBeGreaterThanOrEqual(1)
    })

    expect(await screen.findByDisplayValue('COL-C18-001')).toBeInTheDocument()
  })
})
