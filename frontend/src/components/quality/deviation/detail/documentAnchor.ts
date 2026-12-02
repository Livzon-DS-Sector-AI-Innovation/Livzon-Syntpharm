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

/** 归一化空白：与采集锚点时的口径保持一致（连续空白折叠为单空格并去首尾）。 */
function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

interface TextMapPoint {
  node: Text
  offset: number
}

interface TextIndex {
  /** 原始文本（未做空白折叠），与锚点 start/end 的口径一致 */
  raw: string
  rawPoints: TextMapPoint[]
  /** 折叠空白后的文本，用于文本检索 */
  norm: string
  normPoints: TextMapPoint[]
}

const MAX_RECTS = 50
const CONTEXT_CHARS = 40

/** 遍历 root 下的文本节点，同时建立「原始文本」与「折叠空白文本」两套下标映射。 */
function buildTextIndex(root: HTMLElement): TextIndex {
  const index: TextIndex = { raw: '', rawPoints: [], norm: '', normPoints: [] }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let current = walker.nextNode()
  while (current) {
    const node = current as Text
    const data = node.data
    for (let offset = 0; offset < data.length; offset += 1) {
      const char = data[offset]
      index.raw += char
      index.rawPoints.push({ node, offset })
      if (/\s/.test(char)) {
        // 折叠空白：只保留一个空格，且不以下标 0 的空格开头
        if (index.norm.length === 0 || index.norm.endsWith(' ')) continue
        index.norm += ' '
        index.normPoints.push({ node, offset })
      } else {
        index.norm += char
        index.normPoints.push({ node, offset })
      }
    }
    current = walker.nextNode()
  }
  // 末尾空白不参与检索
  while (index.norm.endsWith(' ')) {
    index.norm = index.norm.slice(0, -1)
    index.normPoints.pop()
  }
  return index
}

/** 用下标映射还原 DOM Range（end 为开区间）。 */
function rangeFromPoints(points: TextMapPoint[], start: number, end: number): Range | null {
  if (start < 0 || end <= start || end > points.length) return null
  const startPoint = points[start]
  const endPoint = points[end - 1]
  try {
    const range = document.createRange()
    range.setStart(startPoint.node, startPoint.offset)
    range.setEnd(endPoint.node, endPoint.offset + 1)
    return range
  } catch {
    return null
  }
}

function findAllIndices(haystack: string, needle: string): number[] {
  if (!needle) return []
  const hits: number[] = []
  let from = 0
  while (from <= haystack.length) {
    const found = haystack.indexOf(needle, from)
    if (found < 0) break
    hits.push(found)
    from = found + 1
  }
  return hits
}

function commonSuffixLength(value: string, target: string): number {
  let count = 0
  while (
    count < value.length &&
    count < target.length &&
    value[value.length - 1 - count] === target[target.length - 1 - count]
  ) {
    count += 1
  }
  return count
}

function commonPrefixLength(value: string, target: string): number {
  let count = 0
  while (count < value.length && count < target.length && value[count] === target[count]) {
    count += 1
  }
  return count
}

/** 在归一化文本里按「偏移 + 前后文」挑选最可信的一处命中。 */
function locateInNormalized(index: TextIndex, anchor: SelectionAnchor): { start: number; end: number } | null {
  const needle = normalizeWhitespace(anchor.text)
  if (!needle) return null
  const prefix = normalizeWhitespace(anchor.prefix || '').slice(-CONTEXT_CHARS)
  const suffix = normalizeWhitespace(anchor.suffix || '').slice(0, CONTEXT_CHARS)
  const hits = findAllIndices(index.norm, needle)
  if (hits.length === 0) return null

  let best = hits[0]
  let bestScore = -1
  for (const hit of hits) {
    const before = index.norm.slice(Math.max(0, hit - CONTEXT_CHARS), hit)
    const after = index.norm.slice(hit + needle.length, hit + needle.length + CONTEXT_CHARS)
    const score = (prefix ? commonSuffixLength(before, prefix) : 0) + (suffix ? commonPrefixLength(after, suffix) : 0)
    if (score > bestScore) {
      bestScore = score
      best = hit
    }
  }
  return { start: best, end: best + needle.length }
}

