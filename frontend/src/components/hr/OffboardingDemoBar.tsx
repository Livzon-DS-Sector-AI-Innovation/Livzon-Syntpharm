'use client'

import { Button, Segmented, Space, Tag, Tooltip } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'

import { MOCK_SCENARIO_OPTIONS, type MockScenarioKey } from '@/lib/hr/offboardingMock'

interface Props {
  value: MockScenarioKey
  onChange: (value: MockScenarioKey) => void
}

/**
 * 演示场景切换条（仅 Mock 模式渲染）。
 * 用于逐条走查 TC-01~TC-12；场景只改本地内存，刷新页面还原。
 */
export default function OffboardingDemoBar({ value, onChange }: Props) {
  const current = MOCK_SCENARIO_OPTIONS.find((item) => item.value === value)

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Space wrap size={8}>
          <Tag color="orange">演示场景</Tag>
          <Segmented
            size="small"
            value={value}
            onChange={(next) => onChange(next as MockScenarioKey)}
            options={MOCK_SCENARIO_OPTIONS.map((item) => ({ value: item.value, label: item.label }))}
          />
        </Space>
        <Tooltip title="清空本页的本地状态变化，恢复初始演示数据">
          <Button size="small" icon={<ReloadOutlined />} onClick={() => window.location.reload()}>
            重置演示
          </Button>
        </Tooltip>
      </div>
      {current ? <div className="mt-1 text-xs text-amber-700">{current.hint}</div> : null}
    </div>
  )
}