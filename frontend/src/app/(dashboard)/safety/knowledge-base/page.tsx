
'use client'
import { formatError } from '@/lib/errors'
import { useAppError } from '@/components/common/AppErrorProvider'

import {
  useState,
  useCallback } from 'react'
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
  generateKnowledgeCard,
  generatePpt,
  generateSummary,
} from '@/actions/safety'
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
  const [cardStatusFilter, setCardStatusFilter] = useState<string | undefined>()
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selectedMenuKey, setSelectedMenuKey] = useState<string | null>(null)
  const [menuCounts, _setMenuCounts] = useState<Map<string, number>>(new Map())
  const [importOpen, setImportOpen] = useState(false)

  // Modal/Drawer visibility
  const [formOpen, setFormOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<SafetyKnowledgeArticle | null>(null)



  const handleSearch = () => {
    setQueryParams({ page: 1 })
    refetch()
  }

  const _queryClient = useQueryClient()

  const { data: knowledgeData, isLoading, refetch } = useQuery({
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
      return { data: [], total: 0 }
    },
  })

  // Client-side filtering
  const items = (() => {
    const data = knowledgeData?.data || []
    let filtered = data
    if (selectedMenuKey) {
      filtered = filterByMenuKey(filtered, selectedMenuKey)
    }
    if (cardStatusFilter === 'has_card') {
      filtered = filtered.filter((a) => a.knowledge_card != null)
    } else if (cardStatusFilter === 'no_card') {
      filtered = filtered.filter((a) => !a.knowledge_card)
    }
    return filtered
  })()

  const _total = (() => {
    const totalCount = knowledgeData?.total || 0
    return cardStatusFilter || selectedMenuKey ? items.length : totalCount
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

  const handleGenerateCard = async (articleId: string) => {
    const res = await generateKnowledgeCard(articleId)
    if (res.code === 200 && res.data) {
      message.success(res.message || '知识卡片生成成功')
      refetch()
    } else {
      message.error(formatError({ message: res.message }, '生成失败'))
    }
  }

  const handleGeneratePpt = async (articleId: string) => {
    const res = await generatePpt(articleId, { template: 'training', style: 'professional' })
    if (res.code === 200 && res.data) {
      message.success(res.message || 'PPT 生成成功')
      if (res.data.download_url) {
        window.open(`/api/v1/safety/files/${encodeURIComponent(res.data.download_url)}`, '_blank')
      }
    } else {
      message.error(formatError({ message: res.message }, 'PPT 生成失败'))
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
            onClick={() => { setLoadError(null); refetch(); }}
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
          <Select
            placeholder="卡片状态"
            allowClear
            value={cardStatusFilter}
            onChange={(v) => {
              setCardStatusFilter(v)
              setQueryParams({ page: 1 })
            }}
            style={{ width: 120 }}
            options={[
              { value: 'has_card', label: '有知识卡片' },
              { value: 'no_card', label: '无知识卡片' },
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
          onGenerateCard={handleGenerateCard}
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
