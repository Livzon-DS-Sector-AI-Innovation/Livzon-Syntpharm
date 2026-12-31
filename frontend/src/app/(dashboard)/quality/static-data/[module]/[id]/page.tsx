'use client'

import { useState, useRef, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams, useRouter } from 'next/navigation'
import {
  Card,
  Form,
  Input,
  Select,
  InputNumber,
  DatePicker,
  Button,
  Space,
  Switch,
  Row,
  Col,
  Divider,
  Spin,
} from 'antd'
import { ArrowLeftOutlined, SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useAppError } from '@/components/common/AppErrorProvider'
import { PageHeader } from '@/components/ui'
import { apiGet } from '@/lib/api/client'
import { unwrapResponse } from '@/lib/api/envelope'
import { formatError } from '@/lib/errors'
import { queryKeys } from '@/lib/query/keys'
import type { components } from '@/types/generated/schema'
import {
  getStorageCondition,
  getChromColumn,
  getMedium,
  getHplcReference,
  createStorageCondition,
  createChromColumn,
  createMedium,
  createHplcReference,
  updateStorageCondition,
  updateChromColumn,
  updateMedium,
  updateHplcReference,
} from '@/actions/static-data'

const { TextArea } = Input
const API = '/api/v1/quality/static-data'

type S = components['schemas']
type StaticDataOption = S['StaticDataOptionItem']

const MODULE_LABELS: Record<string, string> = {
  'storage-condition': '贮存条件',
  'chrom-column': '色谱柱',
  medium: '培养基',
  'hplc-reference': '液相色谱对照品',
}

interface DetailPageProps {
  moduleType: string
  id: string | null
}

