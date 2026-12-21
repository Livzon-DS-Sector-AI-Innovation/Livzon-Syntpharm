'use client'

import { formatError } from '@/lib/errors'
import { fetchAttachmentResource } from '@/lib/api/client/quality'
import { useEffect, useRef, useState } from 'react'
import { Button, Empty, Spin } from 'antd'
import { DownloadOutlined, FileTextOutlined } from '@ant-design/icons'
import {
  captureSelection,
  pickAnchorAtPoint,
  rangeToAnchorRects,
  resolveAnchorRange,
  type AnchorRect,
  type SelectionAnchor,
} from './documentAnchor'

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i
/** 定位时目标文字与滚动容器顶部保留的安全间距，避免被抽屉标题栏压住 */
const FOCUS_TOP_GAP = 96
const SCROLL_ANIMATION_MS = 1200

type PreviewKind = 'pdf' | 'docx' | 'image' | 'unsupported'
type ViewState = 'loading' | 'ready' | 'error' | 'unsupported'

/** 参与高亮的批注锚点：anchor 为空时退回历史矩形快照 */
export interface HighlightAnchor {
  id: string
  page_no: number | null
  anchor: SelectionAnchor | null
  rects: AnchorRect[]
}

/** 激活批注在视口坐标系（clientX/clientY）下的包围盒，供连线层换算 */
export interface ActiveHighlightRect {
  top: number
  left: number
  width: number
  height: number
}

export interface DocumentViewerProps {
  previewUrl: string
  downloadUrl: string
  fileName: string
  /** 滚动时回传当前浏览页，用于批注默认页码 */
  onActivePageChange?: (page: number, pageCount: number) => void
  /** 选中段落/句子时回传锚点；取消选择回传 null */
  onSelectAnchor?: (anchor: SelectionAnchor | null) => void
  /** 已有批注的高亮锚点（文本优先重锚，矩形兜底） */
  highlightAnchors?: HighlightAnchor[]
  /** 当前被点选的批注 id，高亮加深 */
  activeAnchorId?: string | null
  /** 点击批注后的定位请求（nonce 变化触发滚动，保证重复点击也生效） */
  focusAnchor?: { anchorId: string | null; page_no: number | null; nonce: number } | null
  /** 点击正文高亮区域时回传命中的批注 id */
  onPickAnchor?: (id: string) => void
  /** 激活高亮的位置变化（滚动 / 缩放 / 重渲染），供抽屉绘制连线 */
  onActiveRectChange?: (rect: ActiveHighlightRect | null) => void
}

function detectKind(fileName: string): PreviewKind {
  const lower = fileName.toLowerCase()
  if (IMAGE_EXT.test(lower)) return 'image'
  if (lower.endsWith('.pdf')) return 'pdf'
  // .doc 由后端 libreoffice 转成 docx 后返回，前端同样按 docx 渲染
  if (lower.endsWith('.docx') || lower.endsWith('.doc')) return 'docx'
  return 'unsupported'
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { message?: string }
    return payload.message || `预览失败（HTTP ${response.status}）`
  } catch {
    return `预览失败（HTTP ${response.status}）`
  }
}

function unionClientRect(layer: HTMLElement | null): ActiveHighlightRect | null {
  if (!layer) return null
  const boxes = Array.from(layer.children)
    .map((child) => child.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0)
  if (boxes.length === 0) return null
  const left = Math.min(...boxes.map((box) => box.left))
  const top = Math.min(...boxes.map((box) => box.top))
  const right = Math.max(...boxes.map((box) => box.right))
  const bottom = Math.max(...boxes.map((box) => box.bottom))
  return { left, top, width: right - left, height: bottom - top }
}

/**
 * 偏差附件文档预览：按文件类型分流渲染 PDF / Word / 图片。
 *
 * - PDF：pdfjs 逐页渲染 canvas + TextLayer，滚动时回传当前页
 * - DOCX/DOC：docx-preview 渲染为 A4 分页 DOM
 * - 图片：objectURL 直出
 * - 其它：降级为「下载原文件」
 *
 * 批注高亮优先按锚点文本在渲染后的 DOM 里重建 Range（换版/改字号仍可对齐），
 * 失败才退回保存时的归一化矩形。
 */
