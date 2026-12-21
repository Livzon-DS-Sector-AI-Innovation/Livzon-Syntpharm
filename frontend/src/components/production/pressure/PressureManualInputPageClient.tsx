'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Button,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Spin,
} from 'antd'
import { PlusOutlined, ReloadOutlined, SendOutlined } from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  type DataTableColumn,
} from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import {
  getPointMappings,
  createPointMapping,
  checkPointIdUnique,
  createBatchManualRecord,
} from '@/actions/pressure'
import { AREA_OPTIONS } from '@/types/pressure'
import type { PointMapping } from '@/types/pressure'
import dayjs from 'dayjs'
import { unwrapResponse } from '@/lib/api/envelope'
import { queryKeys } from '@/lib/query/keys'
import { useListRefresh } from '@/hooks/useListRefresh'

export function PressureManualInputPageClient() {
  const { message } = useAppError()
  const [submitting, setSubmitting] = useState(false)
  const [area, setArea] = useState<string>('无菌区')
  const [selectedDate, setSelectedDate] = useState<dayjs.Dayjs>(dayjs())
  const [timeSlots, setTimeSlots] = useState<string[]>(['00:00', '04:00', '08:00', '12:00', '16:00', '20:00'])
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [addForm] = Form.useForm()
  const invalidateKeys = useListRefresh()

  const { data: points = [], isLoading: loading } = useQuery({
    queryKey: queryKeys.pressureManualPointMappings(area),
    queryFn: async () => unwrapResponse<PointMapping[]>(await getPointMappings({ area, page_size: 200 })) ?? [],
  })

  // 录入值只保存用户真正填过的单元格（稀疏）：未填即为空，不需要预铺矩阵
  const [values, setValues] = useState<Record<string, number | null>>({})

  const handleAddPoint = async () => {
    try {
      const values = await addForm.validateFields()
      const check = await checkPointIdUnique(values.point_id)
      if (check.data?.exists) {
        message.error(`位点编号 ${values.point_id} 已存在`)
        return
      }
      const res = await createPointMapping({
        ...values,
        area,
      })
      if (res.code === 200) {
        message.success('位点添加成功')
        setAddModalOpen(false)
        addForm.resetFields()
        invalidateKeys([queryKeys.pressureManualPointMappings(area)])
      } else {
        message.error(formatError({ message: res.message }, '添加失败'))
      }
    } catch {
      // validation error
    }
  }

  const handleSubmit = async () => {
    const filledValues: Record<string, number | null> = {}
    let hasValue = false
    for (const [key, val] of Object.entries(values)) {
      if (val !== null && val !== undefined) {
        filledValues[key] = val
        hasValue = true
      }
    }
    if (!hasValue) {
      message.warning('请至少填写一个压差值')
      return
    }

    setSubmitting(true)
    try {
      const res = await createBatchManualRecord({
        area,
        rows: [{ date: selectedDate.format('YYYY-MM-DD'), values: filledValues }],
        time_slots: timeSlots,
      })
      if (res.code === 200) {
        message.success(`成功提交 ${res.data?.success_count || 0} 条记录`)
        setValues({})
      } else {
        message.error(formatError({ message: res.message }, '提交失败'))
      }
    } catch {
      message.error('提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  const columns: DataTableColumn<PointMapping>[] = [
    {
      title: '位点编号',
      dataIndex: 'point_id',
      key: 'point_id',
      width: 150,
      mono: true,
    },
    {
      title: '标准压差 (Pa)',
      dataIndex: 'standard_pressure',
      key: 'standard_pressure',
      width: 120,
      align: 'center',
    },
    ...timeSlots.map((slot: string) => ({
      title: slot,
      key: slot,
      width: 120,
      align: 'center' as const,
      render: (_: unknown, record: PointMapping) => {
        const key = `${record.point_id}::${slot}`
        return (
          <InputNumber
            size="small"
            value={values[key] ?? undefined}
            onChange={(v) => setValues({ ...values, [key]: v })}
            placeholder="-"
            style={{ width: 80 }}
          />
        )
      },
    })),
  ]

  return (
    <PageContainer variant="form">
      <PageHeader
        title="手动录入"
        actions={
          <Button type="primary" icon={<SendOutlined />} loading={submitting} onClick={handleSubmit}>
            提交
          </Button>
        }
      />

      <SectionCard title="录入矩阵">
        <Space wrap className="mb-4">
          <Select
            value={area}
            style={{ width: 140 }}
            options={AREA_OPTIONS.map((a) => ({ value: a, label: a }))}
            onChange={(v) => setArea(v)}
          />
          <DatePicker
            value={selectedDate}
            onChange={(d) => d && setSelectedDate(d)}
          />
          <Button
            icon={<ReloadOutlined />}
            onClick={() => invalidateKeys([queryKeys.pressureManualPointMappings(area)])}
          >
            刷新位点
          </Button>
          <Button icon={<PlusOutlined />} onClick={() => setAddModalOpen(true)}>
            新增位点
          </Button>
        </Space>

        <div className="mb-2">
          <span className="text-[var(--text-secondary)]">时段列：</span>
          <Space>
            {timeSlots.map((slot: string, idx: number) => (
              <Input
                key={idx}
                size="small"
                value={slot}
                onChange={(e) => {
                  const newSlots = [...timeSlots]
                  newSlots[idx] = e.target.value
                  setTimeSlots(newSlots)
                }}
                style={{ width: 80 }}
              />
            ))}
          </Space>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <Spin size="large" />
          </div>
        ) : points.length === 0 ? (
          <Empty
            description="该区域暂无位点，请先添加位点"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <DataTable<PointMapping>
            tableId="production-pressure-manual-input"
            columns={columns}
            dataSource={points}
            rowKey="id"
            pagination={false}
            showTools={false}
            sortMode="server"
            columnFilterMode="manual"
            scroll={{ y: 500 }}
          />
        )}
      </SectionCard>

      <Modal
        title="新增位点"
        open={addModalOpen}
        onOk={handleAddPoint}
        onCancel={() => {
          setAddModalOpen(false)
          addForm.resetFields()
        }}
      >
        <Form form={addForm} layout="vertical">
          <Form.Item
            name="point_id"
            label="位点编号"
            rules={[{ required: true, message: '请输入位点编号' }]}
          >
            <Input placeholder="如 PD-0101" />
          </Form.Item>
          <Form.Item
            name="standard_pressure"
            label="标准压差 (Pa)"
            rules={[{ required: true, message: '请输入标准压差' }]}
          >
            <InputNumber style={{ width: '100%' }} placeholder="如 15" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}