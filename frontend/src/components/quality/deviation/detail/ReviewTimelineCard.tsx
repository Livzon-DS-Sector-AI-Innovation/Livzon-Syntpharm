'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { Button, Empty, Input, Modal, Timeline, Tooltip } from 'antd'
import { EditOutlined } from '@ant-design/icons'
import { FieldHint, StatusBadge } from '@/components/ui'
import { SEMANTIC } from '@/lib/design'
import { usePermission } from '@/hooks/usePermission'
import { updateDeviationReviewOpinion } from '@/actions/quality'
import type { DeviationLedgerDetail, DeviationReviewOpinion } from '@/types/quality'
import { PersonInline } from '../PersonInline'
import { SectionCard } from './SectionCard'
import { deviationReviewResultMeta } from '../status'

interface ReviewTimelineCardProps {
  ledgerId: string
  opinions: DeviationReviewOpinion[]
  onUpdated: (ledger: DeviationLedgerDetail) => void
}

export function ReviewTimelineCard({ ledgerId, opinions, onUpdated }: ReviewTimelineCardProps) {
  const { message } = useAppError()
  const { user, isSuperuser } = usePermission()
  const [editing, setEditing] = useState<{ index: number; opinion: DeviationReviewOpinion } | null>(null)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  // 与后端校验一致：仅意见作者本人或超管可编辑
  const canEdit = (opinion: DeviationReviewOpinion) =>
    isSuperuser || (!!user?.id && opinion.author_id === user.id)

  const openEdit = (index: number, opinion: DeviationReviewOpinion) => {
    setEditing({ index, opinion })
    setDraft(opinion.content ?? '')
  }

  const handleSave = async () => {
    if (!editing) return
    const content = draft.trim()
    if (!content) {
      message.warning('审核意见不能为空')
      return
    }
    if (content === (editing.opinion.content ?? '')) {
      setEditing(null)
      return
    }
    setSaving(true)
    const result = await updateDeviationReviewOpinion(ledgerId, editing.index, {
      content,
      create_time: editing.opinion.create_time ?? undefined,
      author_id: editing.opinion.author_id ?? undefined,
    })
    setSaving(false)
    if (result.code === 200 && result.data) {
      onUpdated(result.data)
      setEditing(null)
      message.success('审核意见已更新')
    } else {
      message.error(formatError(result))
    }
  }

  // 反序展示但保留原始下标（后端按详情数组下标定位意见）
  const rows = opinions.map((opinion, index) => ({ opinion, index })).reverse()
  return (
    <>
      <SectionCard
        section="review-timeline"
        badge={<span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">共 {rows.length} 次</span>}
      >
        {rows.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审核记录" />
        ) : (
          <Timeline
            items={rows.map(({ opinion, index }) => {
              const meta = deviationReviewResultMeta(opinion.result)
              const edited = (opinion.edit_count ?? 0) > 0
              return {
                color: meta.tone === 'brand' ? 'var(--brand-primary)' : SEMANTIC[meta.tone].base,
                content: (
                  <div className="flex flex-col gap-1 text-[length:var(--fs-body)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--color-ink)]">{opinion.step_label || opinion.step}</span>
                      <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                      <span className="flex flex-wrap items-center gap-1 text-[length:var(--fs-caption)] text-[var(--color-slate)]">
                        <PersonInline
                          person={{
                            id: opinion.author_id,
                            name: opinion.author_name,
                            avatar_url: opinion.author_avatar,
                          }}
                          avatarSize={20}
                        />
                        <span>· {formatTime(opinion.create_time)}</span>
                      </span>
                      {edited && (
                        <Tooltip
                          title={
                            <div className="whitespace-pre-wrap">
                              <div>
                                编辑于 {formatTime(opinion.edited_at)}
                                {opinion.edited_by_name ? ` · ${opinion.edited_by_name}` : ''}
                              </div>
                              {opinion.original_content && <div>原文：{opinion.original_content}</div>}
                            </div>
                          }
                        >
                          <span>
                            <StatusBadge tone="neutral">已编辑</StatusBadge>
                          </span>
                        </Tooltip>
                      )}
                      {canEdit(opinion) && (
                        <Button
                          type="link"
                          size="small"
                          icon={<EditOutlined />}
                          className="!px-1"
                          onClick={() => openEdit(index, opinion)}
                        >
                          编辑
                        </Button>
                      )}
                    </div>
                    {opinion.content && (
                      <p className="whitespace-pre-wrap break-words text-[length:var(--fs-body)] leading-5 text-[var(--color-slate)]">
                        {opinion.content}
                      </p>
                    )}
                  </div>
                ),
              }
            })}
          />
        )}
      </SectionCard>

      <Modal
        open={!!editing}
        title="编辑审核意见"
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        onOk={handleSave}
        onCancel={() => {
          if (!saving) setEditing(null)
        }}
      >
        <Input.TextArea
          rows={4}
          maxLength={2000}
          showCount
          value={draft}
          placeholder="请输入审核意见"
          onChange={(event) => setDraft(event.target.value)}
        />
        <FieldHint className="mt-2">
          仅修改文字内容，审核环节、结论与时间保持不变
          {editing?.opinion.is_override ? '；代审意见需保留原文前缀（如「【管理员代审】」）。' : '。'}
        </FieldHint>
      </Modal>
    </>
  )
}

function formatTime(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}