/**
 * 在已渲染的文档 DOM 里把锚点还原成真实 Range。
 *
 * 优先级：原始偏移直取 → 归一化文本检索（prefix/suffix 消歧）→ 指定页失败后跨页兜底。
 * 返回 null 时调用方退回历史 rects。
 */
export function resolveAnchorRange(
  container: HTMLElement,
  anchor: SelectionAnchor
): { pageEl: HTMLElement; range: Range } | null {
  const pages = Array.from(container.querySelectorAll<HTMLElement>('[data-page]'))
  if (pages.length === 0) return null
  const preferred = pages.find((page) => Number(page.dataset.page) === anchor.page_no)
  const ordered = preferred ? [preferred, ...pages.filter((page) => page !== preferred)] : pages
  const expected = normalizeWhitespace(anchor.text)

  let fallback: { pageEl: HTMLElement; range: Range } | null = null

  for (const pageEl of ordered) {
    const textRoot =
      anchor.kind === 'pdf_text' ? ((pageEl.querySelector('.textLayer') as HTMLElement | null) ?? pageEl) : pageEl
    const index = buildTextIndex(textRoot)

    // 1. 原始偏移直取：仅对本页有效（start/end 是页内偏移），采集与渲染结构一致时最精确
    if (pageEl === preferred && anchor.end > anchor.start && anchor.end <= index.raw.length) {
      const rawSlice = index.raw.slice(anchor.start, anchor.end)
      if (!expected || normalizeWhitespace(rawSlice) === expected) {
        const range = rangeFromPoints(index.rawPoints, anchor.start, anchor.end)
        if (range && !range.collapsed) return { pageEl, range }
      }
    }

    // 2. 归一化文本检索
    const located = locateInNormalized(index, anchor)
    if (located) {
      const range = rangeFromPoints(index.normPoints, located.start, located.end)
      if (range && !range.collapsed) {
        if (pageEl === preferred) return { pageEl, range }
        if (!fallback) fallback = { pageEl, range }
      }
    }
  }

  return fallback
}

/** 把 Range 换算成相对页面盒子的归一化矩形（0-1）。 */
export function rangeToAnchorRects(range: Range, pageEl: HTMLElement): AnchorRect[] {
  return normalizeRects(range, pageEl)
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
    if (rects.length >= MAX_RECTS) break
  }
  return rects
}

/**
 * 点击坐标命中哪条批注的高亮矩形。
 *
 * 高亮层本身 `pointer-events: none`（避免挡住文字选区），因此由文档容器接管点击后反算命中；
 * 多条重叠时取面积最小的一条（最精确）。
 */
export function pickAnchorAtPoint(
  container: HTMLElement,
  clientX: number,
  clientY: number,
  items: { id: string; page_no: number | null; rects: AnchorRect[] }[]
): string | null {
  let hitId: string | null = null
  let hitArea = Number.POSITIVE_INFINITY
  for (const item of items) {
    if (!item.page_no || item.rects.length === 0) continue
    const pageEl = container.querySelector<HTMLElement>(`[data-page="${item.page_no}"]`)
    if (!pageEl) continue
    const box = pageEl.getBoundingClientRect()
    for (const rect of item.rects) {
      const left = box.left + rect.x * box.width
      const top = box.top + rect.y * box.height
      const width = rect.w * box.width
      const height = rect.h * box.height
      if (clientX < left || clientX > left + width || clientY < top || clientY > top + height) continue
      const area = width * height
      if (area < hitArea) {
        hitArea = area
        hitId = item.id
      }
    }
  }
  return hitId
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
  const prefix = fullText.slice(Math.max(0, start - CONTEXT_CHARS), start)
  const suffix = fullText.slice(end, end + CONTEXT_CHARS)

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