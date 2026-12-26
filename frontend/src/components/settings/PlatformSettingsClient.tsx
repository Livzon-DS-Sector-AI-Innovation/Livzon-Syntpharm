'use client'

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Button,
  Collapse,
  Empty,
  Input,
  InputNumber,
  Modal,
  Skeleton,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import {
  CheckOutlined,
  CloseOutlined,
  EditOutlined,
  KeyOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { getPlatformSettings, updatePlatformSetting } from '@/actions/settings'
import { useAppError } from '@/components/common/AppErrorProvider'
import { UserLabel } from '@/components/common/UserAvatar'
import { FieldHint, SectionCard } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import { formatError } from '@/lib/errors'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { PlatformSetting } from '@/types/settings'

const { Text } = Typography

const GROUP_ORDER = ['登录与安全', '飞书平台同步', '审计与日志', '系统运行参数', '菜单配置']

function settingTitle(item: PlatformSetting): string {
  return item.label?.trim() || item.key
}

function settingGroup(item: PlatformSetting): string {
  return item.group_name?.trim() || '其他'
}

function isBoolTrue(item: PlatformSetting): boolean {
  return (item.value ?? '').trim().toLowerCase() === 'true'
}

interface PlatformSettingRowEditorProps {
  setting: PlatformSetting
  canManage: boolean
  onSaved: () => void
}

function PlatformSettingRowEditor({ setting, canManage, onSaved }: PlatformSettingRowEditorProps) {
  const { message, modal } = useAppError()
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [secretOpen, setSecretOpen] = useState(false)
  const [secretDraft, setSecretDraft] = useState('')

  const save = async (value: string, clearSecret = false) => {
    setSaving(true)
    try {
      await updatePlatformSetting(setting.module, setting.key, { value, clear_secret: clearSecret })
      message.success('平台配置已保存')
      setEditing(false)
      setSecretOpen(false)
      setSecretDraft('')
      onSaved()
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const metaLine = (
    <div className="flex items-center gap-1.5 text-[length:var(--fs-caption)] text-[var(--color-stone)]">
      {setting.manually_adjusted ? (
        <>
          {setting.updated_by_name ? (
            <UserLabel name={setting.updated_by_name} />
          ) : (
            <span>已修改</span>
          )}
        </>
      ) : (
        <span>初始值</span>
      )}
    </div>
  )

  if (setting.is_secret) {
    return (
      <div className="flex flex-col items-start gap-1 md:items-end">
        <Space size={6}>
          <KeyOutlined className="text-[var(--color-stone)]" />
          <Text code className="text-[length:var(--fs-caption)]">
            {setting.has_value ? (setting.value_masked ?? '已配置') : '未配置'}
          </Text>
          {canManage && (
            <Button size="small" type="link" onClick={() => setSecretOpen(true)}>
              {setting.has_value ? '重新设置' : '设置'}
            </Button>
          )}
        </Space>
        {metaLine}
        <Modal
          title={`设置「${settingTitle(setting)}」`}
          open={secretOpen}
          onCancel={() => setSecretOpen(false)}
          onOk={() => {
            if (!secretDraft.trim()) {
              message.warning('请输入新的密钥值')
              return
            }
            void save(secretDraft)
          }}
          confirmLoading={saving}
          okText="保存"
          cancelText="取消"
          footer={[
            <Button key="cancel" onClick={() => setSecretOpen(false)}>
              取消
            </Button>,
            ...(setting.has_value
              ? [
                  <Button key="clear" danger loading={saving} onClick={() => void save('', true)}>
                    清空密钥
                  </Button>,
                ]
              : []),
            <Button
              key="ok"
              type="primary"
              loading={saving}
              onClick={() => {
                if (!secretDraft.trim()) {
                  message.warning('请输入新的密钥值')
                  return
                }
                void save(secretDraft)
              }}
            >
              保存
            </Button>,
          ]}
        >
          <Text type="secondary" className="text-[length:var(--fs-caption)]">
            已保存的密钥仅展示掩码；留空离开不会修改原值。
          </Text>
          <Input.Password
            className="mt-3"
            value={secretDraft}
            onChange={(event) => setSecretDraft(event.target.value)}
            placeholder="粘贴新的密钥值"
            autoComplete="new-password"
          />
        </Modal>
      </div>
    )
  }

  if (setting.value_type === 'bool') {
    const enabled = isBoolTrue(setting)
    return (
      <div className="flex flex-col items-start gap-1 md:items-end">
        <Switch
          checked={enabled}
          loading={saving}
          disabled={!canManage}
          checkedChildren="已启用"
          unCheckedChildren="已停用"
          onChange={(next) => {
            if (next) {
              void save('true')
              return
            }
            modal.confirm({
              title: `确认停用「${settingTitle(setting)}」？`,
              content: '停用后对应平台能力将立即停止，确认继续？',
              okText: '停用',
              okButtonProps: { danger: true },
              cancelText: '取消',
              onOk: () => save('false'),
            })
          }}
        />
        {metaLine}
      </div>
    )
  }

  if (editing) {
    return (
      <div className="flex flex-col items-start gap-1 md:items-end">
        <Space.Compact size="small">
          {setting.value_type === 'int' ? (
            <InputNumber
              size="small"
              autoFocus
              style={{ width: 160 }}
              value={draft === '' ? null : Number(draft)}
              onChange={(value) => setDraft(value === null || value === undefined ? '' : String(value))}
              onPressEnter={() => void save(draft)}
            />
          ) : (
            <Input
              size="small"
              autoFocus
              style={{ width: 220 }}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onPressEnter={() => void save(draft)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setEditing(false)
              }}
            />
          )}
          <Button
            size="small"
            type="primary"
            icon={<CheckOutlined />}
            loading={saving}
            onClick={() => void save(draft)}
          />
          <Button size="small" icon={<CloseOutlined />} onClick={() => setEditing(false)} />
        </Space.Compact>
        {setting.value_hint && (
          <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
            范围：{setting.value_hint}
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col items-start gap-1 md:items-end">
      <Space size={6}>
        <Text code className="text-[length:var(--fs-caption)] break-all">
          {setting.value?.trim() ? setting.value : <span className="text-[var(--color-steel)]">未设置</span>}
        </Text>
        {canManage && (
          <Button
            size="small"
            type="link"
            icon={<EditOutlined />}
            onClick={() => {
              setDraft(setting.value ?? '')
              setEditing(true)
            }}
          >
            编辑
          </Button>
        )}
      </Space>
      {setting.value_hint && (
        <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
          建议范围：{setting.value_hint}
        </span>
      )}
      {metaLine}
    </div>
  )
}

/** 平台级运行参数面板（读写 `/api/v1/platform-settings`，不含业务模块配置）。 */
export default function PlatformSettingsClient() {
  const invalidateKeys = useListRefresh()
  const { can, loading: permissionLoading } = usePermission()
  const canManage = !permissionLoading && can(PERM.configManage)
  const [keyword, setKeyword] = useState('')
  const [onlyAdjusted, setOnlyAdjusted] = useState(false)

  const { data: settings = [], isLoading } = useQuery({
    queryKey: queryKeys.platformSettings,
    queryFn: () => getPlatformSettings(),
  })

  const refresh = () => invalidateKeys([queryKeys.platformSettings])

  const groups = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    const filtered = settings.filter((item) => {
      // 菜单 JSON 由「菜单管理」专页维护，不在此处以裸 JSON 展示
      if (item.module === 'menu') return false
      if (onlyAdjusted && !item.manually_adjusted) return false
      if (!needle) return true
      return [item.key, item.label, item.description, item.group_name, item.module]
        .filter((v): v is string => Boolean(v))
        .some((v) => v.toLowerCase().includes(needle))
    })

    const map = new Map<string, PlatformSetting[]>()
    for (const item of filtered) {
      const grp = settingGroup(item)
      const list = map.get(grp)
      if (list) list.push(item)
      else map.set(grp, [item])
    }

    return [...map.entries()]
      .map(([name, items]) => ({ name, items }))
      .sort((a, b) => {
        const idxA = GROUP_ORDER.indexOf(a.name)
        const idxB = GROUP_ORDER.indexOf(b.name)
        const rankA = idxA === -1 ? GROUP_ORDER.length : idxA
        const rankB = idxB === -1 ? GROUP_ORDER.length : idxB
        if (rankA !== rankB) return rankA - rankB
        return a.name.localeCompare(b.name, 'zh-CN')
      })
  }, [settings, keyword, onlyAdjusted])

  const visibleCount = groups.reduce((acc, g) => acc + g.items.length, 0)

  return (
    <div>
      <SectionCard
        title="平台级运行参数"
        meta={`共 ${visibleCount} 项`}
        extra={
          <Tooltip title="刷新平台参数">
            <Button icon={<ReloadOutlined />} onClick={() => void refresh()} aria-label="刷新平台参数" />
          </Tooltip>
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Input
            allowClear
            prefix={<SearchOutlined className="text-[var(--color-stone)]" />}
            placeholder="搜索参数名称、键名或说明"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            style={{ width: 260 }}
          />
          <span className="flex items-center gap-2 text-[length:var(--fs-caption)] text-[var(--color-steel)]">
            <Switch size="small" checked={onlyAdjusted} onChange={setOnlyAdjusted} />
            只看已调整
          </span>
        </div>

        {isLoading ? (
          <Skeleton active paragraph={{ rows: 6 }} />
        ) : groups.length === 0 ? (
          <Empty description="没有符合条件的平台运行参数" />
        ) : (
          <Collapse
            key={groups.map((g) => g.name).join('|')}
            size="small"
            defaultActiveKey={groups.map((g) => g.name)}
            items={groups.map((group) => ({
              key: group.name,
              label: (
                <Space size={8}>
                  <span className="font-semibold text-[var(--color-primary-deep)]">{group.name}</span>
                  <Tag className="mr-0">{group.items.length} 项</Tag>
                </Space>
              ),
              children: (
                <div className="flex flex-col">
                  {group.items.map((setting) => (
                    <div
                      key={setting.id}
                      className="flex flex-col gap-2 border-b border-[var(--color-hairline-soft)] px-1 py-3 last:border-b-0 md:flex-row md:items-center md:justify-between md:gap-6"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[var(--color-charcoal)]">
                            {settingTitle(setting)}
                          </span>
                          <Tag className="mr-0">{setting.module}</Tag>
                          {setting.manually_adjusted && (
                            <Tag color="gold" className="mr-0">
                              已调整
                            </Tag>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[length:var(--fs-caption)] text-[var(--color-stone)]">
                          {setting.key}
                        </div>
                        {setting.description && (
                          <div className="mt-0.5 text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                            {setting.description}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0">
                        <PlatformSettingRowEditor
                          setting={setting}
                          canManage={canManage}
                          onSaved={() => void refresh()}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ),
            }))}
          />
        )}
      </SectionCard>

      <FieldHint className="mt-4">
        平台运行参数修改后热生效（JWT 有效期对后续新登录生效）。业务模块专属参数与 AI 模型选择请前往各模块「模块配置」。
      </FieldHint>
    </div>
  )
}