async function fetchOptionList(url: string): Promise<StaticDataOption[]> {
  try {
    const data = await apiGet<StaticDataOption[]>(url)
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

async function fetchDictData() {
  const [sc, vs, mt, ccs, uo] = await Promise.all([
    fetchOptionList(`${API}/storage-condition/options`),
    fetchOptionList(`${API}/dict/verify-status`),
    fetchOptionList(`${API}/dict/medium-type`),
    fetchOptionList(`${API}/dict/chrom-column-status`),
    fetchOptionList(`${API}/unit/options`),
  ])

  const toOptions = (list: StaticDataOption[]) =>
    list.map((item) => ({ label: item.label, value: String(item.value) }))

  return {
    storageCondOptions: toOptions(sc),
    verifyStatusOptions: toOptions(vs),
    mediumTypeOptions: toOptions(mt),
    chromColumnStatusOptions: toOptions(ccs),
    unitOptions: toOptions(uo),
  }
}

const DATE_FIELDS = [
  'purchase_date',
  'use_start_date',
  'expire_date',
  'arrival_date',
  'produce_date',
  'open_date',
] as const

function StaticDataDetailPage({ moduleType, id }: DetailPageProps) {
  const { message } = useAppError()
  const [form] = Form.useForm()
  const formInitializedRef = useRef(false)
  const [saving, setSaving] = useState(false)
  const router = useRouter()
  const isNew = !id || id === 'new'

  const { data: dictData } = useQuery({
    queryKey: queryKeys.staticDataDict(moduleType),
    queryFn: fetchDictData,
    staleTime: 5 * 60 * 1000,
  })

  const storageCondOptions = dictData?.storageCondOptions ?? []
  const verifyStatusOptions = dictData?.verifyStatusOptions ?? []
  const mediumTypeOptions = dictData?.mediumTypeOptions ?? []
  const chromColumnStatusOptions = dictData?.chromColumnStatusOptions ?? []
  const unitOptions = dictData?.unitOptions ?? []

  const { data: recordData, isLoading: loading } = useQuery({
    queryKey: queryKeys.staticDataRecord(moduleType, id),
    queryFn: async (): Promise<Record<string, unknown> | null> => {
      if (!id) return null
      const numericId = Number(id)
      switch (moduleType) {
        case 'storage-condition':
          return (unwrapResponse(await getStorageCondition(numericId)) as Record<string, unknown> | null) ?? {}
        case 'chrom-column':
          return (unwrapResponse(await getChromColumn(numericId)) as Record<string, unknown> | null) ?? {}
        case 'medium':
          return (unwrapResponse(await getMedium(numericId)) as Record<string, unknown> | null) ?? {}
        case 'hplc-reference':
          return (unwrapResponse(await getHplcReference(numericId)) as Record<string, unknown> | null) ?? {}
        default:
          return null
      }
    },
    enabled: !!id && !isNew,
  })

  useEffect(() => {
    if (recordData && !isNew && !formInitializedRef.current) {
      formInitializedRef.current = true
      const fmt: Record<string, unknown> = {}
      DATE_FIELDS.forEach((field) => {
        const value = recordData[field]
        if (typeof value === 'string' && value) {
          fmt[field] = dayjs(value)
        }
      })
      form.setFieldsValue({ ...recordData, ...fmt })
    }
  }, [recordData, isNew, form])

  async function handleSave(values: Record<string, unknown>) {
    setSaving(true)
    try {
      const processed: Record<string, unknown> = { ...values }
      DATE_FIELDS.forEach((field) => {
        const val = processed[field] as { format?: (pattern: string) => string } | undefined
        if (val && typeof val === 'object' && typeof val.format === 'function') {
          processed[field] = val.format('YYYY-MM-DD')
        }
      })

      const numericId = Number(id)
      switch (moduleType) {
        case 'storage-condition':
          if (isNew) await createStorageCondition(processed as unknown as S['StorageConditionCreate'])
          else await updateStorageCondition(numericId, processed as unknown as S['StorageConditionUpdate'])
          break
        case 'chrom-column':
          if (isNew) await createChromColumn(processed as unknown as S['ChromColumnCreate'])
          else await updateChromColumn(numericId, processed as unknown as S['ChromColumnUpdate'])
          break
        case 'medium':
          if (isNew) await createMedium(processed as unknown as S['MediumCreate'])
          else await updateMedium(numericId, processed as unknown as S['MediumUpdate'])
          break
        case 'hplc-reference':
          if (isNew) await createHplcReference(processed as unknown as S['HplcReferenceCreate'])
          else await updateHplcReference(numericId, processed as unknown as S['HplcReferenceUpdate'])
          break
        default:
          throw new Error('未知模块')
      }

      message.success(isNew ? '创建成功' : '保存成功')
      router.push('/quality/static-data')
    } catch (e: unknown) {
      message.error(formatError(e, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const renderFormFields = () => {
    switch (moduleType) {
      case 'storage-condition':
        return (
          <Row gutter={16}>
            <Col span={8}><Form.Item name="cond_code" label="贮存条件编码" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="cond_name" label="贮存条件名称" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="status" label="状态" initialValue={0}><Select options={[{ label: '启用', value: 0 }, { label: '停用', value: 1 }]} /></Form.Item></Col>
            <Col span={8}><Form.Item name="temp_min" label="温度下限(℃)"><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="temp_max" label="温度上限(℃)"><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="humidity" label="湿度要求"><Input /></Form.Item></Col>
            <Col span={24}><Form.Item name="remark" label="备注"><TextArea rows={2} /></Form.Item></Col>
          </Row>
        )

      case 'chrom-column':
        return (
          <Row gutter={16}>
            <Col span={8}><Form.Item name="col_code" label="色谱柱内部编号" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="col_type" label="固定相类型" rules={[{ required: true }]}><Select options={[
              { label: 'C18', value: 'C18' },
              { label: 'C8', value: 'C8' },
              { label: 'NH2', value: 'NH2' },
              { label: 'Silica', value: 'Silica' },
              { label: '其他', value: '其他' },
            ]} placeholder="请选择" /></Form.Item></Col>
            <Col span={8}><Form.Item name="spec" label="规格参数" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="manufacturer" label="厂家" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="serial_no" label="原厂序列号" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="purchase_date" label="采购日期" rules={[{ required: true }]}><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="use_start_date" label="启用日期"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="max_use_times" label="最大允许使用次数" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="used_times" label="已使用次数" initialValue={0}><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="storage_cond_code" label="贮存条件" rules={[{ required: true }]}><Select options={storageCondOptions} placeholder="请选择" /></Form.Item></Col>
            <Col span={8}><Form.Item name="location" label="存放位置" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="col_status" label="状态" initialValue={0}><Select options={chromColumnStatusOptions} /></Form.Item></Col>
            <Col span={24}><Form.Item name="apply_method" label="适用检测方法"><TextArea rows={2} /></Form.Item></Col>
            <Col span={24}><Form.Item name="remark" label="备注"><TextArea rows={2} /></Form.Item></Col>
          </Row>
        )

      case 'medium':
        return (
          <Row gutter={16}>
            <Col span={8}><Form.Item name="medium_code" label="培养基编码" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="medium_name" label="培养基名称" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="medium_type" label="培养基类型" rules={[{ required: true }]}><Select options={mediumTypeOptions} placeholder="请选择" /></Form.Item></Col>
            <Col span={8}><Form.Item name="manufacturer" label="生产厂家" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="batch_no" label="厂家批号" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="spec" label="包装规格" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="storage_cond_code" label="贮存条件" rules={[{ required: true }]}><Select options={storageCondOptions} placeholder="请选择" /></Form.Item></Col>
            <Col span={8}><Form.Item name="expire_date" label="有效期至" rules={[{ required: true }]}><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="verify_status" label="适用性验证状态" rules={[{ required: true }]}><Select options={verifyStatusOptions} placeholder="请选择" /></Form.Item></Col>
            <Col span={8}><Form.Item name="stock_num" label="当前库存数量" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="unit_code" label="库存单位" rules={[{ required: true }]}><Select options={unitOptions} placeholder="请选择" /></Form.Item></Col>
            <Col span={8}><Form.Item name="min_stock" label="最低安全库存" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="status" label="状态" initialValue={0}><Select options={[{ label: '在用', value: 0 }, { label: '停用', value: 1 }]} /></Form.Item></Col>
            <Col span={24}><Form.Item name="config_method" label="配制方法/灭菌参数" help="详细填写培养基配制方法、灭菌温度、时间等参数">
              <TextArea rows={4} placeholder="如：称取培养基干粉 23.5g，加入纯化水 1000mL，加热溶解，121℃高压灭菌 15min" />
            </Form.Item></Col>
            <Col span={24}><Form.Item name="remark" label="备注"><TextArea rows={2} /></Form.Item></Col>
          </Row>
        )

      case 'hplc-reference':
        return (
          <Row gutter={16}>
            <Col span={8}><Form.Item name="ref_code" label="对照品编号" rules={[{ required: true }]}><Input placeholder="如：REF0001" /></Form.Item></Col>
            <Col span={8}><Form.Item name="ref_name" label="对照品名称" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="project_name" label="检测项目"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="internal_batch" label="厂内批号"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="cas_no" label="CAS号"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="cat_no" label="供应商货号"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="manufacturer_batch" label="厂家批号"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="manufacturer" label="供应商/来源"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="spec" label="规格/瓶"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="purity" label="纯度(%)"><InputNumber style={{ width: '100%' }} precision={4} /></Form.Item></Col>
            <Col span={8}><Form.Item name="content" label="含量(%)"><InputNumber style={{ width: '100%' }} precision={4} /></Form.Item></Col>
            <Col span={8}><Form.Item name="quantity" label="数量"><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="stock_status" label="库存状态"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="arrival_date" label="到货日期"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="produce_date" label="生产/标定日期"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="expire_date" label="有效期至"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="recal_cycle_days" label="复标周期(天)"><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="open_date" label="开瓶日期"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="open_expire_days" label="开瓶有效期(天)"><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="storage_cond_code" label="贮存条件"><Select options={storageCondOptions} placeholder="请选择" allowClear /></Form.Item></Col>
            <Col span={8}><Form.Item name="location" label="存放位置"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="has_coa" label="是否有COA" valuePropName="checked" initialValue={false}><Switch /></Form.Item></Col>
            <Col span={8}><Form.Item name="handover_no" label="交接单号"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="ref_status" label="状态" initialValue={0}>
              <Select options={[{ label: '在用', value: 0 }, { label: '用完', value: 1 }, { label: '过期', value: 2 }, { label: '报废', value: 3 }]} />
            </Form.Item></Col>
            <Col span={24}><Form.Item name="remark" label="备注"><TextArea rows={2} /></Form.Item></Col>
          </Row>
        )

      default:
        return <div className="py-10 text-center text-[var(--text-secondary)]">未知模块类型</div>
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-center">
        <Spin size="large" />
      </div>
    )
  }

  return (
    <div className="px-6">
      <PageHeader
        title={`${isNew ? '新建' : '编辑'} - ${MODULE_LABELS[moduleType] || moduleType}`}
        className="mb-4"
        actions={
          <Button icon={<ArrowLeftOutlined />} onClick={() => router.push('/quality/static-data')}>
            返回
          </Button>
        }
      />
      <Card>
        <Form form={form} layout="vertical" onFinish={handleSave}>
          {renderFormFields()}
          <Divider />
          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving}>
                {isNew ? '创建' : '保存'}
              </Button>
              <Button onClick={() => router.push('/quality/static-data')}>取消</Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>
    </div>
  )
}

export default function DetailPage() {
  const params = useParams()
  const moduleType = (params.module || '') as string
  const id = (params.id || '') as string

  if (!params.module || !params.id) {
    return <div className="py-12 text-center">Loading...</div>
  }

  return <StaticDataDetailPage moduleType={moduleType} id={id} />
}
