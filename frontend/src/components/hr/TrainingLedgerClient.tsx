'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Button,
  DatePicker,
  Input,
  Select,
  Space,
} from 'antd'
import {
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  PlusOutlined,
  PrinterOutlined,
  SaveOutlined,
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  exportTrainingLedger,
  fetchEmployeeByNumber,
  fetchEmployees,
  fetchTrainingLedgers,
} from '@/lib/api/client/hr'
import dayjs from 'dayjs'
import type { Employee, TrainingLedgerRecord } from '@/types/hr'
import { createTrainingLedger, updateTrainingLedger, deleteTrainingLedger } from '@/actions/hr'
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  type DataTableColumn,
} from '@/components/ui'

interface TrainingLedgerClientProps {
  employeeNumber: string
}

const METHOD_OPTIONS = ['面授', '函授', '远程教育', '自学', '其他']

export default function TrainingLedgerClient({
  employeeNumber,
}: TrainingLedgerClientProps) {
  const router = useRouter()
  const { message, modal } = useAppError()
  const queryClient = useQueryClient()
  const [dateFrom, setDateFrom] = useState<string | null>(null)
  const [dateTo, setDateTo] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<Partial<TrainingLedgerRecord>>({})
  const [saving, setSaving] = useState(false)
  const [searchEmpNo, setSearchEmpNo] = useState(employeeNumber || '')
  const [searching, setSearching] = useState(false)
  const [searchOptions, setSearchOptions] = useState<{ value: string; label: string }[]>([])

  const handleEmployeeSearch = async (keyword: string) => {
    if (!keyword || keyword.length < 1) {
      setSearchOptions([])
      return
    }
    setSearching(true)
    try {
      const res = await fetchEmployees({ keyword, page_size: 20 })
      const emps = res.data || []
      setSearchOptions(
        emps.map((e: Employee) => ({
          value: e.employee_number,
          label: `${e.employee_number} — ${e.name} (${e.department || ''})`,
        })),
      )
    } catch {
      setSearchOptions([])
    } finally {
      setSearching(false)
    }
  }

  const { data: employee } = useQuery<Employee | null>({
    queryKey: ['hr-employee-by-number', employeeNumber],
    queryFn: async () => {
      if (!employeeNumber) return null
      const empRes = await fetchEmployeeByNumber(employeeNumber)
      return empRes ?? null
    },
    enabled: !!employeeNumber,
  })

  const { data: records = [], isLoading: loading, refetch } = useQuery<TrainingLedgerRecord[]>({
    queryKey: ['hr-training-ledgers', { employeeNumber, dateFrom, dateTo }],
    queryFn: async () => {
      if (!employeeNumber) return []
      const ledgerRes = await fetchTrainingLedgers({
        employee_number: employeeNumber,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        page_size: 100,
      })
      return ledgerRes.data || []
    },
    enabled: !!employeeNumber,
  })

  const handlePrint = () => {
    window.print()
  }

  const handleExport = async () => {
    try {
      await exportTrainingLedger(employeeNumber)
      message.success('导出成功')
    } catch (err: unknown) {
      message.error(formatError(err, '导出失败'))
    }
  }

  const handleAdd = () => {
    const newRecord: TrainingLedgerRecord = {
      id: `new-${Date.now()}`,
      employee_number: employeeNumber,
      training_date: dayjs().format('YYYY-MM-DD'),
      training_subject: '',
      training_method: '',
      duration_hours: undefined,
      location: '',
      trainer: '',
      assessment_result: '',
      source_type: 'manual',
      remarks: '',
    }
    queryClient.setQueryData<TrainingLedgerRecord[]>(
      ['hr-training-ledgers', { employeeNumber, dateFrom, dateTo }],
      (old) => [newRecord, ...(old || [])],
    )
    setEditingId(newRecord.id)
    setEditForm(newRecord)
  }

  const handleEdit = (record: TrainingLedgerRecord) => {
    setEditingId(record.id)
    setEditForm({ ...record })
  }

  const handleCancel = () => {
    setEditingId(null)
    setEditForm({})
    queryClient.setQueryData<TrainingLedgerRecord[]>(
      ['hr-training-ledgers', { employeeNumber, dateFrom, dateTo }],
      (old) => (old || []).filter((r) => !r.id.startsWith('new-')),
    )
  }

  const handleSave = async (record: TrainingLedgerRecord) => {
    if (!editForm.training_date || !editForm.training_subject) {
      message.warning('培训日期和培训课程不能为空')
      return
    }
    setSaving(true)
    try {
      const payload = {
        employee_number: employeeNumber,
        training_date: editForm.training_date!,
        training_subject: editForm.training_subject!,
        training_method: editForm.training_method || undefined,
        duration_hours: editForm.duration_hours || undefined,
        location: editForm.location || undefined,
        trainer: editForm.trainer || undefined,
        assessment_result: editForm.assessment_result || undefined,
        source_type: 'manual',
        ledger_type: 'event',
        remarks: editForm.remarks || undefined,
      }

      if (record.id.startsWith('new-')) {
        await createTrainingLedger(payload)
      } else {
        await updateTrainingLedger(record.id, payload)
      }
      message.success('保存成功')
      setEditingId(null)
      setEditForm({})
      void queryClient.invalidateQueries({ queryKey: ['hr-training-ledgers'] })
    } catch (err: unknown) {
      message.error(formatError(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteRecords = (items: TrainingLedgerRecord[], clearSelection: () => void) => {
    if (items.length === 0) return
    modal.confirm({
      title: items.length === 1 ? '确认删除该培训记录？' : `确认批量删除 ${items.length} 条培训记录？`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        let succeeded = 0
        let failed = 0
        for (const item of items) {
          if (item.id.startsWith('new-')) {
            queryClient.setQueryData<TrainingLedgerRecord[]>(
              ['hr-training-ledgers', { employeeNumber, dateFrom, dateTo }],
              (old) => (old || []).filter((r) => r.id !== item.id),
            )
            succeeded++
            continue
          }
          try {
            await deleteTrainingLedger(item.id)
            succeeded++
          } catch {
            failed++
          }
        }
        if (failed === 0) {
          message.success(`成功删除 ${succeeded} 条记录`)
        } else {
          message.warning(`删除完成：${succeeded} 条成功，${failed} 条失败`)
        }
        if (editingId && items.some((i) => i.id === editingId)) {
          setEditingId(null)
          setEditForm({})
        }
        clearSelection()
        void queryClient.invalidateQueries({ queryKey: ['hr-training-ledgers'] })
      },
    })
  }

  const editingRecord = editingId ? records.find((r) => r.id === editingId) ?? null : null

  const columns: DataTableColumn<TrainingLedgerRecord>[] = [
    {
      title: '培训日期',
      dataIndex: 'training_date',
      key: 'training_date',
      width: 132,
      mono: true,
      render: (val: string, record) =>
        editingId === record.id ? (
          <DatePicker
            size="small"
            value={editForm.training_date ? dayjs(editForm.training_date) : null}
            onChange={(d) =>
              setEditForm((prev) => ({ ...prev, training_date: d ? d.format('YYYY-MM-DD') : '' }))
            }
            className="w-full"
          />
        ) : (
          val || '—'
        ),
    },
    {
      title: '培训课程',
      dataIndex: 'training_subject',
      key: 'training_subject',
      width: 240,
      ellipsis: true,
      render: (val: string, record) =>
        editingId === record.id ? (
          <Input
            size="small"
            value={editForm.training_subject || ''}
            onChange={(e) => setEditForm((prev) => ({ ...prev, training_subject: e.target.value }))}
          />
        ) : (
          val || '—'
        ),
    },
    {
      title: '培训方式',
      dataIndex: 'training_method',
      key: 'training_method',
      width: 112,
      render: (val: string, record) =>
        editingId === record.id ? (
          <Select
            size="small"
            value={editForm.training_method || undefined}
            onChange={(v) => setEditForm((prev) => ({ ...prev, training_method: v }))}
            options={METHOD_OPTIONS.map((m) => ({ label: m, value: m }))}
            placeholder="选方式"
            className="w-full"
          />
        ) : (
          val || '—'
        ),
    },
    {
      title: '培训地点',
      dataIndex: 'location',
      key: 'location',
      width: 130,
      ellipsis: true,
      render: (val: string, record) =>
        editingId === record.id ? (
          <Input
            size="small"
            value={editForm.location || ''}
            onChange={(e) => setEditForm((prev) => ({ ...prev, location: e.target.value }))}
          />
        ) : (
          val || '—'
        ),
    },
    {
      title: '培训师',
      dataIndex: 'trainer',
      key: 'trainer',
      width: 112,
      render: (val: string, record) =>
        editingId === record.id ? (
          <Input
            size="small"
            value={editForm.trainer || ''}
            onChange={(e) => setEditForm((prev) => ({ ...prev, trainer: e.target.value }))}
          />
        ) : (
          val || '—'
        ),
    },
    {
      title: '考核结果',
      dataIndex: 'assessment_result',
      key: 'assessment_result',
      width: 108,
      render: (val: string, record) =>
        editingId === record.id ? (
          <Input
            size="small"
            value={editForm.assessment_result || ''}
            onChange={(e) =>
              setEditForm((prev) => ({ ...prev, assessment_result: e.target.value }))
            }
          />
        ) : (
          val || '—'
        ),
    },
    {
      title: '时长(h)',
      dataIndex: 'duration_hours',
      key: 'duration_hours',
      width: 96,
      mono: true,
      render: (val: number | undefined, record) =>
        editingId === record.id ? (
          <Input
            size="small"
            type="number"
            step={0.5}
            value={editForm.duration_hours ?? ''}
            onChange={(e) =>
              setEditForm((prev) => ({
                ...prev,
                duration_hours: e.target.value ? parseFloat(e.target.value) : undefined,
              }))
            }
          />
        ) : (
          val ?? '—'
        ),
    },
  ]

  return (
    <PageContainer variant="list" id="print-area">
      <PageHeader
        title="员工培训台账"
        actions={
          <Space wrap className="no-print">
            <Button icon={<PrinterOutlined />} onClick={handlePrint}>
              打印
            </Button>
            <Button icon={<ExportOutlined />} onClick={handleExport}>
              导出 Excel
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
              添加记录
            </Button>
          </Space>
        }
      />

      {employee && (
        <SectionCard className="no-print">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-[13px] text-[var(--text-secondary)]">
            <span>
              <strong className="text-[var(--text-primary)]">姓名：</strong>
              {employee.name}
            </span>
            <span>
              <strong className="text-[var(--text-primary)]">工号：</strong>
              <span className="mono-code">{employee.employee_number}</span>
            </span>
            <span>
              <strong className="text-[var(--text-primary)]">部门：</strong>
              {employee.department || '—'}
            </span>
            <span>
              <strong className="text-[var(--text-primary)]">职位：</strong>
              {employee.position || '—'}
            </span>
          </div>
        </SectionCard>
      )}

      {editingRecord && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--brand-border)] bg-[var(--brand-tint)] px-4 py-2.5">
          <span className="text-[13px] font-medium text-[var(--brand-primary)]">
            正在编辑行内记录（完成后请点击保存）
          </span>
          <Space size="small">
            <Button
              size="small"
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              onClick={() => void handleSave(editingRecord)}
            >
              保存
            </Button>
            <Button size="small" icon={<CloseOutlined />} onClick={handleCancel}>
              取消
            </Button>
          </Space>
        </div>
      )}

      <DataTable<TrainingLedgerRecord>
        tableId="hr-training-ledger"
        rowKey="id"
        columns={columns}
        dataSource={records}
        loading={loading}
        defaultDensity="small"
        localSearchPlaceholder="搜索培训课程、培训师、地点…"
        extraFilters={
          <Space size="small" wrap className="no-print">
            <Select
              showSearch
              placeholder="切换员工"
              value={searchEmpNo || undefined}
              onChange={(v) => {
                setSearchEmpNo(v)
                router.push(`/hr/training/ledger?employee_number=${v}`)
              }}
              onSearch={handleEmployeeSearch}
              options={searchOptions}
              filterOption={false}
              loading={searching}
              className="w-[240px]"
            />
            <DatePicker
              placeholder="开始日期"
              value={dateFrom ? dayjs(dateFrom) : null}
              onChange={(d) => setDateFrom(d ? d.format('YYYY-MM-DD') : null)}
            />
            <DatePicker
              placeholder="结束日期"
              value={dateTo ? dayjs(dateTo) : null}
              onChange={(d) => setDateTo(d ? d.format('YYYY-MM-DD') : null)}
            />
          </Space>
        }
        onRefresh={() => void refetch()}
        selectable
        renderSingleActions={(record, { clearSelection }) =>
          editingId === record.id ? (
            <>
              <Button
                size="small"
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                onClick={() => void handleSave(record)}
              >
                保存
              </Button>
              <Button size="small" icon={<CloseOutlined />} onClick={handleCancel}>
                取消
              </Button>
            </>
          ) : (
            <>
              <Button
                size="small"
                type="primary"
                icon={<EditOutlined />}
                onClick={() => handleEdit(record)}
              >
                编辑
              </Button>
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={() => handleDeleteRecords([record], clearSelection)}
              >
                删除
              </Button>
            </>
          )
        }
        renderBatchActions={(items, { clearSelection }) => (
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDeleteRecords(items, clearSelection)}
          >
            批量删除 ({items.length})
          </Button>
        )}
        pagination={{ pageSize: 20 }}
      />

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #print-area,
          #print-area * {
            visibility: visible;
          }
          #print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>
    </PageContainer>
  )
}