export function DocumentViewer({
  previewUrl,
  downloadUrl,
  fileName,
  onActivePageChange,
  onSelectAnchor,
  highlightAnchors,
  activeAnchorId,
  focusAnchor,
  onPickAnchor,
  onActiveRectChange,
}: DocumentViewerProps) {
  const kind = detectKind(fileName)
  const legacyDoc = fileName.toLowerCase().endsWith('.doc')
  const scrollRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<ViewState>(kind === 'unsupported' ? 'unsupported' : 'loading')
  const [errorMessage, setErrorMessage] = useState('')
  const [pageCount, setPageCount] = useState(0)
  const [layoutTick, setLayoutTick] = useState(0)
  /** 解析后的高亮矩形（页面盒子归一化坐标），供点击命中判定复用 */
  const resolvedRectsRef = useRef<{ id: string; page_no: number | null; rects: AnchorRect[] }[]>([])

  // 文档渲染
  useEffect(() => {
    if (kind === 'unsupported') return undefined
    const controller = new AbortController()
    let disposed = false
    let objectUrl: string | null = null
    const container = bodyRef.current

    // 组件按 fileId 挂 key 复用，切换文件时整体重建，无需在此重置 React 状态
    if (container) container.innerHTML = ''

    const render = async () => {
      try {
        const response = await fetchAttachmentResource(previewUrl, controller.signal)
        if (!response.ok) {
          throw new Error(await readErrorMessage(response))
        }
        if (disposed || !container) return

        if (kind === 'image') {
          objectUrl = URL.createObjectURL(await response.blob())
          if (disposed) return
          const img = document.createElement('img')
          img.src = objectUrl
          img.alt = fileName
          img.style.maxWidth = '100%'
          img.style.display = 'block'
          img.style.margin = '0 auto'
          img.style.borderRadius = '2px'
          container.appendChild(img)
          setState('ready')
          return
        }

        const buffer = await response.arrayBuffer()
        if (disposed) return

        if (kind === 'pdf') {
          const pdfjs = await import('pdfjs-dist')
          pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
          const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise
          if (disposed) return
          setPageCount(pdf.numPages)

          for (let index = 1; index <= pdf.numPages; index += 1) {
            if (disposed) return
            const pdfPage = await pdf.getPage(index)
            const viewport = pdfPage.getViewport({ scale: 1.5 })
            const wrapper = document.createElement('div')
            wrapper.dataset.page = String(index)
            wrapper.style.maxWidth = '820px'
            wrapper.style.margin = '0 auto 16px'
            wrapper.style.background = 'var(--bg-surface)'
            wrapper.style.boxShadow = 'var(--shadow-panel)'
            const canvas = document.createElement('canvas')
            canvas.width = viewport.width
            canvas.height = viewport.height
            canvas.style.width = '100%'
            canvas.style.height = 'auto'
            canvas.style.display = 'block'
            wrapper.style.position = 'relative'
            wrapper.appendChild(canvas)
            const textLayerDiv = document.createElement('div')
            textLayerDiv.className = 'textLayer'
            wrapper.appendChild(textLayerDiv)
            container.appendChild(wrapper)
            await pdfPage.render({ canvas, viewport }).promise
            try {
              const textContent = await pdfPage.getTextContent()
              const layer = new pdfjs.TextLayer({
                textContentSource: textContent,
                container: textLayerDiv,
                viewport,
              })
              await layer.render()
            } catch (layerError) {
              // 文本层失败不影响阅读，只是无法按选区添加批注
              console.warn('PDF 文本层渲染失败', layerError)
            }
          }
        } else {
          const { renderAsync } = await import('docx-preview')
          await renderAsync(buffer, container, undefined, {
            className: 'docx',
            inWrapper: true,
            breakPages: true,
            ignoreLastRenderedPageBreak: false,
            renderHeaders: true,
            renderFooters: true,
            renderFootnotes: true,
            useBase64URL: true,
          })
          if (disposed) return
          container.querySelectorAll<HTMLElement>('.docx-wrapper > section').forEach((section, index) => {
            section.dataset.page = String(index + 1)
          })
          setPageCount(Math.max(1, container.querySelectorAll('.docx-wrapper > section').length))
        }

        if (!disposed) setState('ready')
      } catch (error) {
        if (disposed) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        console.error('文档预览失败', error)
        setErrorMessage(formatError(error, '文档渲染失败'))
        setState('error')
      }
    }

    void render()

    return () => {
      disposed = true
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      if (container) container.innerHTML = ''
    }
  }, [previewUrl, kind, fileName])

  const reportActiveRect = useRef<() => void>(() => {})

  // 高亮层重建：文本重锚优先，矩形兜底
  useEffect(() => {
    const container = bodyRef.current
    if (!container || state !== 'ready') return
    container.querySelectorAll('.deviation-anchor-layer').forEach((node) => node.remove())
    const resolved: { id: string; page_no: number | null; rects: AnchorRect[] }[] = []

    for (const item of highlightAnchors ?? []) {
      if (!item.page_no) continue
      const pageEl = container.querySelector<HTMLElement>(`[data-page="${item.page_no}"]`)
      if (!pageEl) continue
      let rects = item.rects
      let targetPage = pageEl
      if (item.anchor) {
        const located = resolveAnchorRange(container, item.anchor)
        if (located) {
          const reanchored = rangeToAnchorRects(located.range, located.pageEl)
          if (reanchored.length > 0) {
            rects = reanchored
            // 文本可能已漂移到其它页：高亮画在真实命中页
            targetPage = located.pageEl
          }
        }
      }
      if (rects.length === 0) continue
      const layer = document.createElement('div')
      layer.className = 'deviation-anchor-layer'
      layer.dataset.anchorId = item.id
      if (item.id === activeAnchorId) layer.dataset.active = 'true'
      for (const rect of rects) {
        const mark = document.createElement('div')
        mark.style.position = 'absolute'
        mark.style.left = `${rect.x * 100}%`
        mark.style.top = `${rect.y * 100}%`
        mark.style.width = `${rect.w * 100}%`
        mark.style.height = `${rect.h * 100}%`
        mark.style.borderRadius = '2px'
        mark.style.pointerEvents = 'none'
        layer.appendChild(mark)
      }
      targetPage.appendChild(layer)
      resolved.push({ id: item.id, page_no: Number(targetPage.dataset.page) || item.page_no, rects })
    }

    resolvedRectsRef.current = resolved
    reportActiveRect.current()
  }, [highlightAnchors, activeAnchorId, state, pageCount, layoutTick])

  // 激活高亮位置上报（滚动 / 缩放后需要重算连线端点）
  useEffect(() => {
    const container = bodyRef.current
    const scroller = scrollRef.current
    if (!container || !scroller) return undefined

    const emit = () => {
      if (!activeAnchorId) {
        onActiveRectChange?.(null)
        return
      }
      const layer = container.querySelector<HTMLElement>(
        `.deviation-anchor-layer[data-anchor-id="${activeAnchorId}"]`
      )
      onActiveRectChange?.(unionClientRect(layer))
    }
    reportActiveRect.current = emit

    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        emit()
      })
    }
    emit()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(container)
    window.addEventListener('resize', schedule)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', schedule)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      reportActiveRect.current = () => {}
    }
  }, [activeAnchorId, onActiveRectChange, state, pageCount, layoutTick])

  // 当前浏览页
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return undefined
    const handleScroll = () => {
      const container = bodyRef.current
      if (!container) return
      const pages = Array.from(container.querySelectorAll<HTMLElement>('[data-page]'))
      if (pages.length === 0) return
      const top = scroller.getBoundingClientRect().top
      let current = 1
      for (const element of pages) {
        if (element.getBoundingClientRect().top - top <= FOCUS_TOP_GAP) {
          current = Number(element.dataset.page) || current
        }
      }
      onActivePageChange?.(current, pages.length)
    }
    handleScroll()
    scroller.addEventListener('scroll', handleScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', handleScroll)
  }, [onActivePageChange, state, pageCount, layoutTick])

  // 新批注选区采集 + 点击高亮反查
  useEffect(() => {
    if (state !== 'ready') return undefined
    const container = bodyRef.current
    if (!container) return undefined
    const handleSelection = () => {
      const anchor = captureSelection(container, kind === 'pdf' ? 'pdf' : 'docx')
      onSelectAnchor?.(anchor)
    }
    const handleClick = (event: MouseEvent) => {
      // 正在选文字时不抢点击，避免破坏新增批注
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed) return
      const hit = pickAnchorAtPoint(container, event.clientX, event.clientY, resolvedRectsRef.current)
      if (hit) onPickAnchor?.(hit)
    }
    container.addEventListener('mouseup', handleSelection)
    container.addEventListener('click', handleClick)
    return () => {
      container.removeEventListener('mouseup', handleSelection)
      container.removeEventListener('click', handleClick)
    }
  }, [kind, onSelectAnchor, onPickAnchor, state])

  // 滚动定位到具体文字（找不到时退回页首）
  useEffect(() => {
    if (!focusAnchor) return undefined
    const container = bodyRef.current
    const scroller = scrollRef.current
    if (!container || !scroller) return undefined

    let timer = 0
    let attempt = 0

    const run = () => {
      const layer = focusAnchor.anchorId
        ? container.querySelector<HTMLElement>(`.deviation-anchor-layer[data-anchor-id="${focusAnchor.anchorId}"]`)
        : null
      const targetLayer = layer && layer.children.length > 0 ? layer : null
      const pageEl = focusAnchor.page_no
        ? container.querySelector<HTMLElement>(`[data-page="${focusAnchor.page_no}"]`)
        : null
      // 高亮层覆盖整页（inset:0），必须取内部标记矩形的并集才是文字位置
      const markBox = targetLayer ? unionClientRect(targetLayer) : null
      const targetBox = markBox ?? pageEl?.getBoundingClientRect() ?? null

      // 窄屏切页 / 文档尚未渲染完成时元素尺寸为 0，短暂重试即可定位成功
      if (!targetBox || (targetBox.width === 0 && targetBox.height === 0)) {
        if (attempt < 10) {
          attempt += 1
          timer = window.setTimeout(run, 100)
        }
        return
      }

      const scrollerBox = scroller.getBoundingClientRect()
      const delta = targetBox.top - scrollerBox.top - (markBox ? FOCUS_TOP_GAP : 0)
      scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + delta), behavior: 'smooth' })

      if (targetLayer) {
        targetLayer.dataset.pulse = 'true'
        timer = window.setTimeout(() => {
          delete targetLayer.dataset.pulse
        }, SCROLL_ANIMATION_MS)
      }
    }

    const frame = window.requestAnimationFrame(run)

    return () => {
      window.cancelAnimationFrame(frame)
      if (timer) window.clearTimeout(timer)
    }
  }, [focusAnchor])

  // 容器尺寸变化（抽屉宽度调整 / 窗口缩放）后重算高亮
  useEffect(() => {
    const container = bodyRef.current
    if (!container || state !== 'ready') return undefined
    let frame = 0
    const observer = new ResizeObserver(() => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        setLayoutTick((tick) => tick + 1)
      })
    })
    observer.observe(container)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [state])

  const downloadButton = (
    <a href={downloadUrl} target="_blank" rel="noreferrer">
      <Button icon={<DownloadOutlined />}>下载原文件</Button>
    </a>
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--color-surface)]">
      <div ref={scrollRef} className="preview-scroll min-h-0 flex-1 overflow-auto px-6 py-5">
        <div ref={bodyRef} className="deviation-doc-viewer" />
        {state === 'loading' && (
          <div className="flex h-64 flex-col items-center justify-center gap-3">
            <Spin />
            <span className="text-[length:var(--fs-body)] text-[var(--color-slate)]">正在渲染文档…</span>
            {legacyDoc && (
              <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">
                首次预览需转换 .doc 格式，约需数秒
              </span>
            )}
          </div>
        )}
        {(state === 'error' || state === 'unsupported') && (
          <div className="flex h-64 items-center justify-center">
            <Empty
              image={<FileTextOutlined style={{ fontSize: 40, color: 'var(--text-quaternary)' }} />}
              description={
                <div className="space-y-1">
                  <div className="text-[length:var(--fs-body)] text-[var(--color-ink)]">
                    {state === 'unsupported' ? '该文件类型不支持在线预览' : '文档渲染失败'}
                  </div>
                  <div className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">
                    {state === 'unsupported' ? '可下载原文件后用本地应用打开' : errorMessage}
                  </div>
                </div>
              }
            >
              {downloadButton}
            </Empty>
          </div>
        )}
      </div>

      <style jsx global>{`
        .deviation-doc-viewer .docx-wrapper {
          background: transparent;
          padding: 0;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .deviation-doc-viewer .docx-wrapper > section {
          margin: 0 auto !important;
          background: var(--bg-surface);
          box-shadow: var(--shadow-panel);
        }
        .deviation-doc-viewer [data-page] {
          position: relative;
        }
        .deviation-anchor-layer {
          position: absolute;
          inset: 0;
          z-index: 1;
          pointer-events: none;
        }
        /* 批注高亮是叠加在文档内容上的半透明填充层，必须保留 alpha 让正文透出；
           颜色由 warning 语义色按比例混合得到，不写 rgba 字面值（DESIGN.md §12 第 1 条）。
           描边用 outline 而不是 box-shadow：0 0 0 Npx 本质是实心环，不是投影。 */
        .deviation-anchor-layer > div {
          background: color-mix(in srgb, var(--sem-warning) 18%, transparent);
          transition: background 150ms ease;
        }
        .deviation-anchor-layer[data-active='true'] {
          z-index: 3;
        }
        .deviation-anchor-layer[data-active='true'] > div {
          background: color-mix(in srgb, var(--sem-warning) 32%, transparent);
          outline: 1px solid var(--sem-warning);
          outline-offset: -1px;
        }
        .deviation-anchor-layer[data-pulse='true'] > div {
          animation: deviation-anchor-pulse 1.2s ease-out 1;
        }
        @keyframes deviation-anchor-pulse {
          0% {
            background: color-mix(in srgb, var(--sem-warning) 50%, transparent);
            outline-color: var(--sem-warning);
          }
          60% {
            background: color-mix(in srgb, var(--sem-warning) 26%, transparent);
          }
          100% {
            background: color-mix(in srgb, var(--sem-warning) 32%, transparent);
          }
        }
        .deviation-doc-viewer .textLayer {
          position: absolute;
          inset: 0;
          overflow: hidden;
          line-height: 1;
          text-align: initial;
          text-size-adjust: none;
          forced-color-adjust: none;
          transform-origin: 0 0;
          caret-color: transparent;
          color: transparent;
          z-index: 2;
        }
        .deviation-doc-viewer .textLayer ::selection {
          background: color-mix(in srgb, var(--sem-info) 28%, transparent);
        }
        .deviation-doc-viewer table {
          border-collapse: collapse;
        }
        .deviation-doc-viewer td,
        .deviation-doc-viewer th {
          border-color: var(--color-hairline) !important;
        }
        .preview-scroll::-webkit-scrollbar {
          width: 8px;
          height: 8px;
        }
        .preview-scroll::-webkit-scrollbar-thumb {
          background: var(--text-quaternary);
          border-radius: 4px;
        }
      `}</style>
    </div>
  )
}

export default DocumentViewer