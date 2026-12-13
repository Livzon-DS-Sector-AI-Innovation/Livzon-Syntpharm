'use client'

import { useState } from 'react'
import { Alert, Button, InputNumber, Progress, Select, Space, Switch, Typography, theme } from 'antd'
import { CalculatorOutlined, EditOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatRow,
} from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { getBatches, getMaterialBalance, calculateMaterialBalance } from '@/actions/production'
import type { Batch } from '@/types/production'

const { Text } = Typography

export function BalancePageClient() {
  const { message } = useAppError()
  const { token } = theme.useToken()
  const queryClient = useQueryClient()
  const [selectedBatchId, setSelectedBatchId] = useState<string | undefined>()
  const [minBalanceRate, setMinBalanceRate] = useState<number>(95)
  const [editMode, setEditMode] = useState(false)
  const [calculating, setCalculating] = useState(false)

  // Load batches for the dropdown
  const { data: batches = [] } = useQuery({
    queryKey: ['production-batches-balance'],
    queryFn: async () => {
      const response = await getBatches({ page: 1, page_size: 100 })
      if (response.code === 200) {
        return response.data
      }
      return []
    },
  })

  // Load material balance for the selected batch
  const { data: materialBalance = null, isLoading: materialBalanceLoading } = useQuery({
    queryKey: ['material-balance', selectedBatchId],
    queryFn: async () => {
      if (!selectedBatchId) return null
      const response = await getMaterialBalance(selectedBatchId)
      if (response.code === 200) {
        return response.data
      } else if (response.code === 404) {
        return null
      }
      return null
    },
    enabled: !!selectedBatchId,
  })

  // 表单默认值由服务端数据派生；用户编辑或「计算」结果写入草稿覆盖，queryFn 保持纯取数
  const [manualDraft, setManualDraft] = useState<{ input_qty: number; output_qty: number } | null>(null)
  const manualInput = manualDraft ?? {
    input_qty: materialBalance?.input_qty || 0,
    output_qty: materialBalance?.output_qty || 0,
  }

  const handleCalculate = async () => {
    if (!selectedBatchId) {
      message.warning('请先选择批次')
      return
    }
    setCalculating(true)
    try {
      const response = await calculateMaterialBalance(selectedBatchId, minBalanceRate)
      if (response.code === 200) {
        message.success('计算成功')
        queryClient.invalidateQueries({ queryKey: ['material-balance'] })
        if (response.data) {
          setManualDraft({
            input_qty: response.data.input_qty || 0,
            output_qty: response.data.output_qty || 0,
          })
        }
      } else {
        message.error(formatError({ message: response.message }, '计算失败'))
      }
    } catch {
      message.error('计算失败')
    } finally {
      setCalculating(false)
    }
  }

  // 手动计算平衡（基于用户输入的值）
  const calculateManualBalance = () => {
    if (!materialBalance) return

    const input = manualInput.input_qty
    const output = manualInput.output_qty
    const loss = input - output
    const balanceRate = input > 0 ? (output / input * 100) : 0
    const isBalanced = balanceRate >= minBalanceRate
    const deviationRate = Math.abs(balanceRate - 100)

    // Update the cache with manually calculated values
    queryClient.setQueryData(['material-balance', selectedBatchId], {
      ...materialBalance,
      input_qty: input,
      output_qty: output,
      loss_qty: loss,
      balance_rate: Math.round(balanceRate * 100) / 100,
      is_balanced: isBalanced,
      deviation_rate: Math.round(deviationRate * 100) / 100,
      calculated_at: new Date().toISOString(),
    })
    setEditMode(false)
    message.success('已更新物料平衡数据')
  }

  return (
    <PageContainer variant="form">
      <PageHeader
        title="物料平衡"
        actions={
          <Space>
            <Text type="secondary">手动输入</Text>
            <Switch size="small" checked={editMode} onChange={setEditMode} />
            <Button size="small" icon={<EditOutlined />} onClick={() => setEditMode(!editMode)}>
              {editMode ? '取消编辑' : '编辑'}
            </Button>
          </Space>
        }
      />

      <SectionCard title="批次与参数">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-6">
            <Select
              placeholder="选择批次"
              value={selectedBatchId}
              onChange={(value) => {
                // 切换批次时丢弃上一批次的编辑草稿，回到新批次的服务端值
                setManualDraft(null)
                setSelectedBatchId(value)
              }}
              className="w-full"
              showSearch
              optionFilterProp="label"
              options={(batches as Batch[]).map((b) => ({
                value: b.id,
                label: `${b.batch_no} - ${b.product_name || b.product_code}`,
              }))}
            />
          </div>
          <div className="md:col-span-4">
            <Space.Compact className="w-full">
              <InputNumber
                min={0}
                max={100}
                value={minBalanceRate}
                onChange={(v) => setMinBalanceRate(v || 95)}
                className="w-2/3"
                suffix="%"
              />
              <Button
                icon={<CalculatorOutlined />}
                onClick={handleCalculate}
                loading={calculating}
                disabled={!selectedBatchId}
              >
                自动计算
              </Button>
            </Space.Compact>
          </div>
          <div className="md:col-span-2">
            <Button
              icon={<ReloadOutlined />}
              onClick={() => queryClient.invalidateQueries({ queryKey: ['material-balance'] })}
              disabled={!selectedBatchId}
            >
              刷新
            </Button>
          </div>
        </div>
      </SectionCard>

      {materialBalanceLoading ? (
        <SectionCard>
          <div className="py-8 text-center">
            <Text type="secondary">加载中...</Text>
          </div>
        </SectionCard>
      ) : materialBalance ? (
        <>
          <Alert
            type={materialBalance.is_balanced ? 'success' : 'warning'}
            title={materialBalance.is_balanced ? '物料平衡合格' : '物料平衡不合格'}
            description={
              <>
                <div>
                  {`平衡率 ${materialBalance.balance_rate?.toFixed(2)}% ${
                    materialBalance.is_balanced
                      ? '满足最低要求'
                      : `低于最低要求 ${materialBalance.min_balance_rate}%`
                  }`}
                </div>
                {editMode && (
                  <div>编辑模式：可手动修改投入总量和产出总量，系统将自动计算平衡率。</div>
                )}
              </>
            }
            showIcon
          />

          <StatRow columns={4}>
            {editMode ? (
              <SectionCard title="投入总量">
                <InputNumber
                  min={0}
                  value={manualInput.input_qty}
                  onChange={(v) => setManualDraft({ ...manualInput, input_qty: v || 0 })}
                  className="w-full"
                  size="large"
                  precision={2}
                  prefix="≈"
                  suffix="kg"
                />
              </SectionCard>
            ) : (
              <StatCard label="投入总量" value={(materialBalance.input_qty || 0).toFixed(2)} suffix="kg" />
            )}
            {editMode ? (
              <SectionCard title="产出总量">
                <InputNumber
                  min={0}
                  value={manualInput.output_qty}
                  onChange={(v) => setManualDraft({ ...manualInput, output_qty: v || 0 })}
                  className="w-full"
                  size="large"
                  precision={2}
                  prefix="≈"
                  suffix="kg"
                />
              </SectionCard>
            ) : (
              <StatCard label="产出总量" value={(materialBalance.output_qty || 0).toFixed(2)} suffix="kg" />
            )}
            <StatCard label="损耗总量" value={(materialBalance.loss_qty || 0).toFixed(2)} suffix="kg" />
            <StatCard
              label="平衡率"
              value={(materialBalance.balance_rate || 0).toFixed(2)}
              suffix="%"
              tone={materialBalance.is_balanced ? 'success' : 'error'}
            />
          </StatRow>

          <SectionCard title="平衡详情">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <Text type="secondary">最低平衡率要求：</Text>
                <Text strong>{materialBalance.min_balance_rate}%</Text>
              </div>
              <div>
                <Text type="secondary">偏差率：</Text>
                <Text strong>{materialBalance.deviation_rate?.toFixed(2) || 0}%</Text>
              </div>
              <div>
                <Text type="secondary">计算时间：</Text>
                <Text>
                  {materialBalance.calculated_at
                    ? new Date(materialBalance.calculated_at).toLocaleString('zh-CN')
                    : '-'}
                </Text>
              </div>
            </div>
            <div className="mt-4">
              <Text type="secondary">平衡率</Text>
              <Progress
                percent={materialBalance.balance_rate || 0}
                strokeColor={materialBalance.is_balanced ? token.colorSuccess : token.colorWarning}
                showInfo={false}
              />
            </div>
            {materialBalance.notes && (
              <div className="mt-4">
                <Text type="secondary">备注：</Text>
                <Text>{materialBalance.notes}</Text>
              </div>
            )}
          </SectionCard>

          {editMode && (
            <Button type="primary" onClick={calculateManualBalance}>
              保存手动输入
            </Button>
          )}
        </>
      ) : (
        <SectionCard>
          <div className="py-8 text-center">
            <Text type="secondary">
              {selectedBatchId
                ? '暂无物料平衡数据，请点击"自动计算"按钮进行计算'
                : '请选择批次查看物料平衡数据'}
            </Text>
          </div>
        </SectionCard>
      )}

      <SectionCard title="使用说明">
        <ul className="m-0 list-disc space-y-2 pl-5">
          <li>
            <Text type="secondary">
              <strong>自动计算：</strong>根据批次关联的物料数据和批次产量自动计算投入产出平衡
            </Text>
          </li>
          <li>
            <Text type="secondary">
              <strong>手动输入：</strong>开启编辑模式后，可直接输入投入总量和产出总量进行计算
            </Text>
          </li>
          <li>
            <Text type="secondary">
              <strong>平衡率标准：</strong>默认要求平衡率 ≥ 最低平衡率（默认95%），低于此值会触发预警
            </Text>
          </li>
        </ul>
      </SectionCard>
    </PageContainer>
  )
}