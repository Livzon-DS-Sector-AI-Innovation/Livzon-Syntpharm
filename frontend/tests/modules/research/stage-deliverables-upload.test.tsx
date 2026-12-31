import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'
import { server } from '../../mocks/server'
import { createResearchHandlers } from '../../mocks/handlers/research'
import { StageDeliverablesTab } from '@/components/research/StageDeliverablesTab'
import {
  createDeliverableWithUpload,
  uploadDeliverableFile,
} from '@/lib/api/server/research'

describe('研发项目详情：阶段交付物附件上传', () => {
  it('Render Entry：上传仅在「创建交付物」弹窗内，且仅接受 PDF / Word 文档', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder))

    renderWithProviders(<StageDeliverablesTab projectId="proj-1" currentStage="initiation" />)

    expect(await screen.findByText('技术调研报告')).toBeInTheDocument()

    // 表格操作列不提供独立上传入口
    expect(screen.queryByRole('button', { name: /上传/ })).not.toBeInTheDocument()
    expect(document.querySelectorAll<HTMLInputElement>('input[type="file"]')).toHaveLength(0)

    // 打开「创建交付物」弹窗，附件上传控件位于弹窗内
    // PermissionGate 在权限加载完成前不渲染操作按钮，需等待出现
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /创建/ }).length).toBeGreaterThan(0)
    })
    const createButtons = screen.getAllByRole('button', { name: /创建/ })
    await userEvent.click(createButtons[0])

    await waitFor(() => {
      expect(document.querySelectorAll<HTMLInputElement>('input[type="file"]').length).toBeGreaterThan(0)
    })
    for (const input of document.querySelectorAll<HTMLInputElement>('input[type="file"]')) {
      expect(input.accept).toBe('.pdf,.doc,.docx')
    }
    expect(screen.getByText('选择文件 (.pdf/.doc/.docx)')).toBeInTheDocument()

    // 阶段与交付物类型必须显式渲染成表单项：
    // 否则提交时拿到 undefined，落库后交付物不出现在任何阶段的表格里。
    expect(screen.getByText('阶段')).toBeInTheDocument()
    expect(screen.getByText('交付物类型')).toBeInTheDocument()
    const modal = document.querySelector('.ant-modal') as HTMLElement
    // AntD v6：Select 选中项渲染在 .ant-select-content
    const selected = Array.from(modal.querySelectorAll('.ant-select-content')).map((el) => el.textContent)
    expect(selected).toContain('立项管理')
    // 交付物类型回填为被点击「创建」那一行的类型（首个未创建行 = 研发总方案）
    expect(selected.some((s) => s === '研发总方案' || s === '技术调研报告')).toBe(true)
  })

  it('Function Entry：未创建交付物时一步创建并上传 PDF，字段完整', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder))

    const formData = new FormData()
    formData.append('project_id', 'proj-1')
    formData.append('stage', 'initiation')
    formData.append('deliverable_type', 'literature_review')
    formData.append('title', '技术调研报告')
    formData.append('status', 'draft')
    formData.append('version', 'v1.0')
    formData.append('file', new File(['%PDF-1.4 fake'], '技术调研报告.pdf', { type: 'application/pdf' }))

    const res = await createDeliverableWithUpload(formData)

    const calls = recorder.byPath('/api/v1/research/rd-stage-deliverables/upload')
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe('POST')
    expect(res.file_name).toBe('upload.pdf')
    expect(res.deliverable_id).toBe('deliverable-1')
  })

  it('Function Entry：已创建交付物时覆盖上传 Word，请求落在对应交付物路径', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder))

    const formData = new FormData()
    formData.append(
      'file',
      new File(['fake docx'], '技术调研报告.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )

    const res = await uploadDeliverableFile('deliv-existing-1', formData)

    const calls = recorder.byPath('/api/v1/research/rd-stage-deliverables/deliv-existing-1/upload')
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe('POST')
    expect(res.file_name).toBe('upload.docx')
  })
})
