'use client'

import { Spin, Tabs, Tooltip } from 'antd'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import AgentSkillManagementClient from './AgentSkillManagementClient'
import FeishuSettingsClient from './FeishuSettingsClient'
import LLMConfigClient from './LLMConfigClient'
import PlatformSettingsClient from './PlatformSettingsClient'
import { SettingsPageHeader } from './SettingsPageHeader'
import { PageContainer } from '@/components/ui'

/**
 * 系统设置：平台级配置（LLM 模型目录 / 平台运行参数 / 登录飞书设置 / Livzon Skill）。
 *
 * 业务模块自有设置（含 AI 功能模型选择、业务飞书凭证与运行参数）均归属各自模块的「模块配置」页。
 */
export default function SettingsAdminClient() {
  // 注意：hook 必须写在任何 early return 之前。
  const { can, loading } = usePermission()

  if (loading) {
    return (
      <PageContainer variant="list">
        <SettingsPageHeader
          title="系统配置"
          description="统一维护平台级 LLM 模型目录、平台运行参数与登录飞书设置；业务模块配置请进入对应模块的「模块配置」页。"
        />
        <div className="flex justify-center py-16">
          <Spin />
        </div>
      </PageContainer>
    )
  }

  const canReadLlm = can(PERM.llmConfigRead) || can(PERM.configRead)
  const canReadPlatform = can(PERM.configRead)

  const items = [
    ...(canReadLlm
      ? [
          {
            key: 'llm',
            label: 'LLM 模型配置',
            children: <LLMConfigClient embedded />,
          },
        ]
      : []),
    ...(canReadPlatform
      ? [
          {
            key: 'platform-runtime',
            label: '平台运行参数',
            children: <PlatformSettingsClient />,
          },
          {
            key: 'feishu',
            label: '飞书设置',
            children: <FeishuSettingsClient />,
          },
          {
            // 待后端接入：/api/v1/agent/skills 暂未恢复，保留置灰占位。
            key: 'agent-skills',
            disabled: true,
            label: (
              <Tooltip title="功能待后端接入：原 agent skill 接口恢复后自动开放">
                Livzon Skill（待后端接入）
              </Tooltip>
            ),
            children: <AgentSkillManagementClient />,
          },
        ]
      : []),
  ]

  return (
    <PageContainer variant="list">
      <SettingsPageHeader
        title="系统配置"
        description="统一维护平台级 LLM 模型目录、平台运行参数与登录飞书设置；业务模块配置请进入对应模块的「模块配置」页。"
      />
      <Tabs defaultActiveKey={items[0]?.key} items={items} />
    </PageContainer>
  )
}
