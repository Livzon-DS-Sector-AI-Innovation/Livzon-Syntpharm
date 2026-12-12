'use client'
import { formatError } from '@/lib/errors'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Avatar,
  Button,
  Empty,
  Input,
  Popconfirm,
  Segmented,
  Spin,
  Tooltip,
} from 'antd'
import { CheckCircleOutlined, DeleteOutlined, ReloadOutlined, SendOutlined } from '@ant-design/icons'
import {
  createDeviationAttachmentComment,
  deleteDeviationAttachmentComment,
  updateDeviationAttachmentComment,
} from '@/actions/quality'
import { usePermission } from '@/hooks/usePermission'
import { fetchDeviationAttachmentComments } from '@/lib/api/client/quality'
import type { DeviationAttachmentAnchor, DeviationAttachmentComment } from '@/types/quality'
import type { HighlightAnchor } from './DocumentViewer'
import type { SelectionAnchor } from './documentAnchor'

interface AttachmentCommentPanelProps {
  ledgerId: string
  fileId: string
  /** 左侧预览当前页，作为新增批注的默认页码 */
  activePage: number
  /** 偏差已关闭 / 已取消：批注只读 */
  frozen: boolean
  /** 左侧文档当前选区（选中段落/句子即带锚点提交） */
  selection?: SelectionAnchor | null
  /** 当前被点选的批注 id（卡片强调并滚入视口） */
  activeCommentId?: string | null
  /** 点击批注卡片：由抽屉统一处理定位与连线 */
  onSelect?: (comment: DeviationAttachmentComment) => void
  /** 批注列表变化时回传高亮锚点，供文档层绘制 */
  onHighlightChange?: (items: HighlightAnchor[]) => void
  onCountChange?: (openCount: number, total: number) => void
}

type CommentFilter = 'all' | 'open'

/** 后端锚点字段可空，统一补齐成前端重锚所需结构 */
function toSelectionAnchor(anchor: DeviationAttachmentAnchor | null | undefined): SelectionAnchor | null {
  if (!anchor) return null
  return {
    page_no: anchor.page_no,
    kind: anchor.kind,
    text: anchor.text ?? '',
    prefix: anchor.prefix ?? '',
    suffix: anchor.suffix ?? '',
    start: anchor.start ?? 0,
    end: anchor.end ?? 0,
    fingerprint: anchor.fingerprint ?? '',
    rects: (anchor.rects ?? []).map((rect) => ({ x: rect.x, y: rect.y, w: rect.w, h: rect.h })),
    scale: anchor.scale ?? 1,
  }
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function CommentCard({
  comment,
  canDelete,
  frozen,
  active,
  onToggleStatus,
  onDelete,
  onSelect,
}: {
  comment: DeviationAttachmentComment
  canDelete: boolean
  frozen: boolean
  active: boolean
  onToggleStatus: (comment: DeviationAttachmentComment) => void
  onDelete: (comment: DeviationAttachmentComment) => void
  onSelect?: (comment: DeviationAttachmentComment) => void
}) {
  const resolved = comment.status === 'resolved'
  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    // 卡片内的操作按钮不触发定位
    if ((event.target as HTMLElement).closest('button, a, .ant-popover')) return
    onSelect?.(comment)
  }
  return (
    <div
      data-comment-id={comment.id}
      data-active={active ? 'true' : 'false'}
      className={`group relative mb-2 cursor-pointer rounded-md border px-3 py-2.5 text-left transition-all duration-150 ${
        active
          ? 'border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)]'
          : 'border-transparent bg-[var(--color-surface-soft)] hover:relative hover:z-[1] hover:bg-white hover:shadow-panel'
      } ${resolved ? 'opacity-70' : ''}`}
      onClick={handleClick}
    >
      <span
        className={`absolute left-0 top-2.5 h-4 w-[2px] rounded-full transition-all duration-150 ${
          active
            ? 'h-[calc(100%-20px)] bg-[var(--sem-warning)]'
            : resolved
              ? 'bg-[var(--color-success,var(--sem-success))]'
              : 'bg-[var(--color-primary,var(--brand-primary))]'
        }`}
      />
      <div className="flex items-center gap-2">
        <Avatar size={24} src={comment.author_avatar || undefined} className="shrink-0 bg-[var(--brand-primary)] text-[length:var(--fs-caption)]">
          {(comment.author_name || '?').slice(0, 1)}
        </Avatar>
        <span className="text-[length:var(--fs-body)] font-medium text-[var(--color-ink)]">
          {comment.author_name || '未知用户'}
        </span>
        <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">{formatTime(comment.created_at)}</span>
        <span className="ml-auto flex items-center gap-1">
          {comment.page_no ? (
            <span className="rounded bg-[var(--color-fill)] px-1.5 py-0.5 text-[length:var(--fs-caption)] text-[var(--color-slate)]">
              P{comment.page_no}
            </span>
          ) : null}
          {resolved ? (
            <span className="rounded bg-[var(--sem-success-bg)] px-1.5 py-0.5 text-[length:var(--fs-caption)] text-[var(--sem-success)]">已解决</span>
          ) : (
            <span className="rounded border border-[var(--sem-warning-bd)] px-1.5 py-0.5 text-[length:var(--fs-caption)] text-[var(--sem-warning)]">待处理</span>
          )}
        </span>
      </div>
      {(comment.anchor?.text || comment.anchor_text) && (
        <p className="mt-1.5 break-words border-l-2 border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-2 py-1 pl-8 text-[length:var(--fs-caption)] text-[var(--sem-warning)]">
          「{(comment.anchor?.text || comment.anchor_text)?.slice(0, 160)}」
        </p>
      )}
      <p
        className={`mt-1.5 whitespace-pre-wrap break-words pl-8 text-[length:var(--fs-body)] leading-[1.6] ${
          resolved ? 'text-[var(--color-stone)]' : 'text-[var(--color-slate)]'
        }`}
      >
        {comment.content}
      </p>
      {!frozen && (
        <div className="mt-1 flex items-center justify-end gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
          <Button type="text" size="small" onClick={() => onToggleStatus(comment)} className="!text-[length:var(--fs-caption)]">
            {resolved ? <ReloadOutlined /> : <CheckCircleOutlined />}
            <span className="ml-1">{resolved ? '重新打开' : '标记已解决'}</span>
          </Button>
          {canDelete && (
            <Popconfirm
              title="删除这条批注？"
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => onDelete(comment)}
            >
              <Button type="text" size="small" danger icon={<DeleteOutlined />} className="!text-[length:var(--fs-caption)]">
                删除
              </Button>
            </Popconfirm>
          )}
        </div>
      )}
    </div>
  )
}

