'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
/**
 * 申报进度查询（审评进度）
 * 视觉按 review-progress-redesign.html 原型实现：
 * - 页头 + 4 张 KPI 卡（数字滚动入场）
 * - 审评节点导轨（10 节点单行 + 流动虚线 + 轮回点亮动画）
 * - 六列表格：药品名称 / 类型 / 受理日期 / 审评进度（十分段条 + x/10）/ 当前节点 / 操作
 * 数据全部来自真实接口：/registration/drugs、/drugs/nodes、/drugs/{id}/prediction
 */

import type { components } from '@/types/generated/schema'
import {
  usePathname,
  useRouter } from 'next/navigation'
import { useCallback,
  useEffect,
  useMemo,
  useState } from 'react'
import Link from 'next/link'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
  Popconfirm,
  Drawer,
  Empty,
  Spin,
  Switch,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import {
  Drug,
  fetchDrugs, fetchDrugPrediction, fetchProjectsByDrug,
} from '@/lib/api/client/registration'
import { ApiError } from '@/lib/api/client'
import { createDrug, updateDrug, deleteDrug } from '@/actions/registration'
import { ReviewFlowGuide } from './ReviewFlowGuide'
import { projectStatusMeta } from './projectStatus'
import ui from './registration-ui.module.css'
import styles from './review-progress.module.css'
import {
  IconRefresh, IconPlus, IconFlask, IconBulb, IconClock, IconShieldCheck,
  IconTrash, IconCheck, IconList,
} from './RegistrationIcons'

type DrugType = '仿制药' | '创新药' | '原料药'
type ProgressStatus = 'review' | 'bufa' | 'awaiting_resume' | 'approved'

const PAGE_SIZE = 10
const TOTAL_NODES = 10

interface RowProgress {
  current: number | null
  approved: boolean
  status: ProgressStatus
}

/** 进度状态徽章：专业审评中（紫）/ 发补中（橙）/ 等待恢复审评（青）/ 已获批（绿） */
const PROGRESS_STATUS_META: Record<ProgressStatus, { label: string; tagClass: string }> = {
  review: { label: 'CDE专业审评中', tagClass: ui.tagBrand },
  bufa: { label: 'CDE发补中', tagClass: ui.tagWarn },
  awaiting_resume: { label: '等待恢复审评', tagClass: ui.tagTeal },
  approved: { label: '已获批', tagClass: ui.tagOk },
}

/** 列表行进度：直接读后端 stage（progress_status 由后端统一判定，前端只渲染） */
function computeRowProgress(drug: Drug): RowProgress {
  const stage = drug.stage
  const approved = stage?.approved ?? false
  return {
    approved,
    current: approved ? null : (stage?.current_node_index ?? null),
    status: stage?.progress_status ?? 'review',
  }
}

/** KPI 数字滚动入场：0 → 目标值，900ms 三次缓出；减弱动效时直接显示终值 */
function CountUp({ value, delay = 0 }: { value: number; delay?: number }) {
  const [display, setDisplay] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? value : 0,
  )

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // 初始值已是目标值，无需动画
      return
    }
    let raf = 0
    const startTimer = window.setTimeout(() => {
      const dur = 900
      const t0 = performance.now()
      const tick = (t: number) => {
        const p = Math.min((t - t0) / dur, 1)
        const e = 1 - Math.pow(1 - p, 3)
        setDisplay(Math.round(value * e))
        if (p < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }, delay)
    // 兜底：动画结束后写回真实值，防止 rAF 被挂起时数字停在中间值
    const fallback = window.setTimeout(() => setDisplay(value), delay + 900 + 300)
    return () => {
      clearTimeout(startTimer)
      clearTimeout(fallback)
      cancelAnimationFrame(raf)
    }
  }, [value, delay])

  return <>{display}</>
}

