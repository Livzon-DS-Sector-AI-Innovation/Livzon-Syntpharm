'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import {
  Form,
  Modal,
  Segmented,
  Select,
  Typography,
} from 'antd'
import PersonSelect from '@/components/common/PersonSelect'
import { createGrant, grantAllUsers } from '@/actions/permission'
import type { RoleDetail } from '@/types/permission'

const { Text } = Typography

type GrantMode = 'person' | 'all'

const MODE_OPTIONS = [
  { value: 'person', label: '指定员工' },
  { value: 'all', label: '授予全员' },
]

interface GrantCreateModalProps {
  open: boolean
  /** 当前模块编码：全员授权时传给后端，只接受本模块角色 */
  moduleCode: string
  /** 当前账号有资格授予的角色（岗位角色 + 可为代表时的「模块代表」） */
  grantableRoles: RoleDetail[]
  onClose: () => void
  onSaved: () => void
}

/**
 * 新建授权弹窗：选员工 + 选本模块可授予角色。
 *
 * 「授予全员」= 给当前全部启用账号（与选人下拉同口径，不含未建号员工）
 * 一次性建授权，不会自动跟随后续新入职账号。该操作影响面覆盖全公司，
 * 提交前先 dry-run 取真实人数，经二次确认后才写入。
 *
 * 数据范围当前统一 `all`（后端休眠），界面不暴露部门/本人范围。
 */
export default function GrantCreateModal({
  open,
  moduleCode,
  grantableRoles,
  onClose,
  onSaved,
}: GrantCreateModalProps) {
  const { message, modal } = useAppError()
  const [form] = Form.useForm()
  const [granting, setGranting] = useState(false)
  const [mode, setMode] = useState<GrantMode>('person')

  const runGrantAll = async (roleId: string, roleName: string) => {
    const preflight = await grantAllUsers({
      role_ids: [roleId],
      module_code: moduleCode,
      scope_type: 'all',
      dry_run: true,
    })
    if (!preflight.ok) {
      message.error(formatError(preflight))
      return
    }
    const summary = preflight.data
    const failures = summary.failed ?? []
    if (failures.length > 0) {
      message.error(`该角色不能用于全员授权：${failures.map((item) => item.reason).join('；')}`)
      return
    }

    modal.confirm({
      title: `确认给「全员」授予「${roleName}」？`,
      width: 520,
      content: (
        <div className="space-y-2 text-[length:var(--fs-body)]">
          <p className="m-0">
            将给本模块全部启用账号授予该角色，覆盖面为整个公司，且不会自动跟随后续新入职或新开号的员工。
          </p>
          <p className="m-0">
            命中账号 {summary.target_total} 人：本次将新建 {summary.created} 条授权，已拥有{' '}
            {summary.existing} 条；跳过操作者本人 {summary.skipped_self} 人、超管{' '}
            {summary.skipped_superadmin} 人。
          </p>
          <Text type="secondary" className="text-[length:var(--fs-caption)]">
            如需撤销，可在「授权」列表按角色筛选后批量停用或删除。
          </Text>
        </div>
      ),
      okText: '确认全员授权',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        const result = await grantAllUsers({
          role_ids: [roleId],
          module_code: moduleCode,
          scope_type: 'all',
          dry_run: false,
        })
        if (!result.ok) {
          message.error(formatError(result))
          return
        }
        message.success(
          `全员授权完成：新建 ${result.data.created} 条，已拥有 ${result.data.existing} 条`,
        )
        form.resetFields()
        setMode('person')
        onClose()
        onSaved()
      },
    })
  }

  const submit = async () => {
    const values = await form.validateFields()
    setGranting(true)
    try {
      if (mode === 'all') {
        const role = grantableRoles.find((item) => item.id === values.role_id)
        await runGrantAll(values.role_id, role?.name ?? '所选角色')
        return
      }
      await createGrant({
        user_id: values.user_id,
        role_id: values.role_id,
        scope_type: 'all',
      })
      message.success('授权成功')
      form.resetFields()
      onClose()
      onSaved()
    } catch (error) {
      message.error(formatError(error, '授权失败'))
    } finally {
      setGranting(false)
    }
  }

  return (
    <Modal
      open={open}
      title="新建授权"
      confirmLoading={granting}
      onOk={submit}
      onCancel={onClose}
      okText={mode === 'all' ? '下一步' : '授权'}
      cancelText="取消"
      destroyOnHidden
      afterOpenChange={(visible) => {
        if (visible) {
          form.resetFields()
          setMode('person')
        }
      }}
    >
      <Form form={form} layout="vertical" className="pt-2">
        <Form.Item label="授权方式">
          <Segmented options={MODE_OPTIONS} value={mode} onChange={(value) => setMode(value as GrantMode)} />
        </Form.Item>
        {mode === 'person' ? (
          // PersonSelect 的 onChange 回传的是 {id,name} 对象，取 id 存入表单
          <Form.Item
            name="user_id"
            label="员工"
            rules={[{ required: true, message: '请选择员工' }]}
            getValueFromEvent={(person: { id: string } | null) => person?.id}
          >
            <PersonSelect placeholder="搜索姓名选择员工" />
          </Form.Item>
        ) : (
          <Text type="secondary" className="block -mt-2 mb-4 text-[length:var(--fs-caption)]">
            全员 = 当前全部启用账号（HR 在册且已有系统账号）。未建号员工、离职档案、停用账号不在其中；
            本模块负责人 / 模块代表角色不支持全员授权。
          </Text>
        )}
        <Form.Item name="role_id" label="岗位角色" rules={[{ required: true, message: '请选择岗位角色' }]}>
          <Select
            placeholder="选择岗位角色"
            options={grantableRoles.map((role) => ({ value: role.id, label: role.name }))}
          />
        </Form.Item>
        <Text type="secondary">数据范围当前统一为「全部数据」，暂不支持按部门或本人限制。</Text>
      </Form>
    </Modal>
  )
}