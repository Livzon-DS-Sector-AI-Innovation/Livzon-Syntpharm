import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import DocxTranslatorPage from '@/app/(dashboard)/registration/docx-translator/page'
import DossierWriterListPage from '@/app/(dashboard)/registration/dossier-writer/page'
import DossierDetailPage from '@/app/(dashboard)/registration/dossier-writer/[id]/page'
import ModuleSettingsPage from '@/components/module-settings/ModuleSettingsPage'
import { useDossierWriterStore } from '@/stores/dossier-writer'
import { setTestNavigation } from '../../setup'
import { server } from '../../mocks/server'
import {
  buildChapter,
  buildDocxGlossaryTerm,
  buildDocxTask,
  buildProductDossierDetail,
  buildProductDossierListItem,
  createRegistrationHandlers,
} from '../../mocks/handlers/registration'
import { buildRole } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('registration/docx-translator/page.tsx（文档翻译）数据接线测试', () => {
  it('首屏请求任务总数与运行中任务，切换历史翻译与打开术语表抽屉均命中对应接口并渲染数据', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        docxTasks: [
          buildDocxTask({
            id: 'task-doc-1',
            first_source_filename: '3.2.S.4.1_Specification.docx',
            status: 'done',
          }),
        ],
        docxGlossaryTerms: [
          buildDocxGlossaryTerm({
            id: 'term-api-1',
            term_en: 'Drug Substance',
            term_zh: '原料药',
          }),
        ],
      }),
    )

    renderWithProviders(<DocxTranslatorPage />)

    // 首屏拉取任务徽标（page_size=1）与当前用户运行中任务（status=running&mine=true）
    await waitFor(() => {
      const taskCalls = recorder.byPath('/api/v1/registration/docx-translator/tasks')
      expect(taskCalls.some((c) => c.searchParams.get('page_size') === '1')).toBe(true)
      expect(
        taskCalls.some(
          (c) => c.searchParams.get('status') === 'running' && c.searchParams.get('mine') === 'true',
        ),
      ).toBe(true)
    })

    // 切换到「历史翻译」页签，渲染历史翻译任务行
    await user.click(screen.getByRole('tab', { name: /历史翻译/ }))
    expect(await screen.findByText('3.2.S.4.1_Specification.docx', {}, { timeout: 5000 })).toBeInTheDocument()

    // 打开「术语表」抽屉，请求术语表接口并渲染条目
    await user.click(screen.getByRole('button', { name: /术语表/ }))
    expect(await screen.findByText('Drug Substance', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('原料药')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/docx-translator/glossary').length).toBeGreaterThanOrEqual(1)
  })
})

describe('registration/dossier-writer/page.tsx（申报资料撰写列表）数据接线测试', () => {
  beforeEach(() => {
    delete process.env.DOSSIER_WRITER_URL
    useDossierWriterStore.setState({
      dossiers: [],
      dossiersTotal: 0,
      dossiersLoading: false,
      currentDossier: null,
      currentDossierLoading: false,
      chapterTree: [],
      chapterTreeLoading: false,
      currentChapter: null,
      currentChapterLoading: false,
    })
  })

  it('首屏经 Zustand store 请求 /api/v1/registration/dossier-writer/products 并渲染品种资料行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        dossiers: [
          buildProductDossierListItem({
            id: 'dossier-100',
            product_name: '注射用头孢哌酮钠',
            manufacturer: '丽珠集团合成制药厂',
            chapter_count: 18,
          }),
        ],
      }),
    )

    renderWithProviders(<DossierWriterListPage />)

    expect(await screen.findByText('注射用头孢哌酮钠')).toBeInTheDocument()
    expect(screen.getByText('丽珠集团合成制药厂')).toBeInTheDocument()

    const calls = recorder.byPath('/api/v1/registration/dossier-writer/products')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('skip')).toBe('0')
    expect(calls[0].searchParams.get('limit')).toBe('100')
  })

  it('无品种资料时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createRegistrationHandlers(recorder, { dossiers: [] }))

    renderWithProviders(<DossierWriterListPage />)

    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
  })
})

describe('registration/dossier-writer/[id]/page.tsx（申报资料撰写详情）数据接线测试', () => {
  beforeEach(() => {
    delete process.env.DOSSIER_WRITER_URL
  })

  it('按动态路由 id 并发拉取品种详情与章节树并渲染章节标题', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { id: 'dossier-det-1' } })
    server.use(
      ...createRegistrationHandlers(recorder, {
        dossierDetail: buildProductDossierDetail({
          id: 'dossier-det-1',
          product_name: '盐酸万古霉素 CTD 资料',
          manufacturer: '丽珠合成制药',
        }),
        chapterTree: [
          buildChapter({
            id: 'chap-s1',
            chapter_code: '3.2.S.1',
            chapter_title: '基本信息与结构确证',
          }),
        ],
      }),
    )

    renderWithProviders(<DossierDetailPage />)

    expect(await screen.findByText('盐酸万古霉素 CTD 资料')).toBeInTheDocument()
    expect(await screen.findByText(/基本信息与结构确证/)).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/registration/dossier-writer/products/dossier-det-1')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/registration/dossier-writer/products/dossier-det-1/chapters')).toHaveLength(1)
  })

  it('章节树为空时展示模板上传提示空态', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { id: 'dossier-empty-1' } })
    server.use(...createRegistrationHandlers(recorder, { chapterTree: [] }))

    renderWithProviders(<DossierDetailPage />)

    expect(await screen.findByText('请先上传并解析模板')).toBeInTheDocument()
  })
})

describe('registration/settings/page.tsx（注册管理模块配置）数据接线测试', () => {
  it('具备管理权限时渲染注册管理角色列表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        auth: {
          permissions: ['registration:admin:read'],
          roles: [
            buildRole({
              id: 'role-reg-admin',
              code: 'registration:manager',
              name: '注册事务主管',
              module_code: 'registration',
            }),
          ],
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'registration' })
    renderWithProviders(ui)

    expect(await screen.findByText('注册事务主管', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/identity/me')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/permission/roles').length).toBeGreaterThanOrEqual(1)
  })

  it('缺少管理权限时拉取 registration 模块联系人并渲染无权限提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        auth: {
          permissions: [],
          isSuperuser: false,
          moduleContacts: {
            module_code: 'registration',
            module_name: '注册管理',
            delegates: [{ user_id: 'u-reg-1', name: '陈注册经理' }],
            owners: [],
          },
        },
      }),
    )

    const ui = await ModuleSettingsPage({ moduleCode: 'registration' })
    renderWithProviders(ui)

    expect(screen.getByText(/需要模块管理权限/)).toBeInTheDocument()
    expect(screen.getByText(/陈注册经理/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/permission/module-contacts/registration')).toHaveLength(1)
  })
})
