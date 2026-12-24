'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useCallback,
  useRef,
  useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Alert,
  Button,
  FloatButton,
  Input,
  Modal,
  Space,
} from 'antd'
import { ArrowLeftOutlined, DeleteOutlined, EditOutlined, ReloadOutlined, StopOutlined, VerticalAlignTopOutlined } from '@ant-design/icons'
import { useBreadcrumbItems } from '@/lib/menu/breadcrumb-context'
import { FieldHint, PageContainer, PageHeader } from '@/components/ui'
import { deleteDeviationLedger, earlyCloseDeviation } from '@/actions/quality'
import type {
  DeviationInvestigationPrefill,
  DeviationLedgerDetail,
  DeviationLedgerOption,
} from '@/types/quality'
import { DEVIATION_LEDGER_PATH } from '../constants'
import { DetailSummaryBar } from './DetailSummaryBar'
import { DetailSectionNav } from './DetailSectionNav'
import { getScrollElement, useActiveSection } from './detailScroll'
import { SCROLLSPY_SECTION_KEYS } from './detailSections'
import { FlowPanel } from './FlowPanel'
import { BasicInfoCard } from './BasicInfoCard'
import { AiAnalysisCard } from './AiAnalysisCard'
import { InvestigationCard, type InvestigationCardHandle } from './InvestigationCard'
import { CrossDeptReviewCard } from './CrossDeptReviewCard'
import { ReviewCard } from './ReviewCard'
import { FinalCodeCard } from './FinalCodeCard'
import { ReviewTimelineCard } from './ReviewTimelineCard'
import { DeviationManageModal } from '../DeviationManageModal'

interface DeviationDetailPageProps {
  initialLedger: DeviationLedgerDetail
  departmentOptions: DeviationLedgerOption[]
  /** 部门候选取失败时提示，不影响详情查看 */
  optionsError?: boolean
}

/**
 * 偏差详情整页：摘要条 → 分区导航 → 左栏（2/3）环节板块 + 右栏（1/3）审核流程。
 * 窄屏自动退化为单列，流程区跟在主体之后；右下角提供回到顶部。
 */
