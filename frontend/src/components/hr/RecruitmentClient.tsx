'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import {
  Button,
  Radio,
  Input,
  Tabs,
} from 'antd'
import {
  SearchOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  PlusOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Candidate } from '@/types/hr'
import { fetchCandidates } from '@/lib/api/client/hr'
import {
  deleteCandidateAction,
} from '@/actions/hr'
import CandidateListView from './CandidateListView'
import CandidateCardView from './CandidateCardView'
import CreateCandidateModal from './CreateCandidateModal'
import { PageContainer, PageHeader } from '@/components/ui'

interface RecruitmentClientProps {
  initialCandidates: Candidate[]
  initialTotal: number
}

export default function RecruitmentClient({
  initialCandidates,
  initialTotal }: RecruitmentClientProps) {
  const { message } = useAppError()
  const queryClient = useQueryClient()
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [activeTab, setActiveTab] = useState<'all' | 'recommended'>('all')
  const [modalOpen, setModalOpen] = useState(false)

  const { data, isLoading: loading } = useQuery({
    queryKey: ['hr-candidates', { searchKeyword, activeTab, page, pageSize }],
    queryFn: async () => {
      const res = await fetchCandidates({
        keyword: searchKeyword || undefined,
        recommendation_level: activeTab === 'recommended' ? '推荐,强烈推荐' : undefined,
        page,
        page_size: pageSize })
      return { candidates: res.data, total: res.meta?.total || 0 }
    },
  })

  const candidates = data?.candidates || initialCandidates
  const total = data?.total || initialTotal

  const handlePageChange = (newPage: number, newPageSize: number) => {
    setPage(newPage)
    setPageSize(newPageSize)
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteCandidateAction(id)
      message.success('删除成功')
      queryClient.invalidateQueries({ queryKey: ['hr-candidates'] })
    } catch (err: unknown) {
      message.error(formatError(err, '删除失败'))
    }
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="候选人筛选"
        actions={
          <div className="flex items-center gap-2.5">
            <Radio.Group
              value={viewMode}
              onChange={(e) => setViewMode(e.target.value)}
              optionType="button"
              buttonStyle="solid"
            >
              <Radio.Button value="list">
                <UnorderedListOutlined /> 列表
              </Radio.Button>
              <Radio.Button value="card">
                <AppstoreOutlined /> 卡片
              </Radio.Button>
            </Radio.Group>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setModalOpen(true)}
            >
              新建候选人
            </Button>
          </div>
        }
      />

      <Tabs
        activeKey={activeTab}
        onChange={(key) => {
          setActiveTab(key as 'all' | 'recommended')
          setPage(1)
        }}
        items={[
          {
            key: 'all',
            label: '全部候选',
            children: null },
          {
            key: 'recommended',
            label: '推荐候选',
            children: null },
        ]}
      />

      <div className="flex flex-wrap gap-3 items-center">
        <Input
          placeholder="搜索姓名或职位"
          value={searchKeyword}
          onChange={(e) => setSearchKeyword(e.target.value)}
          prefix={<SearchOutlined />}
          className="w-64"
          allowClear
        />
      </div>

      {viewMode === 'list' ? (
        <CandidateListView
          candidates={candidates}
          total={total}
          page={page}
          pageSize={pageSize}
          loading={loading}
          onPageChange={handlePageChange}
          onDelete={handleDelete}
        />
      ) : (
        <CandidateCardView
          candidates={candidates}
          total={total}
          page={page}
          pageSize={pageSize}
          loading={loading}
          onPageChange={handlePageChange}
          onDelete={handleDelete}
        />
      )}

      <CreateCandidateModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={() => {
          setModalOpen(false)
          queryClient.invalidateQueries({ queryKey: ['hr-candidates'] })
        }}
      />
    </PageContainer>
  )
}
