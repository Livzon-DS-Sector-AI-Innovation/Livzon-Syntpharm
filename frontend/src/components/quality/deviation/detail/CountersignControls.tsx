'use client'

import { useState } from 'react'
import { Button, Modal } from 'antd'
import { PlusOutlined, RollbackOutlined } from '@ant-design/icons'
import { useAppError } from '@/components/common/AppErrorProvider'
import { PersonMultiSelect } from '@/components/common/PersonSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import { FieldHint, OverrideReasonField, StatusBadge } from '@/components/ui'
import { formatError } from '@/lib/errors'
import { addDeviationCountersign, withdrawDeviationCountersign } from '@/actions/quality'
import type { DeviationLedgerDetail } from '@/types/quality'

interface CountersignControlsProps {
  ledger: DeviationLedgerDetail
  onUpdated: (ledger: DeviationLedgerDetail) => void
  /** 所属环节：investigation 或审核环节 step */
  step: string
  /** 跨部门行部门名；非跨部门为 null */
  department?: string | null
  /** 当前查看人是否可发起加签/继续加签 */
  canAddSign: boolean
}

/**
 * 节点加签控制区：展示进行中的加签轮次（原审核人 + 加签人通过状态），
 * 支持发起/继续加签与撤回尚未处理的加签。
 */
export function CountersignControls({
  ledger,
  onUpdated,
  step,
  department = null,
  canAddSign,
}: CountersignControlsProps) {
  const { message } = useAppError()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<{ id: string; name: string }[]>([])
  const [overrideReason, setOverrideReason] = useState('')
  const [adding, setAdding] = useState(false)
  const [withdrawing, setWithdrawing] = useState<string | null>(null)

  const targetDepartment = department?.trim() || null
  const rounds = (ledger.countersigns ?? []).filter(
    (round) => round.step === step && (round.department ?? null) === targetDepartment,
  )
  if (rounds.length === 0 && !canAddSign) {
    return null
  }

  const handleAdd = async () => {
    if (selected.length === 0) {
      message.warning('请选择至少一名加签人')
      return
    }
    setAdding(true)
    const response = await addDeviationCountersign(ledger.id, {
      step,
      department: targetDepartment,
      user_ids: selected.map((person) => person.id),
      override_reason: overrideReason.trim() || undefined,
    })
    setAdding(false)
    if (response.code === 200 && response.data) {
      setOpen(false)
      setSelected([])
      setOverrideReason('')
      message.success('已发起加签，需原审核人与加签人均审核通过后流转')
      onUpdated(response.data)
    } else {
      message.error(formatError(response))
    }
  }

  const handleWithdraw = async (roundId: string) => {
    setWithdrawing(roundId)
    const response = await withdrawDeviationCountersign(ledger.id, roundId)
    setWithdrawing(null)
    if (response.code === 200 && response.data) {
      message.success('已撤回加签')
      onUpdated(response.data)
    } else {
      message.error(formatError(response))
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-[var(--color-surface-soft)] p-3">
      {rounds.map((round) => (
        <div key={round.id} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info">加签会签中</StatusBadge>
            <FieldHint>需原审核人与加签人均审核通过后，流程才进入下一环节。</FieldHint>
          </div>
          <ul className="flex flex-col gap-1.5">
            {(round.approvers ?? []).map((approver) => (
              <li key={approver.user_id} className="flex flex-wrap items-center gap-2">
                <UserLabel name={approver.name} src={approver.avatar_url} avatarSize={20} />
                <StatusBadge tone={approver.kind === 'original' ? 'info' : 'neutral'}>
                  {approver.kind === 'original' ? '原审核人' : '加签人'}
                </StatusBadge>
                <StatusBadge
                  tone={approver.state === 'approved' ? 'success' : approver.state === 'rejected' ? 'error' : 'warning'}
                >
                  {approver.state === 'approved' ? '已通过' : approver.state === 'rejected' ? '已退回' : '待审核'}
                </StatusBadge>
                {approver.content && (
                  <span className="text-[length:var(--fs-caption)] text-[var(--color-slate)]">
                    意见：{approver.content}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {(round.can_withdraw === true || canAddSign) && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {round.can_withdraw === true && (
                <Button
                  size="small"
                  danger
                  icon={<RollbackOutlined />}
                  loading={withdrawing === round.id}
                  onClick={() => handleWithdraw(round.id)}
                >
                  撤回加签
                </Button>
              )}
              {canAddSign && (
                <Button size="small" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
                  继续加签
                </Button>
              )}
            </div>
          )}
        </div>
      ))}
      {rounds.length === 0 && canAddSign && (
        <div className="flex justify-end">
          <Button size="small" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
            加签
          </Button>
        </div>
      )}
      <Modal
        open={open}
        title="加签：增加审核人"
        okText="确认加签"
        cancelText="取消"
        okButtonProps={{ loading: adding }}
        onOk={handleAdd}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <div className="flex flex-col gap-3">
          <FieldHint>加签后需原审核人与加签人均审核通过，流程才进入下一环节。</FieldHint>
          <PersonMultiSelect
            value={selected.map((person) => person.id)}
            labels={selected.map((person) => person.name)}
            placeholder="搜索姓名选择加签人，可多选"
            onChange={(persons) => setSelected(persons)}
          />
          {ledger.viewer_is_superuser && (
            <OverrideReasonField value={overrideReason} onChange={setOverrideReason} roleLabel="本环节处理人" />
          )}
        </div>
      </Modal>
    </div>
  )
}
