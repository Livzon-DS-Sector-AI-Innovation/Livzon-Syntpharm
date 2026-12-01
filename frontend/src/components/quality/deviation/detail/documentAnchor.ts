/** 文档批注锚点：把浏览器选区的「段落 / 句子」转成可持久化、可重锚的结构。 */

export interface AnchorRect {
  x: number
  y: number
  w: number
  h: number
}

export interface SelectionAnchor {
  page_no: number
  kind: 'pdf_text' | 'docx_paragraph'
  text: string
  prefix: string
  suffix: string
  start: number
  end: number
  fingerprint: string
  rects: AnchorRect[]
  scale: number
}

/** 稳定的文本指纹（djb2），用于换版后按文本重新定位段落。 */
export function hashText(text: string): string {
  let hash = 5381
  const normalized = text.replace(/\s+/g, ' ').trim()
  for (let index = 0; index < normalized.length; index += 1) {
    hash = ((hash << 5) + hash + normalized.charCodeAt(index)) | 0
  }
  return `${(hash >>> 0).toString(16)}-${normalized.length}`
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function normalizeRects(range: Range, pageEl: HTMLElement): AnchorRect[] {
  const box = pageEl.getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0) return []
  const rects: AnchorRect[] = []
  for (const rect of Array.from(range.getClientRects())) {
    if (rect.width <= 0 || rect.height <= 0) continue
    rects.push({
      x: clamp01((rect.left - box.left) / box.width),
      y: clamp01((rect.top - box.top) / box.height),
      w: clamp01(rect.width / box.width),
      h: clamp01(rect.height / box.height),
    })
    if (rects.length >= 50) break
  }
  return rects
}

function closestPage(node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
  return element ? (element.closest('[data-page]') as HTMLElement | null) : null
}

function paragraphFingerprint(node: Node, pageEl: HTMLElement): string {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
  const paragraph = element?.closest('p') as HTMLElement | null
  return hashText(paragraph?.textContent || pageEl.textContent || '')
}

/**
 * 读取当前浏览器选区并转成锚点。
 *
 * - PDF：以页面内 `.textLayer` 为文本基准，偏移按该页文本累计；
 * - DOCX：以分页 section 为基准，指纹取选区所在段落。
 *
 * 选区跨页 / 不在容器内 / 为空时返回 null（前端据此清空待提交锚点）。
 */
export function captureSelection(container: HTMLElement, kind: 'pdf' | 'docx'): SelectionAnchor | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return null
  const text = range.toString().replace(/\s+/g, ' ').trim()
  if (!text) return null
  const pageEl = closestPage(range.startContainer)
  if (!pageEl || closestPage(range.endContainer) !== pageEl) return null

  const textRoot =
    kind === 'pdf' ? ((pageEl.querySelector('.textLayer') as HTMLElement | null) ?? pageEl) : pageEl
  const preRange = range.cloneRange()
  preRange.selectNodeContents(textRoot)
  preRange.setEnd(range.startContainer, range.startOffset)
  const start = preRange.toString().length
  const end = start + range.toString().length
  const fullText = textRoot.textContent || ''
  const prefix = fullText.slice(Math.max(0, start - 40), start)
  const suffix = fullText.slice(end, end + 40)

  return {
    page_no: Number(pageEl.dataset.page) || 1,
    kind: kind === 'pdf' ? 'pdf_text' : 'docx_paragraph',
    text: text.slice(0, 500),
    prefix: prefix.slice(-200),
    suffix: suffix.slice(0, 200),
    start,
    end,
    fingerprint: kind === 'pdf' ? hashText(fullText) : paragraphFingerprint(range.startContainer, pageEl),
    rects: normalizeRects(range, pageEl),
    scale: 1,
  }
}