export function DeviationDetailPage({
  initialLedger,
  departmentOptions,
  optionsError = false,
}: DeviationDetailPageProps) {
  const router = useRouter()
  const { message } = useAppError()
  // 页面根节点：用于定位真正的滚动容器（AppShell 的 <main>）
  const pageRef = useRef<HTMLDivElement>(null)
  // 子卡片提交后的本地更新优先；点「刷新」时清空覆盖，回落到最新的 RSC 数据
  const [ledgerOverride, setLedgerOverride] = useState<DeviationLedgerDetail | null>(null)
  const ledger = ledgerOverride ?? initialLedger
  const [deleting, setDeleting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteReason, setDeleteReason] = useState('')
  const [earlyClosing, setEarlyClosing] = useState(false)
  const [earlyCloseOpen, setEarlyCloseOpen] = useState(false)
  const [earlyCloseReason, setEarlyCloseReason] = useState('')
  const [manageOpen, setManageOpen] = useState(false)
  // AI 分析 → 调查表单的一次性填充载荷：由 AI 卡片写入、调查卡片消费后清空
  const [investigationPrefill, setInvestigationPrefill] = useState<DeviationInvestigationPrefill | null>(null)
  // 调查卡片的命令式入口：AI 卡片发出「一键填写」时展开表单（依赖稳定化，避免子组件重复渲染）
  const investigationCardRef = useRef<InvestigationCardHandle>(null)

  const handleFillInvestigation = useCallback((prefill: DeviationInvestigationPrefill) => {
    // 先下发载荷再展开表单：同一批渲染里表单挂载即可按 nonce 消费
    setInvestigationPrefill(prefill)
    investigationCardRef.current?.openSubmitForm()
  }, [])

  const handlePrefillApplied = useCallback(
    (filled: number) => {
      setInvestigationPrefill(null)
      if (filled > 0) {
        message.success(`已把 AI 分析带入 ${filled} 项空白内容，请核对后提交`)
      } else {
        message.info('调查表单已有内容，AI 分析未覆盖任何字段')
      }
    },
    [message],
  )
  // 当前滚动到的板块：驱动分区导航高亮
  const activeSection = useActiveSection(pageRef, SCROLLSPY_SECTION_KEYS)

  // 面包屑提升到 AppShell 的统一面包屑（页面内不再渲染第二条）
  useBreadcrumbItems([
    { label: '质量管理', href: '/quality' },
    { label: '质量事件平台', href: '/quality/deviation' },
    { label: '质量事件台账', href: DEVIATION_LEDGER_PATH },
    { label: '偏差详情' },
  ])

  const handleDelete = async () => {
    const reason = deleteReason.trim()
    if (reason.length < 4) {
      message.warning('请填写删除原因（不少于 4 个字）')
      return
    }
    setDeleting(true)
    const result = await deleteDeviationLedger(ledger.id, reason)
    setDeleting(false)
    if (result.code === 200) {
      message.success('偏差已删除')
      router.push(DEVIATION_LEDGER_PATH)
      router.refresh()
    } else {
      message.error(formatError(result))
    }
  }

  const handleEarlyClose = async () => {
    const reason = earlyCloseReason.trim()
    if (reason.length < 4) {
      message.warning('请填写提前关闭原因（不少于 4 个字）')
      return
    }
    setEarlyClosing(true)
    const result = await earlyCloseDeviation(ledger.id, { reason })
    setEarlyClosing(false)
    if (result.code === 200) {
      message.success('偏差已提前关闭')
      setEarlyCloseOpen(false)
      setEarlyCloseReason('')
      if (result.data) {
        setLedgerOverride(result.data)
      }
      router.refresh()
    } else {
      message.error(formatError(result))
    }
  }

  return (
    <div ref={pageRef}>
      <PageContainer variant="detail">
      {/* 页面级标题与动作由 PageHeader 统一承载（DESIGN.md §9.1），详情内容从摘要条开始 */}
      <PageHeader
        title={ledger.title}
        meta={ledger.display_code}
        actions={
          <Space wrap size={8}>
            <Link href={DEVIATION_LEDGER_PATH}>
              <Button icon={<ArrowLeftOutlined />}>返回台账</Button>
            </Link>
            {ledger.can_manage_edit && (
              <Button icon={<EditOutlined />} onClick={() => setManageOpen(true)}>
                管理编辑
              </Button>
            )}
            {ledger.can_early_close && (
              <Button icon={<StopOutlined />} onClick={() => setEarlyCloseOpen(true)}>
                提前关闭
              </Button>
            )}
            {ledger.can_delete && (
              <Button danger icon={<DeleteOutlined />} loading={deleting} onClick={() => setDeleteOpen(true)}>
                删除
              </Button>
            )}
            <Button
              icon={<ReloadOutlined />}
              onClick={() => {
                setLedgerOverride(null)
                router.refresh()
              }}
            >
              刷新
            </Button>
          </Space>
        }
      />

      <DetailSummaryBar ledger={ledger} />

      <DetailSectionNav ledger={ledger} activeId={activeSection} />

      {optionsError && (
        <Alert type="warning" showIcon title="部门候选加载失败" description="详情仍可查看；需要编辑时请刷新页面重试。" />
      )}

      <div className="mt-1 grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <BasicInfoCard ledger={ledger} departmentOptions={departmentOptions} onUpdated={setLedgerOverride} />
          <AiAnalysisCard
            ledger={ledger}
            onUpdated={setLedgerOverride}
            onFillInvestigation={handleFillInvestigation}
          />
          <InvestigationCard
            ref={investigationCardRef}
            ledger={ledger}
            onUpdated={setLedgerOverride}
            prefill={investigationPrefill}
            onPrefillApplied={handlePrefillApplied}
          />
          <CrossDeptReviewCard ledger={ledger} onUpdated={setLedgerOverride} />
          <ReviewCard ledger={ledger} onUpdated={setLedgerOverride} />
          <FinalCodeCard ledger={ledger} onUpdated={setLedgerOverride} />
          <ReviewTimelineCard
            ledgerId={ledger.id}
            opinions={ledger.review_opinions ?? []}
            onUpdated={setLedgerOverride}
          />
        </div>

        <aside className="min-w-0 lg:col-span-1">
          <div className="flex flex-col gap-4">
            <FlowPanel ledger={ledger} />
          </div>
        </aside>
      </div>

      <FloatButton.BackTop
        type="primary"
        icon={<VerticalAlignTopOutlined />}
        tooltip="回到顶部"
        aria-label="回到顶部"
        visibilityHeight={280}
        duration={420}
        target={() => getScrollElement(pageRef.current)}
        style={{ right: 24, bottom: 24 }}
      />
      <Modal
        open={deleteOpen}
        title="删除偏差"
        okText="确认删除"
        cancelText="取消"
        okButtonProps={{ danger: true, loading: deleting }}
        onOk={handleDelete}
        onCancel={() => setDeleteOpen(false)}
      >
        <FieldHint className="mb-2">软删除，数据仍可追溯；删除人与原因会记入审计日志。</FieldHint>
        <Input.TextArea
          rows={3}
          maxLength={200}
          showCount
          value={deleteReason}
          placeholder="例：重复录入"
          onChange={(event) => setDeleteReason(event.target.value)}
        />
        <FieldHint className="mt-1">不少于 4 个字</FieldHint>
      </Modal>
      <Modal
        open={earlyCloseOpen}
        title="提前关闭偏差"
        okText="确认关闭"
        cancelText="取消"
        okButtonProps={{ danger: true, loading: earlyClosing }}
        onOk={handleEarlyClose}
        onCancel={() => setEarlyCloseOpen(false)}
      >
        <FieldHint className="mb-2">
          该操作会跳过剩余环节，把偏差直接置为「已关闭」；关闭原因会记入审核意见与审计日志，关闭后批注与
          AI 分析不可再修改。
        </FieldHint>
        <Input.TextArea
          rows={3}
          maxLength={200}
          showCount
          value={earlyCloseReason}
          placeholder="例：现场整改已完成，无需继续走流程"
          onChange={(event) => setEarlyCloseReason(event.target.value)}
        />
        <FieldHint className="mt-1">必填，不少于 4 个字</FieldHint>
      </Modal>
      <DeviationManageModal
        open={manageOpen && Boolean(ledger.can_manage_edit)}
        ledger={ledger}
        onCancel={() => setManageOpen(false)}
        onUpdated={(next) => {
          setLedgerOverride(next)
          router.refresh()
        }}
      />
      </PageContainer>
    </div>
  )
}