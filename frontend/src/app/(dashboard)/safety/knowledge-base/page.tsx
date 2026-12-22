
'use client'
import { formatError } from '@/lib/errors'
import { useAppError } from '@/components/common/AppErrorProvider'

import {
  useState,
  useCallback,
  useEffect,
  useRef,
} from 'react'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Input,
  Select,
} from 'antd'
import {
  SearchOutlined,
  ImportOutlined,
} from '@ant-design/icons'
import {
  getKnowledgeArticles,
  submitPptGeneration,
  fetchPptGenerationJob,
  generateSummary,
} from '@/actions/safety'
import { usePollingJob } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
import DocumentCardGrid from '@/components/safety/DocumentCardGrid'
import KnowledgeSidebar from '@/components/safety/KnowledgeSidebar'
import KnowledgeFormModal from '@/components/safety/KnowledgeFormModal'
import KnowledgeImportModal from '@/components/safety/KnowledgeImportModal'
import { useKnowledgeStore } from '@/stores/safety'
import type { SafetyKnowledgeArticle } from '@/types/safety'
import { filterByMenuKey } from '@/components/safety'

export default function KnowledgeBasePage() {
  // ── Antd App hook ──────────────────────────────────
  const { message } = useAppError()

  // ── Store ──────────────────────────────────────────
  const {
    queryParams,
    selectedRowKeys,
    setQueryParams,
    setSelectedRowKeys,
  } = useKnowledgeStore()

  // ── Local state ────────────────────────────────────
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [categoryFilter] = useState<string | undefined>()
  const [selectedMenuKey, setSelectedMenuKey] = useState<string | null>(null)
  const [menuCounts, _setMenuCounts] = useState<Map<string, number>>(new Map())
  const [importOpen, setImportOpen] = useState(false)

  // Modal/Drawer visibility
  const [formOpen, setFormOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<SafetyKnowledgeArticle | null>(null)
  const [pptJobId, setPptJobId] = useState<string | null>(null)
  const [pptStartedAt, setPptStartedAt] = useState<number | null>(null)
  const pptDownloadAttemptedRef = useRef(false)

  const pptJob = usePollingJob<Record<string, unknown>>({
    jobId: pptJobId,
    startedAt: pptStartedAt,
    queryKey: queryKeys.safetyPptGenerationJob(pptJobId),
    fetchJob: async (id) => {
      const state = await fetchPptGenerationJob(id)
      return {
        job_id: id,
        status: state.status,
        result: state.result ?? null,
        error: state.error ?? null,
      }
    },
  })

  useEffect(() => {
    if (!pptJobId) return
    const finish = () => {
      setPptJobId(null)
      setPptStartedAt(null)
    }
    if (pptJob.phase === 'done') {
      if (pptDownloadAttemptedRef.current) return
      pptDownloadAttemptedRef.current = true
      const downloadUrl = typeof pptJob.result?.download_url === 'string' ? pptJob.result.download_url : ''
      message.success(typeof pptJob.result?.message === 'string' ? pptJob.result.message : 'PPT 生成成功')
      if (downloadUrl) {
        window.open(`/api/v1/safety/files/${encodeURIComponent(downloadUrl)}`, '_blank')
      }
      finish()
    } else if (pptJob.phase === 'failed') {
      message.error(formatError({ message: pptJob.errorMessage }, 'PPT 生成失败'))
      finish()
    } else if (pptJob.phase === 'timeout') {
      message.error('PPT 生成超时，请重试')
      finish()
    } else if (pptJob.phase === 'unavailable') {
      message.warning('PPT 生成任务状态不可用（服务可能已重启），请重试')
      finish()
    }
  }, [pptJob.phase, pptJob.errorMessage, pptJob.result, pptJobId, message])



  const handleSearch = () => {
    setQueryParams({ page: 1 })
    refetch()
  }

  const _queryClient = useQueryClient()

  const { data: knowledgeData, isLoading, error: queryError, refetch } = useQuery({
    queryKey: ['safety-knowledge', { queryParams, statusFilter, categoryFilter, searchText }],
    queryFn: async () => {
      const pageSize = queryParams.page_size || 200
      const response = await getKnowledgeArticles({
        page: queryParams.page || 1,
        page_size: pageSize,
        status: statusFilter,
        category: categoryFilter,
        keyword: searchText || undefined,
      })
      if (response.code === 200) {
        return { data: response.data as SafetyKnowledgeArticle[], total: response.meta?.total || 0 }
      }
      throw new Error(response.message || '加载失败')
    },
  })

  const loadError = queryError ? formatError(queryError, '加载失败') : null

  // Client-side filtering
  const items = (() => {
    const data = knowledgeData?.data || []
    let filtered = data
    if (selectedMenuKey) {
      filtered = filterByMenuKey(filtered, selectedMenuKey)
    }
    return filtered
  })()

  const loading = isLoading

  // ── Card selection ─────────────────────────────────
  const handleSelectCard = (id: string) => {
    setSelectedRowKeys(
      selectedRowKeys.includes(id)
        ? selectedRowKeys.filter((k) => k !== id)
        : [...selectedRowKeys, id]
    )
  }

  // ── Menu selection ────────────────────────────────
  const handleMenuSelect = useCallback((key: string) => {
    setSelectedMenuKey(key)
    setQueryParams({ page: 1 })
  }, [setQueryParams])

  // ── CRUD actions ───────────────────────────────────
  const handleEdit = (record: SafetyKnowledgeArticle) => {
    setEditingRecord(record)
    setFormOpen(true)
  }

  const handleFormSuccess = () => {
    setFormOpen(false)
    setEditingRecord(null)
    refetch()
  }

  const handleGeneratePpt = async (articleId: string) => {
    try {
      const jobId = await submitPptGeneration(articleId, { template: 'training', style: 'professional' })
      pptDownloadAttemptedRef.current = false
      setPptStartedAt(Date.now())
      setPptJobId(jobId)
      message.success('PPT 生成任务已提交，生成完成后会自动打开')
    } catch (error: unknown) {
      message.error(formatError(error, 'PPT 生成失败'))
    }
  }

  const handleGenerateSummary = async (articleId: string) => {
    const res = await generateSummary(articleId)
    if (res.code === 200 && res.data) {
      message.success(res.message || '摘要生成成功')
      refetch()
    } else {
      message.error(formatError({ message: res.message }, '摘要生成失败'))
    }
  }

  // ── Render ─────────────────────────────────────────
  return (
    <div style={{ display: 'flex', margin: -24, height: 'calc(100vh - 64px)' }}>
      {/* ── Left Sidebar ── */}
      <KnowledgeSidebar
        selectedKey={selectedMenuKey}
        onSelect={handleMenuSelect}
        counts={menuCounts}
        loading={loading}
      />

      {/* ── Right Content ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 24, minWidth: 0 }}>
        {/* ── Header ── */}
        <div style={{ marginBottom: 24 }}>
        <h2
          style={{
            fontSize: 22,
            fontWeight: 600,
            color: '#1a1a1a',
            margin: 0,
            marginBottom: 4,
            lineHeight: 1.3,
          }}
        >
          文档处理中枢
        </h2>
        <p
          style={{
            fontSize: 14,
            color: '#787671',
            margin: 0,
            lineHeight: 1.5,
          }}
        >
          法规标准 · 知识卡片 · Agent 注入 · 智能检索
        </p>
      </div>

      {/* ── 持久化错误诊断 ── */}
      {loadError && (
        <div
          style={{
            marginBottom: 20,
            padding: '12px 16px',
            background: '#fff2f0',
            border: '1px solid #ffccc7',
            borderRadius: 8,
            fontSize: 13,
            color: '#a8071a',
            lineHeight: 1.6,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
          }}
        >
          <strong style={{ fontSize: 14 }}>⚠️ API 请求失败</strong>
          <br />
          {loadError}
          <br />
          <button
            type="button"
            onClick={() => { void refetch() }}
            style={{
              marginTop: 8,
              cursor: 'pointer',
              background: '#a8071a',
              color: '#fff',
              border: 'none',
              borderRadius: 4,
              padding: '4px 12px',
              fontSize: 12,
            }}
          >
            重试
          </button>
        </div>
      )}

      {/* ── White Card Container ── */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 12,
          border: '1px solid #e5e3df',
          padding: '16px 20px',
        }}
      >
        {/* ── Filter Bar ── */}
        <div
          style={{
            marginBottom: 16,
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          <Select
            placeholder="状态"
            allowClear
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v)
              setQueryParams({ page: 1 })
            }}
            style={{ width: 100 }}
            options={[
              { value: 'draft', label: '草稿' },
              { value: 'published', label: '已发布' },
              { value: 'archived', label: '已归档' },
            ]}
          />
          <Input
            placeholder="搜索标题/内容/标签"
            prefix={<SearchOutlined style={{ color: '#a4a097' }} />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onPressEnter={handleSearch}
            allowClear
            style={{ width: 240 }}
          />

          <div style={{ flex: 1 }} />

          <Button
            icon={<ImportOutlined />}
            onClick={() => setImportOpen(true)}
          >
            导入
          </Button>

          <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>
            查询
          </Button>
        </div>

        {/* ── Card Grid ── */}
        <DocumentCardGrid
          articles={items}
          loading={loading}
          selectedCardIds={selectedRowKeys}
          onSelectCard={handleSelectCard}
          onArticleClick={handleEdit}
          onEdit={handleEdit}
          onGeneratePpt={handleGeneratePpt}
          onGenerateSummary={handleGenerateSummary}
        />
      </div>

      {/* ── Modals & Drawer ── */}
      <KnowledgeFormModal
        open={formOpen}
        editingRecord={editingRecord}
        onClose={() => {
          setFormOpen(false)
          setEditingRecord(null)
        }}
        onSuccess={handleFormSuccess}
      />

      <KnowledgeImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={() => { refetch(); setImportOpen(false) }}
      />
      </div>
    </div>
  )
}
