'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
type ProductionItem = {
  id: string;
  product_name: string;
  /** 未填写时为 undefined —— 新增行不该预填 0 让人先删再输 */
  quantity?: number;
  unit: string;
}

import { useState } from 'react'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import { Card,
  Button,
  DatePicker,
  Select,
  Spin,
  Alert,
  Typography,
  InputNumber,
  Table,
  Input,
  Space,
  Tooltip,
} from 'antd'
import { PlusOutlined, SyncOutlined, DeleteOutlined } from '@ant-design/icons'
import { PageHeader } from '@/components/ui'
import TargetModal from '@/components/energy/TargetModal'
import { submitEnergyAnalysisJob } from '@/actions/energy'
import { 
  fetchEnergyAiJob,
  getTarget, 
  fetchWorkshopsClient,
  type AIAnalysisResult, 
  type UnitConsumptionTarget 
} from '@/lib/api/client/energy'
import type { EnergyWorkshop } from '@/types/energy'

const { Title, Paragraph, Text } = Typography
const { MonthPicker } = DatePicker

let productionItemSeq = 0

function nextProductionItemId() {
  productionItemSeq += 1
  return `production-item-${productionItemSeq}`
}

export default function AIAnalysisPage() {
  const { message } = useAppError()
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<AIAnalysisResult | null>(null)
  const [workshopId, setWorkshopId] = useState<string | null>(null)
  const [analysisMonth, setAnalysisMonth] = useState<string | null>(null)
  const [productionItems, setProductionItems] = useState<ProductionItem[]>([])

  const [modalOpen, setModalOpen] = useState(false)
  const queryClient = useQueryClient()

  // 获取车间列表（与车间管理页共用 ['energy-workshops'] 前缀，改完车间即失效）
  // 单耗只对得上产品产量的生产车间，辅助部门与机组由后端白名单挡在分析范围之外
  const { data: workshopsData } = useQuery({
    queryKey: ['energy-workshops', 'ai-analysis-options'],
    queryFn: async () => {
      const data = await fetchWorkshopsClient({ production_only: true })
      return data.map((w: EnergyWorkshop) => ({ value: w.id, label: w.name }))
    },
  })

  const workshops = workshopsData || []

  // 当车间或月份变化时，查询目标
  const { data: targetData, isLoading: targetLoading } = useQuery({
    queryKey: ['target', workshopId, analysisMonth],
    queryFn: async () => {
      if (workshopId && analysisMonth) {
        const target = await getTarget(workshopId, analysisMonth)
        return target
      }
      return null
    },
    enabled: !!workshopId && !!analysisMonth,
  })

  const currentTarget = targetData || null

  
  const handleAddItem = () => {
    setProductionItems([...productionItems, { id: nextProductionItemId(), product_name: '', unit: 'kg' }])
  }

  const handleRemoveItem = (index: number) => {
    const newItems = [...productionItems]
    newItems.splice(index, 1)
    setProductionItems(newItems)
  }

  const handleItemChange = (index: number, field: keyof ProductionItem, value: string | number | undefined) => {
    const newItems = [...productionItems]
    newItems[index] = { ...newItems[index], [field]: value }
    setProductionItems(newItems)
  }

  const handleSyncProduction = async () => {
    if (!workshopId || !analysisMonth) return
    message.info('生产模块对接下期上线，请先手动填写产量')
  }

const handleAnalyze = async () => {
    // 验证月份格式
    if (!analysisMonth || !/^\d{4}-\d{2}$/.test(analysisMonth)) {
      message.error('月份格式不正确，应为 YYYY-MM 格式')
      return
    }

    if (!workshopId || !analysisMonth || productionItems.length === 0) {
      message.warning('请至少添加一个产品')
      return
    }

    // 后端拿 0 产量会直接抛「折算后总产量不能为 0」，所以逐行卡住空值与 0
    const items: { product_name: string; quantity: number; unit: string }[] = []
    for (const item of productionItems) {
      if (!item.product_name.trim()) {
        message.warning('产品名称不能为空')
        return
      }
      if (item.quantity === undefined || item.quantity <= 0) {
        message.warning(`产品「${item.product_name}」的产量需大于 0`)
        return
      }
      items.push({ product_name: item.product_name, quantity: item.quantity, unit: item.unit })
    }

    setLoading(true)
    try {
      // 分析是后台任务：提交拿 job_id 后轮询（AI 建议生成 >5s，不再同步等待）
      const jobId = await submitEnergyAnalysisJob({
        workshop_id: workshopId,
        analysis_month: analysisMonth,
        production_items: items,
        include_ai_suggestion: true,
      })
      const POLL_MS = 2000
      const TIMEOUT_MS = 5 * 60_000
      const startedAt = Date.now()
      for (;;) {
        if (Date.now() - startedAt > TIMEOUT_MS) {
          message.error('分析超时，请稍后重试')
          return
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
        let state
        try {
          state = await fetchEnergyAiJob(jobId)
        } catch {
          message.error('查询分析任务失败（服务可能已重启），请重试')
          return
        }
        if (state.status === 'failed') {
          message.error(state.error || '分析失败')
          return
        }
        if (state.status === 'done') {
          if (state.result) setResult(state.result)
          return
        }
      }
    } catch (error: unknown) {
      message.error((formatError(error, "操作失败")) || '分析请求失败')
    } finally {
      setLoading(false)
    }
  }

  const handleTargetSuccess = (_target: UnitConsumptionTarget) => {
    // Invalidate the target query cache so it refetches the new value
    queryClient.invalidateQueries({ queryKey: ['target', workshopId, analysisMonth] })
    
    if (result && productionItems.length > 0) {
      handleAnalyze()
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'normal': return '#52c41a'
      case 'warning': return '#faad14'
      case 'critical': return '#f5222d'
      case 'unknown': return '#8c8c8c'
      default: return '#8c8c8c'
    }
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'normal': return '✅'
      case 'warning': return '⚠️'
      case 'critical': return '🚨'
      case 'unknown': return 'ℹ️'
      default: return 'ℹ️'
    }
  }

  return (
    <div style={{ padding: '24px', background: '#f5f5f5', minHeight: '100vh' }}>
      <PageHeader title="AI 能耗智能分析" />
      
      <Card style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Select 
            placeholder="选择车间" 
            style={{ width: 200 }} 
            onChange={(val) => setWorkshopId(val)}
            options={workshops} 
          />
          
          <MonthPicker 
            placeholder="选择月份" 
            onChange={(date) => setAnalysisMonth(date ? date.format('YYYY-MM') : null)} 
          />
          
          <Space orientation="vertical" style={{ width: '100%' }}>
            <Tooltip title="生产模块对接下期上线，请先手动填写产量">
              <Button
                icon={<SyncOutlined />}
                onClick={handleSyncProduction}
                disabled={!workshopId || !analysisMonth}
              >
                从生产模块同步
              </Button>
            </Tooltip>
            
            <Table 
              dataSource={productionItems}
              rowKey="id"
              pagination={false}
              size="small"
              columns={[
                { 
                  title: '产品名称', 
                  dataIndex: 'product_name', 
                  key: 'name', 
                  render: (text: string, _: unknown, index: number) => (
                    <Input value={text} onChange={e => handleItemChange(index, 'product_name', e.target.value)} placeholder="输入名称" size="small" />
                  )
                },
                { 
                  title: '产量（kg）', 
                  dataIndex: 'quantity', 
                  key: 'qty', 
                  width: 150, 
                  render: (val: number | undefined, _: unknown, index: number) => (
                    <InputNumber
                      value={val}
                      onChange={v => handleItemChange(index, 'quantity', v ?? undefined)}
                      style={{ width: '100%' }}
                      size="small"
                      min={0}
                      placeholder="产量"
                      addonAfter="kg"
                    />
                  )
                },
                { 
                  title: '操作', 
                  key: 'action', 
                  width: 60, 
                  render: (_: unknown, __: unknown, index: number) => (
                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => handleRemoveItem(index)} size="small" />
                  )
                }
              ]}
            />
            <Button type="dashed" onClick={handleAddItem} icon={<PlusOutlined />} block>
              添加产品
            </Button>
          </Space>
          
          <Button 
            type="primary" 
            onClick={handleAnalyze} 
            loading={loading}
            disabled={!workshopId || !analysisMonth || productionItems.length === 0}
          >
            🤖 开始智能分析
          </Button>
        </div>

        {workshopId && analysisMonth && (
          <div style={{ marginTop: 16, padding: 12, background: '#fafafa', borderRadius: 4 }}>
            <Text strong>单耗目标：</Text>
            {targetLoading ? (
              <Spin size="small" />
            ) : currentTarget ? (
              <>
                <Text>{currentTarget.target_unit_consumption.toFixed(4)} kWh/kg</Text>
                <Button 
                  type="link" 
                  size="small" 
                  onClick={() => setModalOpen(true)}
                  style={{ marginLeft: 8 }}
                >
                  ✏️ 修改目标
                </Button>
              </>
            ) : (
              <>
                <Text type="secondary">未设定</Text>
                <Button 
                  type="primary" 
                  size="small" 
                  onClick={() => setModalOpen(true)}
                  style={{ marginLeft: 8 }}
                >
                  ➕ 设定目标
                </Button>
              </>
            )}
          </div>
        )}
      </Card>

      {loading && <Spin size="large" style={{ display: 'block', margin: '50px auto' }} />}

      {result && (
        <>
          <Card title="📊 单耗分析结果" style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', gap: 24, marginBottom: 16 }}>
              <div style={{ flex: 1, padding: 16, background: '#f0f5ff', borderRadius: 8, textAlign: 'center' }}>
                <Text type="secondary">实际单耗</Text>
                <div style={{ fontSize: 24, fontWeight: 'bold', marginTop: 8 }}>
                  {result.actual_unit_consumption.toFixed(4)} kWh/kg
                </div>
              </div>
              
              <div style={{ flex: 1, padding: 16, background: '#f6ffed', borderRadius: 8, textAlign: 'center' }}>
                <Text type="secondary">目标单耗</Text>
                <div style={{ fontSize: 24, fontWeight: 'bold', marginTop: 8 }}>
                  {result.target_unit_consumption?.toFixed(4) ?? '—'} kWh/kg
                </div>
              </div>
              
              <div style={{ flex: 1, padding: 16, background: '#fff7e6', borderRadius: 8, textAlign: 'center' }}>
                <Text type="secondary">偏差率</Text>
                <div style={{ 
                  fontSize: 24, 
                  fontWeight: 'bold', 
                  marginTop: 8,
                  color: getStatusColor(result.deviation_status)
                }}>
                  {result.deviation_rate != null ? `${result.deviation_rate > 0 ? '+' : ''}${result.deviation_rate}%` : '—'}
                </div>
              </div>
            </div>
            
            <Alert
              title={`${getStatusIcon(result.deviation_status)} 状态：${
                result.deviation_status === 'normal' ? '正常' :
                result.deviation_status === 'warning' ? '警告（超出目标 5%-15%）' :
                result.deviation_status === 'critical' ? '严重超标（超出目标 >15%）' :
                '未知（未设定目标）'
              }`}
              type={
                result.deviation_status === 'normal' ? 'success' :
                result.deviation_status === 'warning' ? 'warning' :
                result.deviation_status === 'critical' ? 'error' :
                'info'
              }
              showIcon
            />
          </Card>

          {result.ai_suggestion && (
            <Card title="🤖 AI 智能建议">
              <Paragraph strong>{result.ai_suggestion.summary}</Paragraph>
              
              <Title level={5}>详细分析</Title>
              <Paragraph>{result.ai_suggestion.detailed_analysis}</Paragraph>
              
              <Title level={5}>改进建议</Title>
              <ul>
                {result.ai_suggestion.recommendations.map((rec, idx) => (
                  <li key={idx} style={{ marginBottom: 8 }}>{rec}</li>
                ))}
              </ul>
              
              <Alert
                title={`置信度：${
                  result.ai_suggestion.confidence_level === 'high' ? '高' :
                  result.ai_suggestion.confidence_level === 'medium' ? '中' :
                  '低'
                }`}
                type="info"
                showIcon
              />
            </Card>
          )}
        </>
      )}

      <TargetModal
        open={modalOpen}
        workshopId={workshopId}
        workshopName={workshops.find(w => w.value === workshopId)?.label || ''}
        targetMonth={analysisMonth || ''}
        existingTarget={currentTarget}
        onClose={() => setModalOpen(false)}
        onSuccess={handleTargetSuccess}
      />
    </div>
  )
}
