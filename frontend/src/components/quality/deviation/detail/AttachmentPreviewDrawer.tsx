'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Drawer, Tabs, Tooltip } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import type { DeviationAttachment, DeviationAttachmentComment } from '@/types/quality'
import {
  deviationAttachmentDownloadUrl,
  deviationAttachmentPreviewUrl,
} from '@/lib/api/client/quality'
import { AttachmentCommentPanel } from './AttachmentCommentPanel'
import { DocumentViewer, type ActiveHighlightRect, type HighlightAnchor } from './DocumentViewer'
import type { SelectionAnchor } from './documentAnchor'

interface AttachmentPreviewDrawerProps {
  open: boolean
  ledgerId: string
  attachment: DeviationAttachment | null
  /** 偏差已关闭 / 已取消：批注只读 */
  frozen: boolean
  onClose: () => void
  onCommentCountChange?: (fileId: string, openCount: number, total: number) => void
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i
/** 连线在卡片上的落点距卡片顶部的偏移 */
const CARD_ANCHOR_OFFSET = 28
/** 稳定的空数组：避免每次渲染传入新引用导致高亮层重复重建 */
const EMPTY_HIGHLIGHTS: HighlightAnchor[] = []

function describeType(fileName: string): string {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.pdf')) return 'PDF'
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) return 'Word'
  if (IMAGE_EXT.test(lower)) return '图片'
  return '文件'
}

function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1023px)')
    const update = () => setNarrow(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return narrow
}

/** 批注卡片 → 正文高亮的指引线（容器坐标） */
interface ConnectorPath {
  path: string
  targetX: number
  targetY: number
}

/**
 * 附件预览抽屉：左侧文档渲染，右侧文档批注。
 *
 * 批注与流程审核意见（review_opinions）完全分离，仅用于文档评审协作。
 * 点击批注卡片后用一条 SVG 曲线把它指向正文高亮区域（Word 批注气泡式指引线）。
 */
