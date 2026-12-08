'use client'

import { useRouter } from 'next/navigation'
import { Button } from 'antd'
import { DeleteOutlined, EyeOutlined } from '@ant-design/icons'
import { useAppError } from '@/components/common/AppErrorProvider'
import { Candidate } from '@/types/hr'
import {
  DataTable,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'

interface CandidateListViewProps {
  candidates: Candidate[]
  total: number
  page: number
  pageSize: number
  loading: boolean
  onPageChange: (page: number, pageSize: number) => void
  onDelete: (id: string) => Promise<void> | void
  onBatchDelete?: (ids: string[]) => Promise<void> | void
}

const RECOMMENDATION_TONE: Record<string, StatusTone> = {
  强烈推荐: 'success',
  推荐: 'brand',
  待定: 'warning',
  不推荐: 'error',
}

export default function CandidateListView({
  candidates,
  total,
  page,
  pageSize,
  loading,
  onPageChange,
  onDelete,
  onBatchDelete,
}: CandidateListViewProps) {
  const router = useRouter()
  const { modal } = useAppError()

  const handleRowClick = (record: Candidate) => {
    const ids = candidates.map((c) => c.id)
    const currentIndex = ids.indexOf(record.id)
    sessionStorage.setItem('candidate_list_context', JSON.stringify({ ids, currentIndex }))
    router.push(`/hr/recruitment/${record.id}`)
  }

  const confirmDelete = (records: Candidate[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: records.length === 1 ? '确认删除' : `确认批量删除 ${records.length} 位候选人？`,
      content:
        records.length === 1
          ? `确定要删除候选人「${records[0].name}」的简历吗？`
          : `确定要删除选中的 ${records.length} 位候选人简历吗？`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        if (records.length === 1) {
          await onDelete(records[0].id)
        } else if (onBatchDelete) {
          await onBatchDelete(records.map((r) => r.id))
        } else {
          for (const item of records) {
            await onDelete(item.id)
          }
        }
        clearSelection()
      },
    })
  }

  const columns: DataTableColumn<Candidate>[] = [
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      width: 112,
      render: (name: string, record: Candidate) => (
        <button
          type="button"
          onClick={() => handleRowClick(record)}
          className="cursor-pointer font-medium text-[var(--brand-primary)] hover:underline"
        >
          {name}
        </button>
      ),
    },
    {
      title: '应聘职位',
      dataIndex: 'position',
      key: 'position',
      width: 150,
    },
    {
      title: '性别',
      dataIndex: 'gender',
      key: 'gender',
      width: 80,
    },
    {
      title: '学校',
      dataIndex: 'school',
      key: 'school',
      width: 170,
      ellipsis: true,
    },
    {
      title: '学历',
      dataIndex: 'education',
      key: 'education',
      width: 90,
    },
    {
      title: '专业',
      dataIndex: 'major',
      key: 'major',
      width: 140,
      ellipsis: true,
    },
    {
      title: '推荐等级',
      dataIndex: 'recommendation_level',
      key: 'recommendation_level',
      width: 112,
      render: (val: string) =>
        val ? (
          <StatusBadge tone={RECOMMENDATION_TONE[val] ?? 'neutral'}>{val}</StatusBadge>
        ) : (
          <span className="text-[var(--text-tertiary)]">—</span>
        ),
    },
  ]

  return (
    <DataTable<Candidate>
      tableId="hr-recruitment-candidates"
      columns={columns}
      dataSource={candidates}
      rowKey="id"
      loading={loading}
      defaultDensity="small"
      columnFilterMode="manual"
      selectable
      renderSingleActions={(record, { clearSelection }) => (
        <>
          <Button
            size="small"
            type="primary"
            icon={<EyeOutlined />}
            onClick={() => handleRowClick(record)}
          >
            查看简历
          </Button>
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => confirmDelete([record], clearSelection)}
          >
            删除
          </Button>
        </>
      )}
      renderBatchActions={(records, { clearSelection }) => (
        <Button
          size="small"
          danger
          icon={<DeleteOutlined />}
          onClick={() => confirmDelete(records, clearSelection)}
        >
          批量删除 ({records.length})
        </Button>
      )}
      pagination={{
        current: page,
        pageSize,
        total,
        showQuickJumper: true,
        onChange: onPageChange,
      }}
      scroll={{ x: 860 }}
    />
  )
}
