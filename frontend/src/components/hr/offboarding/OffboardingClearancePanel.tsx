'use client'

import { useState } from 'react'
import { Button, Checkbox, Form, Input, Modal, Space, Typography } from 'antd'
import { CheckCircleOutlined, RollbackOutlined, StopOutlined, UserSwitchOutlined } from '@ant-design/icons'

import { ErrorAlert } from '@/components/common/ErrorAlert'
import { PersonSelect } from '@/components/common/PersonSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import { SectionCard, StatusBadge } from '@/components/ui'
import { disableOffboardingErpAccountAction, patchOffboardingClearanceAction } from '@/actions/hr'
import { getStatusMeta, OFFBOARDING_CLEARANCE_STATUS } from '@/lib/hr/offboarding-status'
import type {
  OffboardingAccountDisableRecord,
  OffboardingClearanceItem,
} from '@/types/hr'

interface OffboardingClearancePanelProps {
  flowStatus: string
  items: OffboardingClearanceItem[]
  canClearance: boolean
  canManage: boolean
  onChanged: () => Promise<void> | void
}

function formatTime(val: string | null | undefined): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

export default function OffboardingClearancePanel({
  flowStatus,
  items,
  canClearance,
  canManage,
  onChanged,
}: OffboardingClearancePanelProps) {
  const [error, setError] = useState<unknown>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [signTarget, setSignTarget] = useState<OffboardingClearanceItem | null>(null)
  const [rejectTarget, setRejectTarget] = useState<OffboardingClearanceItem | null>(null)
  const [assignTarget, setAssignTarget] = useState<OffboardingClearanceItem | null>(null)
  const [accountTarget, setAccountTarget] = useState<OffboardingClearanceItem | null>(null)
  const [accountDraft, setAccountDraft] = useState<OffboardingAccountDisableRecord[]>([])

  const [signForm] = Form.useForm<{ remark?: string }>()
  const [rejectForm] = Form.useForm<{ remark: string }>()
  const [assignForm] = Form.useForm<{ assignee_user_id?: string; assignee_name?: string; remark?: string }>()

  const isClosed = flowStatus === 'closed' || flowStatus === 'archived' || flowStatus === 'withdrawn'

  const handleSign = async (values: { remark?: string }) => {
    if (!signTarget) return
    setError(null)
    setBusyId(signTarget.id)
    try {
      await patchOffboardingClearanceAction(signTarget.id, {
        action: 'sign',
        remark: values.remark,
      })
      setSignTarget(null)
      signForm.resetFields()
      await onChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusyId(null)
    }
  }

  const handleReject = async (values: { remark: string }) => {
    if (!rejectTarget) return
    setError(null)
    setBusyId(rejectTarget.id)
    try {
      await patchOffboardingClearanceAction(rejectTarget.id, {
        action: 'reject_back',
        remark: values.remark,
      })
      setRejectTarget(null)
      rejectForm.resetFields()
      await onChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusyId(null)
    }
  }

  const handleAssign = async (values: { assignee_user_id?: string; assignee_name?: string; remark?: string }) => {
    if (!assignTarget) return
    setError(null)
    setBusyId(assignTarget.id)
    try {
      await patchOffboardingClearanceAction(assignTarget.id, {
        action: 'assign',
        assignee_user_id: values.assignee_user_id || undefined,
        assignee_name: values.assignee_name || undefined,
        remark: values.remark,
      })
      setAssignTarget(null)
      assignForm.resetFields()
      await onChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusyId(null)
    }
  }

  const handleDisableErp = async (item: OffboardingClearanceItem) => {
    setError(null)
    setBusyId(item.id)
    try {
      await disableOffboardingErpAccountAction(item.id)
      await onChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusyId(null)
    }
  }

  const handleSaveAccounts = async () => {
    if (!accountTarget) return
    setError(null)
    setBusyId(accountTarget.id)
    try {
      await patchOffboardingClearanceAction(accountTarget.id, {
        action: 'update_accounts',
        account_disable_records: accountDraft.map((row) => ({
          ...row,
          disabled_at: row.disabled ? row.disabled_at || new Date().toISOString() : null,
        })),
      })
      setAccountTarget(null)
      await onChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <SectionCard title="物资清退 10 节点（串行签字）">
      {Boolean(error) && (
        <div className="mb-4">
          <ErrorAlert error={error} />
        </div>
      )}

      {items.length === 0 ? (
        <Typography.Text type="secondary">审批通过进入待交接后自动生成 10 项清退节点。</Typography.Text>
      ) : (
        <div className="space-y-3">
          {items.map((item, idx) => {
            const meta = getStatusMeta(OFFBOARDING_CLEARANCE_STATUS, item.status)
            const prevSigned = idx === 0 ? true : Boolean(items[idx - 1]?.signed)
            const canActSign = canClearance && !isClosed && !item.signed

            return (
              <div
                key={item.id}
                className="rounded-lg bg-[var(--color-surface-soft)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-[var(--text-primary)]">
                      {item.seq}. {item.node_name}
                    </span>
                    <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                    {item.assignee_name ? (
                      <UserLabel name={item.assignee_name} avatarSize="small" />
                    ) : (
                      <Typography.Text type="secondary">待指定责任人</Typography.Text>
                    )}
                  </div>

                  <Space size="small" wrap>
                    {canManage && !isClosed && (
                      <Button
                        size="small"
                        icon={<UserSwitchOutlined />}
                        onClick={() => {
                          setAssignTarget(item)
                          assignForm.setFieldsValue({
                            assignee_user_id: item.assignee_user_id ?? undefined,
                            assignee_name: item.assignee_name ?? undefined,
                            remark: item.remark ?? undefined,
                          })
                        }}
                      >
                        改责任人
                      </Button>
                    )}
                    {item.supports_account_disable && canClearance && !isClosed && (
                      <>
                        <Button
                          size="small"
                          danger
                          icon={<StopOutlined />}
                          loading={busyId === item.id}
                          onClick={() => handleDisableErp(item)}
                        >
                          停用 ERP 账号
                        </Button>
                        <Button
                          size="small"
                          onClick={() => {
                            setAccountTarget(item)
                            setAccountDraft(
                              (item.account_disable_records ?? []).map((r) => ({ ...r })),
                            )
                          }}
                        >
                          维护停用清单
                        </Button>
                      </>
                    )}
                    {canActSign && (
                      <Button
                        size="small"
                        type="primary"
                        icon={<CheckCircleOutlined />}
                        loading={busyId === item.id}
                        disabled={!prevSigned}
                        onClick={() => {
                          setSignTarget(item)
                          signForm.resetFields()
                        }}
                      >
                        签字确认
                      </Button>
                    )}
                    {canManage && !isClosed && item.signed && (
                      <Button
                        size="small"
                        icon={<RollbackOutlined />}
                        onClick={() => {
                          setRejectTarget(item)
                          rejectForm.resetFields()
                        }}
                      >
                        退回
                      </Button>
                    )}
                  </Space>
                </div>

                <div className="mt-2 flex flex-wrap gap-4 text-[var(--text-tertiary)]">
                  <span>进入：{formatTime(item.entered_at)}</span>
                  <span>期限：{formatTime(item.deadline_at)}</span>
                  {item.signed && (
                    <span>
                      签字：{item.signer_name || '—'}（{formatTime(item.signed_at)}）
                    </span>
                  )}
                  {!prevSigned && !item.signed && (
                    <span className="text-[var(--sem-warning)]">需等待第 {item.seq - 1} 节点完成签字</span>
                  )}
                  {item.remark && <span>备注：{item.remark}</span>}
                </div>

                {item.supports_account_disable && (item.account_disable_records ?? []).length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {(item.account_disable_records ?? []).map((rec) => (
                      <div key={rec.system} className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-primary)]">{rec.system}</span>
                        <StatusBadge tone={rec.disabled ? 'success' : 'warning'}>
                          {rec.disabled ? '已停用' : '待停用'}
                        </StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <Modal
        title={signTarget ? `确认签字：${signTarget.node_name}` : '确认签字'}
        open={Boolean(signTarget)}
        onCancel={() => setSignTarget(null)}
        onOk={() => signForm.submit()}
        confirmLoading={Boolean(signTarget && busyId === signTarget.id)}
      >
        <Form form={signForm} layout="vertical" onFinish={handleSign}>
          <Form.Item name="remark" label="签字备注">
            <Input.TextArea rows={3} placeholder="选填：交接说明" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={rejectTarget ? `退回清退节点：${rejectTarget.node_name}` : '退回'}
        open={Boolean(rejectTarget)}
        onCancel={() => setRejectTarget(null)}
        onOk={() => rejectForm.submit()}
        confirmLoading={Boolean(rejectTarget && busyId === rejectTarget.id)}
      >
        <Form form={rejectForm} layout="vertical" onFinish={handleReject}>
          <Form.Item name="remark" label="退回原因" rules={[{ required: true, message: '请填写退回原因' }]}>
            <Input.TextArea rows={3} placeholder="例：门禁卡未归还" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={assignTarget ? `指定责任人：${assignTarget.node_name}` : '指定责任人'}
        open={Boolean(assignTarget)}
        onCancel={() => setAssignTarget(null)}
        onOk={() => assignForm.submit()}
        confirmLoading={Boolean(assignTarget && busyId === assignTarget.id)}
      >
        <Form form={assignForm} layout="vertical" onFinish={handleAssign}>
          <Form.Item name="assignee_user_id" label="责任人">
            <PersonSelect
              placeholder="搜索选择责任人"
              label={assignTarget?.assignee_name ?? undefined}
            />
          </Form.Item>
          <Form.Item name="remark" label="调整备注">
            <Input.TextArea rows={2} placeholder="选填" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="分系统账号停用回写"
        open={Boolean(accountTarget)}
        onCancel={() => setAccountTarget(null)}
        onOk={handleSaveAccounts}
        confirmLoading={Boolean(accountTarget && busyId === accountTarget.id)}
      >
        <div className="space-y-3">
          {accountDraft.map((rec, idx) => (
            <div key={rec.system} className="rounded-lg bg-[var(--color-surface-soft)] p-3">
              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={Boolean(rec.disabled)}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setAccountDraft((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, disabled: checked } : row)),
                    )
                  }}
                >
                  {rec.system}
                </Checkbox>
                <Typography.Text type="secondary">
                  {rec.disabled ? formatTime(rec.disabled_at) : '未停用'}
                </Typography.Text>
              </div>
              <Input
                className="mt-2"
                size="small"
                value={rec.remark ?? ''}
                placeholder="豁免或停用备注"
                onChange={(e) => {
                  const val = e.target.value
                  setAccountDraft((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, remark: val } : row)),
                  )
                }}
              />
            </div>
          ))}
        </div>
      </Modal>
    </SectionCard>
  )
}
