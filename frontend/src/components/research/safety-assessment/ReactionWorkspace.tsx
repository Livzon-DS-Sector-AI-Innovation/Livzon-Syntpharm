'use client'

import { formatError } from '@/lib/errors'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Dropdown,
  Modal,
  Space,
  Tabs,
  Tag,
  Tooltip,
  Typography,} from 'antd'
import {
  ArrowLeftOutlined,
  DownOutlined,
  FileWordOutlined,
  HistoryOutlined,
  PlayCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons'

import {
  draftReportProseAction,
  exportReportAction,
  getAssessmentJobAction,
  runAssessmentAction,
} from '@/actions/research/safety-assessment'
import {
  SA_GRADE_LABELS,
  SA_GRADE_TAG_COLORS,
  SA_REACTION_STATUS_LABELS,
  SA_REACTION_STATUS_TAG_COLORS,
  normalizeGrade,
  normalizeReactionStatus,
  type SaGbtThermalResult,
  type SaReactionDetail,
  type SaOverallRating,
  type SaRegulatoryHit,
  type SaRegulatoryList,
  type SaSdsFile,
} from '@/types/research/safety-assessment'

import { FeedingPanel } from './FeedingPanel'
import { FilesPanel } from './FilesPanel'
import { formatDateTime } from './format'
import { MaterialsPanel } from './MaterialsPanel'
import { OverallCard } from './OverallCard'
import { ReportHistoryDrawer } from './ReportHistoryDrawer'
import { ProcessPanel } from './ProcessPanel'
import { ThermalPanel } from './ThermalPanel'
import { WastePanel } from './WastePanel'

interface ReactionWorkspaceProps {
  reaction: SaReactionDetail
  /** 首屏已算好的 GB/T 42300 五项评级（热释放页签用）；算不出时为 null */
  thermalGrading: SaGbtThermalResult | null
  /** 首屏 SDS 列表（文件页签用），避免打开页签时先闪空态 */
  sdsFiles: SaSdsFile[]
  /** 该反应物料的法规命中（概览页签展示） */
  regulatoryHits: SaRegulatoryHit[]
  /** 法规清单定义，用于把 list_id 映射成清单名称 */
  regulatoryLists: SaRegulatoryList[]
  /** 综合评价（= 热释放评级；HAZOP 已按需求剔除） */
  overall: SaOverallRating | null
  canCreate: boolean
  canUpdate: boolean
  canDelete: boolean
}

/**
 * 反应工作台（对应原系统 `ReactionWorkspace.vue` 的 8 个分节）。
 *
 * 与原系统的差异：原系统每个分节一个 URL，平台本期用 Tab 单页承载
 * （详情一次取全，切页不发请求）；后续如需分享链接再拆子路由。
 */
export function ReactionWorkspace({
  reaction,
  thermalGrading,
  sdsFiles,
  regulatoryHits,
  regulatoryLists,
  overall,
  canCreate,
  canUpdate,
  canDelete,
}: ReactionWorkspaceProps) {
  const router = useRouter()
  const { message } = useAppError()
  const status = normalizeReactionStatus(reaction.status)
  const grade = normalizeGrade(reaction.latest_grade)

  const [exporting, setExporting] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [assessing, setAssessing] = useState(false)
  const [assessStage, setAssessStage] = useState<string | null>(null)

  /** 重写报告正文（模型起草项目介绍与结论），十几秒 */
  async function handleDraftProse() {
    setDrafting(true)
    try {
      const result = await draftReportProseAction(reaction.id)
      if (!result.ok) {
        message.error(formatError(result, '操作失败'))
        return
      }
      message.success(result.message ?? '正文已重新起草')
    } finally {
      setDrafting(false)
    }
  }

  /**
   * 发起一键评估并轮询阶段进度；结束后刷新整页拿最新数据。
   *
   * 这里刻意**不复用** `hooks/usePollingJob`：SA 的任务状态接口返回
   * `{stage, finished, error}`，而该 hook 要求 `{status, result, error}`；
   * 硬套需要写适配层，且要重新验证 404/超时/失败三种语义，收益不抵风险。
   * 同一原因：`BatchAssessModal` 要同时跟踪多个 run_id，hook 只支持单任务。
   */
  async function handleAssess() {
    setAssessing(true)
    setAssessStage('排队中')
    try {
      const submitted = await runAssessmentAction(reaction.id)
      if (!submitted.ok) {
        message.error(formatError(submitted, '操作失败'))
        return
      }
      if (submitted.reused) {
        message.info('该反应已有评估在运行，正在跟进进度')
      }

      for (let attempt = 0; attempt < 60; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        const job = await getAssessmentJobAction(submitted.runId)
        if (!job) continue
        setAssessStage(job.stage ?? '处理中')
        if (job.finished) {
          if (job.error) {
            message.error(`评估失败：${job.error}`)
          } else {
            message.success('评估已完成，页面将刷新')
            router.refresh()
          }
          return
        }
      }
      message.warning('评估仍在后台运行，稍后刷新页面查看结果')
    } finally {
      setAssessing(false)
      setAssessStage(null)
    }
  }
  const [equationPreview, setEquationPreview] = useState(false)

  /** 导出报告：后端生成 docx，浏览器经附件代理下载（token 在 httpOnly cookie 里） */
  async function handleExport() {
    setExporting(true)
    try {
      const result = await exportReportAction(reaction.id)
      if (!result.ok) {
        message.error(formatError(result, '操作失败'))
        return
      }
      const query = new URLSearchParams({ object_key: result.objectKey, file_name: result.fileName })
      window.open(`/files/safety-assessment?${query.toString()}`, '_blank', 'noopener,noreferrer')
    } finally {
      setExporting(false)
    }
  }

  /** 综合等级（= 热释放评级；HAZOP 已剔除）；unknown 视为没有结论，回落到评估等级 */
  const overallGrade =
    overall && overall.overall_grade && overall.overall_grade !== 'unknown'
      ? normalizeGrade(overall.overall_grade)
      : null

  /** list_id → 清单名称；找不到时回退成「法规」 */
  const listNameOf = (listId: string) => regulatoryLists.find((item) => item.id === listId)?.name ?? '法规'

  const overview = (
    <div>
      <OverallCard overall={overall} feedingRisks={reaction.feeding_risks ?? []} />

      <Card size="small" style={{ marginTop: 12 }} styles={{ body: { padding: 12 } }}>
        <Descriptions
          size="small"
          column={{ xs: 1, sm: 2, md: 3 }}
          items={[
            { key: 'step', label: '步骤', children: `第 ${reaction.step_no} 步 · ${reaction.step_name}` },
            {
              key: 'status',
              label: '状态',
              children: <Tag color={SA_REACTION_STATUS_TAG_COLORS[status]}>{SA_REACTION_STATUS_LABELS[status]}</Tag>,
            },
            {
              key: 'grade',
              label: '当前风险',
              children: (
                // 综合评价值（= 热释放评级）优先；它算不出来时才回落到评估运行写入的等级。
                // 否则会出现「综合评价=高风险、当前风险=未评估」这种自相矛盾的展示。
                <Tooltip title={overallGrade ? '综合等级：取热释放（风险矩阵）评级' : '来自最近一次评估运行'}>
                  <Tag color={SA_GRADE_TAG_COLORS[overallGrade ?? grade]}>
                    {SA_GRADE_LABELS[overallGrade ?? grade]}
                  </Tag>
                </Tooltip>
              ),
            },
            { key: 'assessed', label: '最近评估', children: formatDateTime(reaction.assessed_at) },
            { key: 'created', label: '创建时间', children: formatDateTime(reaction.created_at) },
            { key: 'updated', label: '更新时间', children: formatDateTime(reaction.updated_at) },
            {
              key: 'balanced',
              label: '配平校验',
              children:
                reaction.is_balanced == null ? (
                  <span style={{ color: 'var(--text-tertiary)' }}>未校验</span>
                ) : reaction.is_balanced ? (
                  <Tag color="green">已配平</Tag>
                ) : (
                  <Tag color="red">未配平</Tag>
                ),
            },
          ]}
        />
      </Card>

      <Card size="small" title="反应方程式" style={{ marginTop: 12 }} styles={{ body: { padding: 12 } }}>
        {/* 有 SMILES 时画成「反应物 → 产物」结构图（对齐原系统），没有就退回文字 */}
        {reaction.equation_structure && (
          // eslint-disable-next-line @next/next/no-img-element -- 后端 RDKit 渲染的 data URI，next/image 无法优化
          <img
            src={reaction.equation_structure}
            alt="反应方程式结构图"
            title="点击查看大图"
            onClick={() => setEquationPreview(true)}
            style={{ width: '100%', maxWidth: 720, display: 'block', marginBottom: 8, cursor: 'zoom-in' }}
          />
        )}
        <div style={{ fontFamily: 'monospace', fontSize: 13, whiteSpace: 'pre-wrap', color: reaction.equation_text ? 'var(--text-primary)' : 'var(--text-tertiary)' }}>
          {reaction.equation_text || '暂无方程式。可在「文件」页签上传 .cdx / .cdxml / InDraw .int 自动解析。'}
        </div>
        {reaction.balance_message && (
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-tertiary)' }}>{reaction.balance_message}</div>
        )}
      </Card>

      <Card size="small" title="工艺描述" style={{ marginTop: 12 }} styles={{ body: { padding: 12 } }}>
        <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', color: reaction.process_description ? 'var(--text-primary)' : 'var(--text-tertiary)' }}>
          {reaction.process_description || '暂无工艺描述'}
        </div>
      </Card>

      <Card size="small" style={{ marginTop: 12 }} styles={{ body: { padding: 12 } }}>
        <Space size={24} wrap>
          <span style={{ fontSize: 13 }}>
            物料 <b>{reaction.materials.length}</b> 条
          </span>
          <span style={{ fontSize: 13 }}>
            放热参数{' '}
            <b>{reaction.thermal?.params ? '已录入' : '未录入'}</b>
          </span>
          <span style={{ fontSize: 13 }}>
            法规命中 <b>{regulatoryHits.length}</b> 条
          </span>
        </Space>
      </Card>

      <Card
        size="small"
        title="法规命中"
        style={{ marginTop: 12 }}
        styles={{ body: { padding: 12 } }}
        extra={
          <Link href="/research/safety-assessment/regulatory">
            <Button size="small" type="link">
              查看清单
            </Button>
          </Link>
        }
      >
        {regulatoryHits.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>
            该反应的物料未命中任何法规清单（也可能物料还没有登记 CAS 号）。
          </div>
        ) : (
          <Space orientation="vertical" size={6} style={{ width: '100%' }}>
            {regulatoryHits.map((hit) => (
              <div key={hit.id} style={{ fontSize: 13, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Tag color="red">{listNameOf(hit.list_id)}</Tag>
                <span>
                  {hit.material_name}（CAS {hit.cas_number}）
                </span>
                {hit.category && <span style={{ color: 'var(--text-tertiary)' }}>{hit.category}</span>}
                {hit.limit_value && <span style={{ color: 'var(--color-warning)' }}>限值 {hit.limit_value}</span>}
              </div>
            ))}
          </Space>
        )}
      </Card>
    </div>
  )

  return (
    // 全屏布局：整页高度固定为一屏，标题与操作按钮固定，只有分区内容滚动
    <div className="flex h-full min-h-0 flex-col px-3 pb-3 md:px-6 md:pb-6">
      <div
        className="shrink-0 pt-3 md:pt-6"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}
      >
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            第 {reaction.step_no} 步 · {reaction.step_name}
          </Typography.Title>
          <div style={{ color: 'var(--text-tertiary)', fontSize: 12, marginTop: 4 }}>反应安全评估工作台</div>
        </div>
        <Space size={8}>
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            onClick={handleAssess}
            loading={assessing}
            disabled={assessing}
          >
            {assessing ? assessStage ?? '评估中…' : '运行评估'}
          </Button>
          <Space.Compact>
            <Button icon={<FileWordOutlined />} onClick={handleExport} loading={exporting}>
              导出报告
            </Button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  {
                    key: 'draft',
                    icon: <SyncOutlined />,
                    label: drafting ? '正在重新起草…' : '重新起草正文',
                    disabled: drafting,
                  },
                  {
                    key: 'history',
                    icon: <HistoryOutlined />,
                    label: '历史导出报告',
                  },
                ],
                onClick: ({ key }) => {
                  if (key === 'draft') void handleDraftProse()
                  if (key === 'history') setHistoryOpen(true)
                },
              }}
            >
              <Button icon={<DownOutlined />} loading={drafting} aria-label="报告相关操作" />
            </Dropdown>
          </Space.Compact>
          <Link href={`/research/safety-assessment/projects/${reaction.project_id}`}>
            <Button icon={<ArrowLeftOutlined />}>返回项目</Button>
          </Link>
        </Space>
      </div>

      <Modal
        open={equationPreview}
        title="反应方程式"
        footer={null}
        onCancel={() => setEquationPreview(false)}
        width={900}
        destroyOnHidden
      >
        {reaction.equation_structure && (
          // eslint-disable-next-line @next/next/no-img-element -- 后端 RDKit 渲染的 data URI，next/image 无法优化
          <img src={reaction.equation_structure} alt="反应方程式" style={{ width: '100%', height: 'auto' }} />
        )}
      </Modal>

      {reaction.latest_run_status === 'failed' ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="最近一次评估未完成"
          description={
            (reaction.latest_run_error ? `原因：${reaction.latest_run_error}。` : '') +
            '下面展示的是上一次成功评估的结果；点右上角「运行评估」重新执行。'
          }
        />
      ) : null}

      {/* 分区内容区：自己滚动，页签条吸顶，标题与操作按钮始终可见 */}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
      <Tabs
        tabBarStyle={{ position: 'sticky', top: 0, zIndex: 5, background: 'var(--color-surface)' }}
        defaultActiveKey="overview"
        items={[
          { key: 'overview', label: '概览', children: overview, forceRender: true },
          {
            key: 'materials',
            forceRender: true,
            label: `物料${reaction.materials.length > 0 ? ` (${reaction.materials.length})` : ''}`,
            children: (
              <MaterialsPanel
                reactionId={reaction.id}
                materials={reaction.materials}
                sdsFiles={sdsFiles}
                equationText={reaction.equation_text}
                canCreate={canCreate}
                canUpdate={canUpdate}
                canDelete={canDelete}
              />
            ),
          },
          {
            key: 'process',
            forceRender: true,
            label: '工艺',
            children: <ProcessPanel reaction={reaction} canUpdate={canUpdate} />,
          },
          {
            key: 'heat',
            forceRender: true,
            label: '热释放',
            children: (
              <ThermalPanel
                reactionId={reaction.id}
                thermal={reaction.thermal}
                grading={thermalGrading}
                canUpdate={canUpdate}
                waived={reaction.thermal_waived}
                waiveReason={reaction.thermal_waive_reason}
              />
            ),
          },
          {
            key: 'charging',
            forceRender: true,
            label: '投料风险',
            children: (
              <FeedingPanel risks={reaction.feeding_risks ?? []} assessed={reaction.status !== 'draft'} />
            ),
          },
          {
            key: 'files',
            forceRender: true,
            label: '文件',
            children: <FilesPanel reaction={reaction} initialSds={sdsFiles} canUpdate={canUpdate} />,
          },
          {
            key: 'wastes',
            forceRender: true,
            label: '废料',
            children: (
              <WastePanel streams={reaction.waste_streams ?? []} assessed={reaction.status !== 'draft'} />
            ),
          },
        ]}
      />
      </div>
      <ReportHistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        scope="reaction"
        targetId={reaction.id}
        canDelete={canUpdate}
      />
    </div>
  )
}