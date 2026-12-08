'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useCallback } from 'react'
import {
  Table,
  Tag,
  Space,
  Button,
  Input,
  Select,
} from 'antd'
import { EditOutlined, DeleteOutlined, SearchOutlined } from '@ant-design/icons'
import { ResearchProject, ResearchProjectStage, ResearchProjectStatus } from '@/types/research'
import { useResearchStore } from '@/stores/research'
import { deleteResearchProject } from '@/actions/research'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { PERM } from '@/lib/permissions/codes'

const stageConfig: Record<ResearchProjectStage, { color: string; bgColor: string }> = {
  '立项': { color: '#1677ff', bgColor: '#e6f4ff' },
  '研发中试': { color: '#7b3ff2', bgColor: '#e6e0f5' },
  '验证': { color: '#dd5b00', bgColor: '#fff7e6' },
  '注册': { color: '#13c2c2', bgColor: '#e6fffb' },
  '商业化': { color: '#1aae39', bgColor: '#e6f7e6' }
}

const statusConfig: Record<ResearchProjectStatus, { color: string; bgColor: string }> = {
  '进行中': { color: '#1aae39', bgColor: '#e6f7e6' },
  '已暂停': { color: '#dd5b00', bgColor: '#fff7e6' },
  '已完成': { color: 'var(--text-secondary)', bgColor: '#f0eeec' },
  '已终止': { color: '#e03131', bgColor: '#fff1f0' }
}

const stageOptions = Object.keys(stageConfig).map((value) => ({
  label: value,
  value
}))

const statusOptions = Object.keys(statusConfig).map((value) => ({
  label: value,
  value
}))

interface ProjectTableProps {
  loading?: boolean
  onRefresh?: () => void
}

export function ProjectTable({ loading = false, onRefresh }: ProjectTableProps) {
  const { message, modal } = useAppError()

  const {
    projects,
    total,
    page,
    pageSize,
    stageFilter,
    statusFilter,
    keyword,
    setPage,
    setPageSize,
    setStageFilter,
    setStatusFilter,
    setKeyword,
    openDrawer
  } = useResearchStore()

  const handleDelete = useCallback((record: ResearchProject) => {
    // 第一次确认
    modal.confirm({
      title: '警告',
      content: `您即将删除项目 "${record.name}"，这是一个高危操作，删除后数据将无法恢复。是否继续？`,
      okText: '继续',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        // 第二次确认：需要输入项目名称
        modal.confirm({
          title: '最终确认',
          content: (
            <div>
              <p>请输入项目名称 <strong>&quot;{record.name}&quot;</strong> 以确认删除：</p>
              <input 
                id="delete-confirm-input" 
                type="text" 
                placeholder="请输入项目名称"
                style={{ 
                  width: '100%', 
                  padding: '8px', 
                  marginTop: '8px',
                  border: '1px solid #d9d9d9',
                  borderRadius: '4px'
                }}
              />
            </div>
          ),
          okText: '确认删除',
          cancelText: '取消',
          okButtonProps: { danger: true },
          onOk: async () => {
            const input = document.getElementById('delete-confirm-input') as HTMLInputElement
            if (input?.value !== record.name) {
              message.error('项目名称不匹配，删除已取消')
              return Promise.reject()
            }
            try {
              await deleteResearchProject(record.id)
              message.success('删除成功')
              onRefresh?.()
            } catch (error: unknown) {
              message.error(formatError(error, '删除失败'))
            }
          }
        })
      }
    })
  }, [message, modal, onRefresh])

  const columns = [
    {
      title: '项目编号',
      dataIndex: 'project_no',
      key: 'project_no',
      width: 130,
      fixed: 'left' as const
    },
    {
      title: '项目名称',
      dataIndex: 'name',
      key: 'name',
      width: 200,
      fixed: 'left' as const
    },
    {
      title: '项目类型',
      dataIndex: 'project_type',
      key: 'project_type',
      width: 120,
      render: (v: string | null) => v || '-'
    },
    {
      title: '项目阶段',
      dataIndex: 'stage',
      key: 'stage',
      width: 100,
      render: (stage: ResearchProjectStage) => {
        const config = stageConfig[stage] || { color: 'var(--text-secondary)', bgColor: '#f0eeec' }
        return (
          <Tag style={{ color: config.color, background: config.bgColor, border: 'none', borderRadius: 4, fontWeight: 500 }}>
            {stage}
          </Tag>
        )
      }
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (status: ResearchProjectStatus) => {
        const config = statusConfig[status] || { color: 'var(--text-secondary)', bgColor: '#f0eeec' }
        return (
          <Tag style={{ color: config.color, background: config.bgColor, border: 'none', borderRadius: 4, fontWeight: 500 }}>
            {status}
          </Tag>
        )
      }
    },
    {
      title: '负责人',
      dataIndex: 'leader',
      key: 'leader',
      width: 100,
      render: (v: string | null) => v || '-'
    },
    {
      title: '开始日期',
      dataIndex: 'start_date',
      key: 'start_date',
      width: 110,
      render: (v: string | null) => v || '-'
    },
    {
      title: '结束日期',
      dataIndex: 'end_date',
      key: 'end_date',
      width: 110,
      render: (v: string | null) => v || '-'
    },
    {
      title: '操作',
      key: 'action',
      width: 130,
      fixed: 'right' as const,
      render: (_: unknown, record: ResearchProject) => (
        <Space>
          <PermissionGate code={PERM.researchProjectUpdate}>
            <Button type="link" icon={<EditOutlined />} onClick={() => openDrawer(record)} style={{ padding: 0 }}>
              编辑
            </Button>
          </PermissionGate>
          <PermissionGate code={PERM.researchProjectDelete}>
            <Button type="link" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record)} style={{ padding: 0 }}>
              删除
            </Button>
          </PermissionGate>
        </Space>
      )
    },
  ]

  return (
    <div>
      <div style={{ marginBottom: 16, display: 'flex', gap: 12 }}>
        <Select
          placeholder="项目阶段"
          allowClear
          style={{ width: 120 }}
          value={stageFilter || undefined}
          onChange={(value) => setStageFilter(value || '')}
          options={stageOptions}
        />
        <Select
          placeholder="项目状态"
          allowClear
          style={{ width: 120 }}
          value={statusFilter || undefined}
          onChange={(value) => setStatusFilter(value || '')}
          options={statusOptions}
        />
        <Input
          placeholder="搜索编号或名称"
          prefix={<SearchOutlined style={{ color: '#a4a097' }} />}
          style={{ width: 240 }}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          allowClear
        />
      </div>
      <Table
        columns={columns}
        dataSource={projects}
        rowKey="id"
        size="small"
        loading={loading}
        scroll={{ x: 'max-content' }}
        pagination={{
          current: page,
          pageSize: pageSize,
          total: total,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total) => `共 ${total} 条`,
          onChange: (newPage, newPageSize) => {
            setPage(newPage)
            setPageSize(newPageSize)
          }
        }}
      />
    </div>
  )
}
