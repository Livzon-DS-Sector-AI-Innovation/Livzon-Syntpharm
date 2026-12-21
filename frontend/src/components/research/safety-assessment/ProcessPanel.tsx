'use client'

import { formatError } from '@/lib/errors'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Button, Card, Space, Typography} from 'antd'
import { ThunderboltOutlined } from '@ant-design/icons'

import { extractProcessAction } from '@/actions/research/safety-assessment'
import { fetchReactionSnapshot } from '@/lib/api/client/research/safety-assessment'
import type { SaReactionDetail } from '@/types/research/safety-assessment'

/**
 * 轮询参数。实测一份 80 字的中文工艺描述需要约 170 秒才返回（模型带思考），
 * 因此窗口给到约 5 分钟；期间页面保持打开即可，切走会停止轮询但不影响后端任务。
 */
const POLL_INTERVAL_MS = 5000
const POLL_MAX_TIMES = 60

interface ProcessPanelProps {
  reaction: SaReactionDetail
  canUpdate: boolean
}

/**
 * 工艺页签：展示工艺描述，并提供「AI 提取溶剂/催化剂/试剂」。
 *
 * 提取在后端异步执行（LLM 耗时不可控），因此这里提交后轮询反应详情，
 * 一旦物料条数增加就提示并刷新页面数据。
 */
export function ProcessPanel({ reaction, canUpdate }: ProcessPanelProps) {
  const { message } = useAppError()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [added, setAdded] = useState<number | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const description = (reaction.process_description ?? '').trim()
  const baseline = reaction.materials.length

  function handleExtract() {
    setAdded(null)
    startTransition(async () => {
      const result = await extractProcessAction(reaction.id)
      if (!result.ok) {
        message.error(formatError(result, '操作失败'))
        return
      }
      message.info(result.message ?? '已提交提取')

      for (let attempt = 0; attempt < POLL_MAX_TIMES; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
        if (!alive.current) return
        try {
          const snapshot = await fetchReactionSnapshot(reaction.id)
          const delta = snapshot.materials.length - baseline
          if (delta > 0) {
            setAdded(delta)
            message.success(`已提取并新增 ${delta} 条物料`)
            router.refresh()
            return
          }
        } catch {
          // 轮询失败不打断，继续下一次
        }
      }
      message.warning('提取耗时较长，请稍后到「物料」页签查看结果')
    })
  }

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small" title="工艺描述" styles={{ body: { padding: 16 } }}>
        {description ? (
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.8 }}>{description}</div>
        ) : (
          <Alert
            type="warning"
            showIcon
            title="还没有工艺描述"
            description="可在「概览」页签填写，或在「文件」页签上传 .docx 自动抽取正文，然后回到这里提取物质。"
          />
        )}
      </Card>

      <Card size="small" title="AI 提取物质" styles={{ body: { padding: 16 } }}>
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            从上面的工艺描述里识别溶剂、催化剂、试剂，按角色追加到「物料」页签。
            只追加、不覆盖人工录入的条目；同一角色同名物质不会重复写入。
          </Typography.Text>

          <Space>
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              onClick={handleExtract}
              loading={pending}
              disabled={!canUpdate || !description}
            >
              AI 提取物质
            </Button>
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
              {description ? `当前物料 ${baseline} 条 · 提取通常需要 1~3 分钟` : '需要先有工艺描述'}
            </span>
          </Space>

          {added !== null && (
            <Alert
              type="success"
              showIcon
              title={`已新增 ${added} 条物料`}
              description="请切到「物料」页签核对角色与名称；识别不准的条目可直接删除。"
            />
          )}

          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            说明：工序步骤表与三废推断属于后续阶段，本页暂不包含。
          </Typography.Text>
        </Space>
      </Card>
    </Space>
  )
}