/** 附件批注侧栏：列表 + 状态流转 + 新增输入。 */
export function AttachmentCommentPanel({
  ledgerId,
  fileId,
  activePage,
  frozen,
  selection,
  activeCommentId,
  onSelect,
  onHighlightChange,
  onCountChange,
}: AttachmentCommentPanelProps) {
  const { message } = useAppError()
  const { user, isSuperuser } = usePermission()
  const [filter, setFilter] = useState<CommentFilter>('all')
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  // 有选区时以选区页码为准，否则挂左侧正在浏览的页
  const pageNo = selection?.page_no ?? (activePage > 0 ? activePage : null)

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['deviation-attachment-comments', ledgerId, fileId],
    queryFn: () => fetchDeviationAttachmentComments(ledgerId, fileId),
    staleTime: 10_000,
  })

  const comments = useMemo(() => data?.items ?? [], [data])
  const openCount = data?.open_count ?? 0
  const total = data?.total ?? comments.length

  useEffect(() => {
    onCountChange?.(openCount, total)
  }, [onCountChange, openCount, total])

  useEffect(() => {
    onHighlightChange?.(
      comments
        .filter((item) => item.status === 'open' && item.page_no)
        .map((item) => ({
          id: item.id,
          page_no: item.page_no ?? null,
          anchor: toSelectionAnchor(item.anchor),
          rects: (item.anchor?.rects ?? []).map((rect) => ({ x: rect.x, y: rect.y, w: rect.w, h: rect.h })),
        })),
    )
  }, [comments, onHighlightChange])

  // 激活批注：在批注列表内部滚动到可见位置（不动整页）
  useEffect(() => {
    if (!activeCommentId) return
    const list = listRef.current
    if (!list) return
    const card = list.querySelector<HTMLElement>(`[data-comment-id="${activeCommentId}"]`)
    if (!card) return
    const cardBox = card.getBoundingClientRect()
    const listBox = list.getBoundingClientRect()
    const margin = 8
    if (cardBox.top < listBox.top + margin) {
      list.scrollTo({ top: list.scrollTop + cardBox.top - listBox.top - margin, behavior: 'smooth' })
    } else if (cardBox.bottom > listBox.bottom - margin) {
      list.scrollTo({ top: list.scrollTop + cardBox.bottom - listBox.bottom + margin, behavior: 'smooth' })
    }
  }, [activeCommentId])

  const visibleComments = useMemo(
    () => (filter === 'open' ? comments.filter((item) => item.status === 'open') : comments),
    [comments, filter],
  )

  // 删除仅限作者本人或超管，与后端校验一致
  const currentUserId = user?.id
  const canDelete = (comment: DeviationAttachmentComment) =>
    isSuperuser || (!!currentUserId && comment.author_id === currentUserId)

  const handleSubmit = useCallback(async () => {
    const content = draft.trim()
    if (!content || pending || frozen) return
    setPending(true)
    const result = await createDeviationAttachmentComment(ledgerId, fileId, {
      content,
      page_no: pageNo,
      ...(selection ? { anchor: selection } : {}),
    })
    setPending(false)
    if (result.code !== 200 || !result.data) {
      message.error(formatError({ message: result.message }, '批注提交失败'))
      return
    }
    setDraft('')
    message.success('批注已添加')
    await refetch()
  }, [draft, fileId, frozen, ledgerId, message, pageNo, pending, refetch, selection])

  const handleToggleStatus = useCallback(
    async (comment: DeviationAttachmentComment) => {
      const result = await updateDeviationAttachmentComment(ledgerId, fileId, comment.id, {
        status: comment.status === 'open' ? 'resolved' : 'open',
      })
      if (result.code !== 200) {
        message.error(formatError({ message: result.message }, '批注更新失败'))
        return
      }
      await refetch()
    },
    [fileId, ledgerId, message, refetch],
  )

  const handleDelete = useCallback(
    async (comment: DeviationAttachmentComment) => {
      const result = await deleteDeviationAttachmentComment(ledgerId, fileId, comment.id)
      if (result.code !== 200) {
        message.error(formatError({ message: result.message }, '批注删除失败'))
        return
      }
      message.success('批注已删除')
      await refetch()
    },
    [fileId, ledgerId, message, refetch],
  )

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="text-[length:var(--fs-title)] font-semibold text-[var(--color-ink)]">文档批注</span>
          <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">
            待处理 {openCount} · 全部 {total}
          </span>
        </div>
        <Segmented<CommentFilter>
          size="small"
          value={filter}
          onChange={setFilter}
          options={[
            { label: '全部', value: 'all' },
            { label: '待处理', value: 'open' },
          ]}
        />
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {isLoading ? (
          <div className="flex h-32 items-center justify-center">
            <Spin size="small" />
          </div>
        ) : isError ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={<span className="text-[length:var(--fs-caption)]">批注加载失败</span>}
          >
            <Button size="small" onClick={() => void refetch()}>
              重试
            </Button>
          </Empty>
        ) : visibleComments.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <div className="text-[length:var(--fs-body)] text-[var(--color-slate)]">
              {filter === 'open' ? '没有待处理的批注' : '还没有批注'}
            </div>
            <div className="mt-1 text-[length:var(--fs-caption)] leading-relaxed text-[var(--color-stone)]">
              看到需要修改的地方，在下方输入意见即可，批注会挂在当前附件上并默认记录页码
            </div>
          </div>
        ) : (
          visibleComments.map((comment) => (
            <CommentCard
              key={comment.id}
              comment={comment}
              canDelete={canDelete(comment)}
              frozen={frozen}
              active={comment.id === activeCommentId}
              onToggleStatus={handleToggleStatus}
              onDelete={handleDelete}
              onSelect={onSelect}
            />
          ))
        )}
      </div>

      <div className="border-t border-[var(--color-hairline)] px-3 py-3">
        {frozen ? (
          <div className="rounded-md bg-[var(--color-surface-soft)] px-3 py-3 text-center text-[length:var(--fs-caption)] text-[var(--color-stone)]">
            偏差已关闭，批注仅供查阅
          </div>
        ) : (
          <>
            {selection && (
              <div className="mb-2 rounded border-l-2 border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-2 py-1 text-[length:var(--fs-caption)] text-[var(--sem-warning)]">
                已选中第 {selection.page_no} 页：「{selection.text.slice(0, 120)}」
              </div>
            )}
            <Input.TextArea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="输入批注，Ctrl/⌘ + Enter 快速提交"
              autoSize={{ minRows: 3, maxRows: 6 }}
              maxLength={2000}
              showCount
              disabled={pending}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                  event.preventDefault()
                  void handleSubmit()
                }
              }}
            />
            <div className="mt-2 flex items-center justify-between">
              <Tooltip title="批注默认记录左侧当前浏览页">
                <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">
                  {pageNo ? `关联第 ${pageNo} 页` : '不关联页码'}
                </span>
              </Tooltip>
              <Button
                type="primary"
                size="small"
                icon={<SendOutlined />}
                loading={pending}
                disabled={!draft.trim()}
                onClick={() => void handleSubmit()}
              >
                添加批注
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default AttachmentCommentPanel