export function AttachmentPreviewDrawer({
  open,
  ledgerId,
  attachment,
  frozen,
  onClose,
  onCommentCountChange,
}: AttachmentPreviewDrawerProps) {
  const narrow = useNarrowViewport()
  const containerRef = useRef<HTMLDivElement>(null)
  const [pageInfo, setPageInfo] = useState<{ page: number; count: number }>({ page: 1, count: 0 })
  const [mobileTab, setMobileTab] = useState<'document' | 'comments'>('document')
  const [selection, setSelection] = useState<SelectionAnchor | null>(null)
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null)
  const [activeRect, setActiveRect] = useState<ActiveHighlightRect | null>(null)
  const [focusAnchor, setFocusAnchor] = useState<{
    anchorId: string | null
    page_no: number | null
    nonce: number
  } | null>(null)
  const [highlightState, setHighlightState] = useState<{ fileId: string; items: HighlightAnchor[] }>({
    fileId: '',
    items: [],
  })
  const [connector, setConnector] = useState<ConnectorPath | null>(null)
  const [geometryTick, setGeometryTick] = useState(0)

  const handleActivePageChange = useCallback((page: number, count: number) => {
    setPageInfo((prev) => (prev.page === page && prev.count === count ? prev : { page, count }))
  }, [])

  const handleSelect = useCallback(
    (comment: DeviationAttachmentComment) => {
      setActiveCommentId(comment.id)
      setFocusAnchor({
        anchorId: comment.id,
        page_no: comment.page_no ?? null,
        nonce: Date.now(),
      })
      // 窄屏文档与批注分页展示，点击批注直接带回文档页
      if (narrow) setMobileTab('document')
    },
    [narrow],
  )

  const fileId = attachment?.file_id ?? ''
  const fileName = attachment?.file_name ?? ''

  const previewUrl = useMemo(
    () => deviationAttachmentPreviewUrl(ledgerId, fileId),
    [fileId, ledgerId],
  )
  const downloadUrl = useMemo(
    () => deviationAttachmentDownloadUrl(ledgerId, fileId),
    [fileId, ledgerId],
  )

  const handleCountChange = useCallback(
    (openCount: number, total: number) => {
      if (fileId) onCommentCountChange?.(fileId, openCount, total)
    },
    [fileId, onCommentCountChange],
  )

  const handleHighlightChange = useCallback(
    (items: HighlightAnchor[]) => {
      setHighlightState({ fileId, items })
    },
    [fileId],
  )

  // 切换附件时旧文件的高亮不能套到新文档上，按 fileId 直接丢弃
  const highlightAnchors = highlightState.fileId === fileId ? highlightState.items : EMPTY_HIGHLIGHTS

  // 文档滚动 / 批注列表滚动 / 容器尺寸变化：重新计算连线端点
  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        setGeometryTick((tick) => tick + 1)
      })
    }
    container.addEventListener('scroll', schedule, true)
    const observer = new ResizeObserver(schedule)
    observer.observe(container)
    window.addEventListener('resize', schedule)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', schedule, true)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [narrow])

  useEffect(() => {
    const container = containerRef.current
    if (!container || narrow || !activeCommentId || !activeRect) {
      setConnector(null)
      return
    }
    const card = container.querySelector<HTMLElement>(`[data-comment-id="${activeCommentId}"]`)
    if (!card) {
      setConnector(null)
      return
    }
    const box = container.getBoundingClientRect()
    const cardBox = card.getBoundingClientRect()

    // 任一端滚出内容区就不画线，避免线跑到容器外
    const cardVisible = cardBox.bottom > box.top && cardBox.top < box.bottom
    const highlightVisible = activeRect.top + activeRect.height > box.top && activeRect.top < box.bottom
    if (!cardVisible || !highlightVisible) {
      setConnector(null)
      return
    }

    const startX = cardBox.left - box.left
    const startY = cardBox.top - box.top + Math.min(CARD_ANCHOR_OFFSET, cardBox.height / 2)
    const targetX = activeRect.left + activeRect.width - box.left
    const targetY = activeRect.top + activeRect.height / 2 - box.top
    const inside =
      startX > 0 && startX < box.width && targetX > 0 && targetX < startX && targetY > 0 && targetY < box.height
    if (!inside) {
      setConnector(null)
      return
    }

    const round = (value: number) => Math.round(value * 10) / 10
    setConnector({
      path: `M ${round(startX)} ${round(startY)} C ${round(startX - 48)} ${round(startY)}, ${round(
        targetX + 48
      )} ${round(targetY)}, ${round(targetX)} ${round(targetY)}`,
      targetX: round(targetX),
      targetY: round(targetY),
    })
  }, [activeCommentId, activeRect, narrow, geometryTick])

  const viewer = attachment ? (
    <DocumentViewer
      key={`${fileId}`}
      previewUrl={previewUrl}
      downloadUrl={downloadUrl}
      fileName={fileName}
      onActivePageChange={handleActivePageChange}
      onSelectAnchor={setSelection}
      highlightAnchors={highlightAnchors}
      activeAnchorId={activeCommentId}
      focusAnchor={focusAnchor}
      onPickAnchor={setActiveCommentId}
      onActiveRectChange={setActiveRect}
    />
  ) : null

  const panel = attachment ? (
    <AttachmentCommentPanel
      key={`comments-${fileId}`}
      ledgerId={ledgerId}
      fileId={fileId}
      activePage={pageInfo.count > 0 ? pageInfo.page : 0}
      frozen={frozen}
      selection={selection}
      activeCommentId={activeCommentId}
      onSelect={handleSelect}
      onHighlightChange={handleHighlightChange}
      onCountChange={handleCountChange}
    />
  ) : null

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size={narrow ? '100%' : 'min(1180px, 96vw)'}
      placement="right"
      destroyOnHidden
      closable={false}
      styles={{ body: { padding: 0, height: '100%', overflow: 'hidden' } }}
      title={
        <div className="flex items-center gap-3 pr-2">
          <span className="max-w-[46%] truncate text-[length:var(--fs-title)] font-semibold text-[var(--color-ink)]">
            {fileName || '文档预览'}
          </span>
          <span className="rounded bg-[var(--color-fill)] px-1.5 py-0.5 text-[length:var(--fs-caption)] text-[var(--color-slate)]">
            {describeType(fileName)}
          </span>
          {pageInfo.count > 0 && (
            <Tooltip title="左侧当前浏览页，新增批注会自动带上该页码">
              <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">
                {pageInfo.page} / {pageInfo.count}
              </span>
            </Tooltip>
          )}
          <span className="ml-auto flex items-center gap-2">
            <a href={downloadUrl} target="_blank" rel="noreferrer">
              <Button size="small" icon={<DownloadOutlined />}>
                下载
              </Button>
            </a>
            <Button size="small" type="text" onClick={onClose}>
              关闭
            </Button>
          </span>
        </div>
      }
    >
      {narrow ? (
        <Tabs
          activeKey={mobileTab}
          onChange={(key) => setMobileTab(key as 'document' | 'comments')}
          className="h-full px-3 [&_.ant-tabs-content]:h-full"
          items={[
            { key: 'document', label: '文档', children: <div className="h-[calc(100vh-140px)]">{viewer}</div> },
            {
              key: 'comments',
              label: '批注',
              children: <div className="h-[calc(100vh-140px)]">{panel}</div>,
            },
          ]}
        />
      ) : (
        <div ref={containerRef} className="relative flex h-full min-h-0">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1">{viewer}</div>
          </div>
          <div className="w-[320px] shrink-0 border-l border-[var(--color-hairline)]">{panel}</div>
          {connector && (
            <svg className="pointer-events-none absolute inset-0 z-30 h-full w-full" aria-hidden>
              <path
                d={connector.path}
                fill="none"
                stroke="var(--sem-warning)"
                strokeWidth={1.2}
                strokeDasharray="4 3"
                strokeLinecap="round"
              />
              <circle cx={connector.targetX} cy={connector.targetY} r={3} fill="var(--sem-warning)" />
              <circle cx={connector.targetX} cy={connector.targetY} r={6} fill="none" stroke="var(--sem-warning)" opacity={0.35} />
            </svg>
          )}
        </div>
      )}
    </Drawer>
  )
}

export default AttachmentPreviewDrawer