export function ReviewPageClient() {
  const router = useRouter()
  const pathname = usePathname()
  const { message } = useAppError()
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('全部')
  const [yearFilter, setYearFilter] = useState<string>('全部')
  const [selectedDrug, setSelectedDrug] = useState<Drug | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  // 从概览页「?drug=xxx」进入时只定位一次，避免轮询刷新反复弹抽屉
  const [focusedConsumed, setFocusedConsumed] = useState(false)
  // 节点时间轴展开状态：默认只展开节点8「发补递交」，其余折叠，支持多个同时展开
  const [expandedNodes, setExpandedNodes] = useState<Set<number>>(() => new Set([8]))
  // 节点8 恢复审评日期选择器的显隐（细化版：按钮/胶囊 ↔ 日期选择）
  const [resumePickerOpen, setResumePickerOpen] = useState(false)
  // 节点操作乐观更新：本抽屉会话内的本地覆盖，操作后立即反映，关闭抽屉时清空
  const [nodeOverrides, setNodeOverrides] = useState<
    Record<number, { actual_date?: string | null; skipped?: boolean | null; resume_review_date?: string | null }>
  >({})

  const [addModalOpen, setAddModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [page, setPage] = useState(1)
  const [registrationNo, setRegistrationNo] = useState('')

  const [registrationSaving, setRegistrationSaving] = useState(false)
  const [form] = Form.useForm()

  const queryClient = useQueryClient()

  const { data: drugs = [], isLoading: drugsLoading } = useQuery({
    queryKey: ['registration-drugs'],
    queryFn: fetchDrugs,
  })

  // 概览页点击品种行 → /registration/review?drug=<id>：
  // 深链目标由 URL + 列表派生（useMemo），不用 effect 取数/写 state
  const focusedId = useMemo(
    () => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("drug")),
    [],
  )
  const focusedDrug = useMemo(
    () => (focusedId && !focusedConsumed ? (drugs.find(d => d.id === focusedId) ?? null) : null),
    [focusedId, drugs, focusedConsumed],
  )

  // 用户手动选择优先，否则回落到深链目标
  const activeDrug = selectedDrug ?? focusedDrug
  const drawerVisible = drawerOpen || Boolean(focusedDrug)
  // 深链进入时用该品种的登记号作为初值
  const registrationValue = registrationNo || (activeDrug?.registration_number ?? '')
  // 节点8 的恢复审评日期：从 drugs 列表取最新值（selectedDrug 是打开抽屉时的快照，节点保存后不会更新）
  const node8ResumeDate = useMemo(() => {
    if (!activeDrug) return null
    const fresh = drugs.find(d => d.id === activeDrug.id)
    return fresh?.nodes?.find(n => n.node_index === 8)?.resume_review_date ?? null
  }, [activeDrug, drugs])

  const { data: prediction, isLoading: predictionLoading } = useQuery({
    queryKey: ['registration-drug-prediction', activeDrug?.id],
    queryFn: async () => {
      if (!activeDrug) return null
      try {
        return await fetchDrugPrediction(activeDrug.id)
      } catch (error) {
        // 药品刚被删除时（404）静默返回空，避免删除后仍请求已删药品触发全局错误提示
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
    enabled: !!activeDrug && drawerVisible,
  })

  const { data: drugProjects = [] } = useQuery({
    queryKey: ['registration-drug-projects', activeDrug?.id],
    queryFn: () => fetchProjectsByDrug(activeDrug!.id),
    enabled: !!selectedDrug && drawerOpen,
  })

  const loading = drugsLoading

  const refreshData = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['registration-drugs'] })
    queryClient.invalidateQueries({ queryKey: ['registration-review-nodes'] })
    queryClient.invalidateQueries({ queryKey: ['registration-drug-prediction'] })
    queryClient.invalidateQueries({ queryKey: ['registration-ledger-summary'] })
    // 受理号登记 / 节点推进都会回写关联项目状态，抽屉内「关联注册项目」需即时刷新
    queryClient.invalidateQueries({ queryKey: ['registration-drug-projects'] })
    queryClient.invalidateQueries({ queryKey: ['registration-projects'] })
    queryClient.invalidateQueries({ queryKey: ['registration-projects-kpi'] })
  }, [queryClient])

  // 年份筛选选项：从数据派生，避免硬编码年份失效
  const years = useMemo(() => {
    const set = new Set<string>()
    drugs.forEach(d => {
      const y = d.acceptance_date.slice(0, 4)
      if (y) set.add(y)
    })
    return Array.from(set).sort()
  }, [drugs])

  const filtered = useMemo(() => drugs.filter(d => {
    if (search && !d.name.includes(search)) return false
    if (typeFilter !== '全部' && d.type !== typeFilter) return false
    if (yearFilter !== '全部' && !d.acceptance_date.startsWith(yearFilter)) return false
    return true
  }), [drugs, search, typeFilter, yearFilter])

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)))
  const pagedDrugs = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  )
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))

  // KPI 卡：全局口径（不随搜索/筛选变化）
  const stats = useMemo(() => ({
    total: drugs.length,
    innovative: drugs.filter(d => d.type === '创新药').length,
    // 审评中 = 尚未获批（含专业审评中 / 发补中 / 等待恢复审评）
    inProgress: drugs.filter(d => (d.stage ? d.stage.progress_status !== 'approved' : false)).length,
    approved: drugs.filter(d => d.stage?.approved ?? false).length,
  }), [drugs])

  const handleAdd = async (values: {
    name: string
    type: DrugType
    acceptance_date: Dayjs
    registration_number: string
  }) => {
    setSubmitting(true)
    try {
      await createDrug({
        name: values.name,
        type: values.type,
        acceptance_date: values.acceptance_date.format('YYYY-MM-DD'),
        registration_number: values.registration_number.trim(),
      })
      message.success('添加成功')
      setAddModalOpen(false)
      form.resetFields()
      refreshData()
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        message.error('登记号已存在，请更换')
      } else {
        message.error('添加失败')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteDrug(id)
      message.success('删除成功')
      if (activeDrug?.id === id) { setSelectedDrug(null); setDrawerOpen(false) }
      refreshData()
    } catch {
      message.error('删除失败')
    }
  }

  const handleUpdateNode = async (
    drugId: string,
    nodeIndex: number,
    payload: Omit<components['schemas']['DrugNodeUpdate'], 'node_index'>,
  ) => {
    // 乐观更新：先本地覆盖让控件立即反映，再静默保存；失败回滚该节点覆盖
    setNodeOverrides(prev => ({ ...prev, [nodeIndex]: { ...prev[nodeIndex], ...payload } }))
    try {
      // 契约类型取自生成 schema；失败由 apiFetch 抛错，统一走 catch
      await updateDrug(drugId, {
        nodes: [{ ...payload, node_index: nodeIndex }],
      })
    } catch {
      message.error('更新失败')
      setNodeOverrides(prev => {
        const next = { ...prev }
        delete next[nodeIndex]
        return next
      })
    }
  }

  const openDetail = (drug: Drug) => {
    setSelectedDrug(drug)
    setRegistrationNo(drug.registration_number ?? '')
    setDrawerOpen(true)
  }


  const handleSaveRegistrationNo = async () => {
    if (!activeDrug || registrationSaving) return
    setRegistrationSaving(true)
    try {
      // updateDrug 失败会抛 ApiError（apiFetch 非 2xx 即抛），此处无需再判 success 字段
      await updateDrug(activeDrug.id, { registration_number: registrationValue.trim() || null })
      message.success('登记号已保存')
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        message.error('登记号已存在，请更换')
      } else {
        message.error('保存失败')
      }
    } finally {
      setRegistrationSaving(false)
    }
  }

  const statCards = [
    { key: 'total', label: '药品总数', value: stats.total, sub: '在册申报品种', icon: IconFlask, accent: 'var(--brand-600)', accentBg: 'var(--brand-50)' },
    { key: 'innovative', label: '创新药', value: stats.innovative, sub: '创新药申报数量', icon: IconBulb, accent: 'var(--info-600)', accentBg: 'var(--info-50)' },
    { key: 'inProgress', label: '审评中', value: stats.inProgress, sub: '尚未获批（含发补、等待恢复审评）', icon: IconClock, accent: 'var(--warn-600)', accentBg: 'var(--warn-50)' },
    { key: 'approved', label: '已获批', value: stats.approved, sub: '已获批准的品种', icon: IconShieldCheck, accent: 'var(--ok-600)', accentBg: 'var(--ok-50)' },
  ]

  const completedCount = prediction?.completed_nodes ?? 0
  const summaryPercent = prediction?.total_nodes
    ? Math.round((completedCount / prediction.total_nodes) * 100)
    : 0

  return (
    <div className={styles.reviewPage}>
      {/* 页头 */}
      <div className={styles.pageHead}>
        <div>
          <div className={styles.pageTitle}>
            <div className={styles.titleIco}>{IconClock}</div>
            <h1>申报进度查询</h1>
          </div>
          <div className={styles.pageSub}>审评节点进度跟踪与查询</div>
        </div>
        <div className={styles.headActions}>
          <button type="button" className={styles.btn} onClick={refreshData} disabled={loading}>
            {IconRefresh}
            刷新
          </button>
          <button type="button" className={styles.btnPrimary} onClick={() => setAddModalOpen(true)}>
            {IconPlus}
            添加药品
          </button>
        </div>
      </div>

      {/* ① KPI 条 */}
      <div className={styles.kpiRow} aria-label="进度概览">
        {statCards.map((card, i) => (
          <div
            key={card.key}
            className={styles.kpi}
            tabIndex={0}
            style={{ '--accent': card.accent, '--accent-bg': card.accentBg } as React.CSSProperties}
          >
            <div className={styles.kpiTop}>
              <div className={styles.kpiChip}>{card.icon}</div>
              <div className={styles.kpiLabel}>{card.label}</div>
            </div>
            <div className={styles.kpiNum}>
              <CountUp value={card.value} delay={120 + i * 90} />
            </div>
            <div className={styles.kpiSub}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* ② 审评节点导轨 */}
      <ReviewFlowGuide />

      {/* ③ 进度表格面板 */}
      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <div className={styles.panelIco}>{IconList}</div>
          <div className={styles.panelTitle}>审评进度</div>
          <span className={styles.countPill}>{filtered.length}</span>
          <div className={styles.toolbar}>
            <div className={styles.search}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="text"
                placeholder="药品名称"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <select className={styles.select} value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
              <option value="全部">全部类型</option>
              <option value="原料药">原料药</option>
              <option value="创新药">创新药</option>
              <option value="仿制药">仿制药</option>
            </select>
            <select className={styles.select} value={yearFilter} onChange={e => setYearFilter(e.target.value)}>
              <option value="全部">全部年份</option>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        </div>

        <div className={styles.tableWrap}>
          {loading ? (
            <div className={styles.emptyRow}><Spin /></div>
          ) : pagedDrugs.length === 0 ? (
            <div className={styles.emptyRow}>暂无数据</div>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.th}>药品名称</th>
                  <th className={styles.th}>类型</th>
                  <th className={styles.th}>受理日期</th>
                  <th className={styles.th}>审评进度</th>
                  <th className={styles.th}>当前状态</th>
                  <th className={styles.th}>操作</th>
                </tr>
              </thead>
              <tbody>
                {pagedDrugs.map(record => {
                  const p = computeRowProgress(record)
                  const current = p.approved ? TOTAL_NODES : (p.current ?? 0)
                  return (
                    <tr key={record.id} className={styles.row} tabIndex={0} onClick={() => openDetail(record)}>
                      <td className={styles.td}>
                        <div className={styles.drug}>
                          <div className={styles.drugIco}>{IconFlask}</div>
                          <div>
                            <div className={styles.drugName}>{record.name}</div>
                            <div className={styles.drugSub}>
                              {record.registration_number ? `登记号 ${record.registration_number}` : '未登记登记号'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className={styles.td}><span className={ui.tagBrand}>{record.type}</span></td>
                      <td className={styles.td}>{record.acceptance_date}</td>
                      <td className={styles.td}>
                        <div className={styles.prog}>
                          <div className={styles.steps}>
                            {Array.from({ length: TOTAL_NODES }, (_, idx) => {
                              const i = idx + 1
                              const cls = p.approved || i < current
                                ? styles.segmentDone
                                : i === current
                                  ? styles.segmentCur
                                  : styles.segment
                              return (
                                <i
                                  key={i}
                                  className={cls}
                                  style={{ animationDelay: `${0.5 + idx * 0.05}s` }}
                                />
                              )
                            })}
                          </div>
                          <span className={styles.pct}>{current}/{TOTAL_NODES}</span>
                        </div>
                      </td>
                      <td className={styles.td}>
                        <span className={PROGRESS_STATUS_META[p.status].tagClass}>
                          {PROGRESS_STATUS_META[p.status].label}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <button type="button" className={styles.link} onClick={e => { e.stopPropagation(); openDetail(record) }}>
                          详情 ›
                        </button>
                        <span onClick={e => e.stopPropagation()}>
                          <Popconfirm title="确定删除？" onConfirm={() => handleDelete(record.id)} okText="确定" cancelText="取消">
                            <button type="button" className={styles.opDel} title="删除">
                              {IconTrash}
                            </button>
                          </Popconfirm>
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className={styles.panelFoot}>
          <span>共 {filtered.length} 条</span>
          <div className={styles.pager}>
            <button type="button" className={styles.pg} disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>‹</button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
              <button
                key={p}
                type="button"
                className={`${styles.pg} ${p === safePage ? styles.on : ''}`}
                onClick={() => setPage(p)}
              >
                {p}
              </button>
            ))}
            <button type="button" className={styles.pg} disabled={safePage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>›</button>
          </div>
        </div>
      </div>

      {/* 详情抽屉：540px，摘要卡 + 节点时间轴 */}
      <Drawer
        size={540}
        open={drawerVisible}
        onClose={() => {
          setDrawerOpen(false)
          setSelectedDrug(null)
          setFocusedConsumed(true)
          setResumePickerOpen(false)
          setNodeOverrides({})
          refreshData()
          if (focusedId) router.replace(pathname)
        }}
        title={
          activeDrug && (
            <div>
              <div className={styles.drawerName}>
                {activeDrug.name}
                <span className={ui.tagBrand}>{activeDrug.type}</span>
                {activeDrug.stage && (
                  <span className={PROGRESS_STATUS_META[activeDrug.stage.progress_status ?? 'review'].tagClass}>
                    {PROGRESS_STATUS_META[activeDrug.stage.progress_status ?? 'review'].label}
                  </span>
                )}
              </div>
              <div className={styles.drawerSub}>受理日期：{activeDrug.acceptance_date}</div>
            </div>
          )
        }
        styles={{ body: { padding: 0 } }}
      >
        <div className={`${ui.tokenScope} ${styles.drawerBody}`}>
          {activeDrug && (
            <Spin spinning={predictionLoading}>
              {prediction && (
                <>
                  <div className={styles.summary}>
                    <div className={styles.summaryTop}>
                      <span className={styles.summaryLabel}>整体进度</span>
                      <span className={styles.summaryNum}>
                        {completedCount}/{prediction.total_nodes} · {summaryPercent}%
                      </span>
                    </div>
                    <div className={styles.summaryBar}>
                      <i className={styles.summaryBarFill} style={{ width: `${summaryPercent}%` }} />
                    </div>
                    <div className={styles.summaryDates}>
                      <div>
                        <div className={styles.dLabel}>受理日期</div>
                        <div className={styles.dVal}>{activeDrug.acceptance_date}</div>
                      </div>
                      {prediction.estimated_approval_date && (
                        <div>
                          <div className={styles.dLabel}>预计获批</div>
                          <div className={styles.dValKey}>{prediction.estimated_approval_date}</div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className={styles.acceptanceRow}>
                    <span className={styles.acceptanceLabel}>登记号</span>
                    <Input
                      size="small"
                      placeholder="请输入 CDE 登记平台登记号（Y 开头）"
                      value={registrationValue}
                      onChange={e => setRegistrationNo(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className={styles.acceptanceSave}
                      disabled={registrationSaving || registrationNo.trim() === (activeDrug?.registration_number ?? '')}
                      onClick={() => void handleSaveRegistrationNo()}
                    >
                      保存
                    </button>
                  </div>

                  <div className={styles.tlTitle}>
                    关联注册项目
                    <span className={styles.tlCount}>共 {drugProjects.length} 个</span>
                  </div>
                  {drugProjects.length > 0 ? (
                    <div className={styles.projList}>
                      {drugProjects.map(project => {
                        const cfg = projectStatusMeta(project.status)
                        return (
                          <Link
                            key={project.id}
                            href={`/registration/projects?project=${project.id}`}
                            className={styles.projItem}
                          >
                            <span className={styles.projName}>
                              {project.market} · {project.registration_type || '注册'}
                            </span>
                            <span className={cfg.tagClass}>{cfg.label}</span>
                            <span className={styles.projMeta}>
                              {project.owner || '未指定负责人'}
                              {project.expected_completion_at ? ` · 预计 ${project.expected_completion_at}` : ''}
                            </span>
                            <span className={styles.projLink}>查看 ›</span>
                          </Link>
                        )
                      })}
                    </div>
                  ) : (
                    <div className={styles.projEmpty}>
                      <div className={styles.projEmptyText}>该品种暂未关联注册项目</div>
                      <Link href="/registration/projects" className={styles.projEmptyLink}>
                        去注册项目页创建 ›
                      </Link>
                    </div>
                  )}

                  <div className={styles.tlTitle}>
                    审评节点
                    <span className={styles.tlCount}>共 {prediction.total_nodes} 个</span>
                  </div>
                  {prediction.nodes.map(node => {
                    const override = nodeOverrides[node.node_index]
                    const effectiveSkipped = override?.skipped ?? (node.status === 'skipped')
                    const effectiveActual = override?.actual_date !== undefined
                      ? override.actual_date
                      : node.actual_date
                    const effectiveResume = override?.resume_review_date !== undefined
                      ? override.resume_review_date
                      : node8ResumeDate
                    const stateClass =
                      node.status === 'in_progress' ? styles.tlItemCurrent
                      : node.status === 'completed' ? styles.tlItemDone
                      : ''
                    const isNode8 = node.node_index === 8
                    const expanded = expandedNodes.has(node.node_index)
                    return (
                      <div
                        key={node.node_index}
                        className={`${styles.tlItem} ${stateClass} ${expanded ? styles.tlItemExpanded : ''}`}
                        onClick={() =>
                          setExpandedNodes(prev => {
                            const next = new Set(prev)
                            if (next.has(node.node_index)) next.delete(node.node_index)
                            else next.add(node.node_index)
                            return next
                          })
                        }
                      >
                        <div className={styles.tlDot}>
                          {node.status === 'completed' ? IconCheck
                            : node.status === 'skipped' ? '–'
                            : node.node_index}
                        </div>
                        <div className={styles.tlBody}>
                          <div className={styles.tlRow}>
                            <span className={node.status === 'skipped' ? styles.tlNameSkipped : styles.tlName}>
                              {node.node_name}
                            </span>
                            {node.status === 'in_progress' && (
                              <span className={ui.tagBrand}>进行中</span>
                            )}
                            {!expanded && <span className={styles.tlManage}>标记 ›</span>}
                          </div>
                          <div className={styles.tlMeta}>
                            {node.status === 'skipped'
                              ? '该节点不发生（已跳过）'
                              : node.actual_date
                                ? `实际：${node.actual_date}`
                                : node.status === 'completed'
                                  ? `预计通过：${node.estimated_date ?? '-'}`
                                  : `预计：${node.estimated_date ?? '-'}`}
                          </div>
                          {expanded && (
                            <div
                              className={`${styles.tlControls} ${isNode8 ? styles.tlControlsCol : ''}`}
                              onClick={e => e.stopPropagation()}
                            >
                              {isNode8 ? (
                                <>
                                  <div className={styles.tlRow8}>
                                    <span className={styles.tlLabel}>发补递交</span>
                                    {node.status !== 'skipped' ? (
                                      <>
                                        <DatePicker
                                          size="small"
                                          placeholder="选择完成日期"
                                          value={effectiveActual ? dayjs(effectiveActual) : null}
                                          defaultPickerValue={node.estimated_date ? dayjs(node.estimated_date) : undefined}
                                          onChange={(date: Dayjs | null) =>
                                            handleUpdateNode(activeDrug.id, 8, {
                                              actual_date: date ? date.format('YYYY-MM-DD') : null,
                                            })
                                          }
                                        />
                                        {effectiveActual && (
                                          <button
                                            type="button"
                                            className={styles.undoLink}
                                            onClick={() => handleUpdateNode(activeDrug.id, 8, { actual_date: null })}
                                          >
                                            撤销完成
                                          </button>
                                        )}
                                      </>
                                    ) : (
                                      <span className={styles.tlRow8Hint}>该节点已跳过，无需填写</span>
                                    )}
                                  </div>
                                  {node.status !== 'skipped' && (
                                    <div className={styles.tlRow8}>
                                      <span className={styles.tlLabel}>恢复审评</span>
                                      {resumePickerOpen ? (
                                        <DatePicker
                                          size="small"
                                          open
                                          autoFocus
                                          value={effectiveResume ? dayjs(effectiveResume) : null}
                                          defaultPickerValue={node.estimated_date ? dayjs(node.estimated_date) : undefined}
                                          onChange={(date: Dayjs | null) => {
                                            handleUpdateNode(activeDrug.id, 8, {
                                              resume_review_date: date ? date.format('YYYY-MM-DD') : null,
                                            })
                                            setResumePickerOpen(false)
                                          }}
                                          onOpenChange={open => {
                                            if (!open) setResumePickerOpen(false)
                                          }}
                                        />
                                      ) : effectiveResume ? (
                                        <>
                                          <span className={styles.resumePill}>
                                            <span className={styles.resumePillLabel}>CDE恢复审评计时</span>
                                            <b>{effectiveResume}</b>
                                          </span>
                                          <button
                                            type="button"
                                            className={styles.undoLink}
                                            onClick={() => setResumePickerOpen(true)}
                                          >
                                            修改
                                          </button>
                                          <button
                                            type="button"
                                            className={styles.undoLink}
                                            onClick={() => handleUpdateNode(activeDrug.id, 8, { resume_review_date: null })}
                                          >
                                            清空
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          className={styles.resumeBtn}
                                          onClick={() => setResumePickerOpen(true)}
                                        >
                                          🕒 CDE恢复审评计时
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <>
                                  {node.status !== 'skipped' && (
                                    <>
                                      <span>标记完成日期</span>
                                      <DatePicker
                                        size="small"
                                        placeholder="选择日期"
                                        value={effectiveActual ? dayjs(effectiveActual) : null}
                                        defaultPickerValue={node.estimated_date ? dayjs(node.estimated_date) : undefined}
                                        onChange={(date: Dayjs | null) =>
                                          handleUpdateNode(activeDrug.id, node.node_index, {
                                            actual_date: date ? date.format('YYYY-MM-DD') : null,
                                          })
                                        }
                                      />
                                      {effectiveActual && (
                                        <button
                                          type="button"
                                          className={styles.undoLink}
                                          onClick={() => handleUpdateNode(activeDrug.id, node.node_index, { actual_date: null })}
                                        >
                                          撤销完成
                                        </button>
                                      )}
                                    </>
                                  )}
                                  {node.node_index <= 6 && (
                                    <>
                                      <span>跳过此节点</span>
                                      <Switch
                                        size="small"
                                        checked={effectiveSkipped}
                                        onChange={checked =>
                                          handleUpdateNode(activeDrug.id, node.node_index, { skipped: checked })
                                        }
                                      />
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </>
              )}
              {!prediction && !predictionLoading && (
                <Empty description="预测数据加载失败" />
              )}
            </Spin>
          )}
        </div>
      </Drawer>

      {/* 添加药品弹窗 */}
      <Modal
        title="添加药品"
        open={addModalOpen}
        onCancel={() => { setAddModalOpen(false); form.resetFields() }}
        onOk={() => form.submit()}
        confirmLoading={submitting}
      >
        <Form form={form} layout="vertical" onFinish={handleAdd}>
          <Form.Item name="name" label="药品名称" rules={[{ required: true, message: '请输入药品名称' }]}>
            <Input placeholder="请输入药品名称" />
          </Form.Item>
          <Form.Item name="registration_number" label="登记号" rules={[{ required: true, message: '请输入登记号' }]}>
            <Input placeholder="请输入 CDE 登记平台登记号（Y 开头）" />
          </Form.Item>
          <Form.Item name="type" label="药品类型" rules={[{ required: true, message: '请选择类型' }]}>
            <Select
              placeholder="请选择类型"
              options={[
                { label: '创新药', value: '创新药' },
                { label: '仿制药', value: '仿制药' },
                { label: '原料药', value: '原料药' },
              ]}
            />
          </Form.Item>
          <Form.Item name="acceptance_date" label="受理日期" rules={[{ required: true, message: '请选择日期' }]}>
            <DatePicker className="w-full" placeholder="请选择受理日期" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
