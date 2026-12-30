'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAppError } from '@/components/common/AppErrorProvider'
import {
  Alert,
  Button,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd'
import { useRouter } from 'next/navigation'
import type { ColumnsType } from 'antd/es/table'
import { DeleteOutlined, DownloadOutlined, EditOutlined, ExperimentOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'

import {
  applyQuantitiesAction,
  createMaterialAction,
  deleteMaterialAction,
  lookupCasAction,
  previewQuantitiesAction,
  updateMaterialAction,
  uploadSaFileAction,
} from '@/actions/research/safety-assessment'
import {
  fetchMaterialDuplicates,
  fetchReactionSnapshot,
  fetchSaBackgroundJob,
} from '@/lib/api/client/research/safety-assessment'
import { usePollingJob } from '@/hooks/usePollingJob'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
import {
  SA_MATERIAL_ROLE_LABELS,
  SA_MATERIAL_ROLE_OPTIONS,
  type SaMaterialInput,
  type SaDuplicateGroup,
  type SaMaterialRead,
  type SaQuantityProposal,
  type SaMaterialRole,
  type SaSdsFile,
} from '@/types/research/safety-assessment'

interface MaterialsPanelProps {
  reactionId: string
  materials: SaMaterialRead[]
  /** 该反应已有的 SDS 文件（按 CAS 匹配后用于「查看 SDS」） */
  sdsFiles?: SaSdsFile[]
  /** 反应方程式文本，用于判断物料是否参与主反应 */
  equationText?: string | null
  canCreate: boolean
  canUpdate: boolean
  canDelete: boolean
}

type DuplicateMember = NonNullable<SaDuplicateGroup['members']>[number]

interface MaterialFormValues {
  role: SaMaterialRole
  name: string
  cas_number?: string
  molecular_formula?: string
  molecular_weight?: number | null
  equivalents?: number | null
  mass?: number | null
  is_limiting: boolean
  notes?: string
}

function toInput(values: MaterialFormValues): SaMaterialInput {
  return {
    role: values.role,
    name: values.name.trim(),
    cas_number: values.cas_number?.trim() || null,
    molecular_formula: values.molecular_formula?.trim() || null,
    molecular_weight: values.molecular_weight ?? null,
    equivalents: values.equivalents ?? null,
    mass: values.mass ?? null,
    is_limiting: values.is_limiting,
    notes: values.notes?.trim() || null,
  }
}

/** 温度类原文：纯数字补「°C」；SDS 原文（如「64.7 °C at 760 mmHg」「无数据资料」）原样保留 */
function temperatureText(value: string | null | undefined): string | null {
  const text = (value ?? '').trim()
  if (!text) return null
  return /^-?\d+(\.\d+)?$/.test(text) ? `${text} °C` : text
}

/** 浓度类原文：纯数字补「%」；「无数据资料」这类文字保留，避免拼出「无数据资料%」 */
function percentText(value: string | null | undefined): string | null {
  const text = (value ?? '').trim()
  if (!text) return null
  return /^-?\d+(\.\d+)?$/.test(text) ? `${text}%` : text
}

/**
 * 物料清单（对应原系统 `ReactionMaterials.vue`）。
 *
 * 闪点 / 沸点 / 爆炸极限读自该 CAS 已解析完成的 SDS（首屏随页面一起取回，
 * 不在表格里逐行发请求）；没有 SDS 或还没解析完时，列里写明原因而不是留空。
 */
export function MaterialsPanel({
  reactionId,
  materials,
  canCreate,
  canUpdate,
  canDelete,
  sdsFiles = [],
  equationText = null,
}: MaterialsPanelProps) {
  const { message } = useAppError()
  const router = useRouter()
  const queryClient = useQueryClient()
  const refreshList = useListRefresh()
  const materialsKey = queryKeys.researchSafetyMaterials(reactionId)
  const materialsQuery = useQuery({
    queryKey: materialsKey,
    queryFn: async () => (await fetchReactionSnapshot(reactionId)).materials ?? [],
    initialData: materials,
    staleTime: 10_000,
  })
  const rows = materialsQuery.data
  const duplicatesQuery = useQuery({
    queryKey: queryKeys.researchSafetyMaterialDuplicates(reactionId),
    queryFn: () => fetchMaterialDuplicates(reactionId),
  })
  const duplicates = duplicatesQuery.data ?? []
  const [open, setOpen] = useState(false)
  const [lookupJobId, setLookupJobId] = useState<string | null>(null)
  const [lookupStartedAt, setLookupStartedAt] = useState<number | null>(null)
  const [lookupSubmitting, setLookupSubmitting] = useState(false)
  const handledLookupRef = useRef<string | null>(null)

  const lookupJob = usePollingJob<{ found?: number; not_found?: number }>({
    jobId: lookupJobId,
    startedAt: lookupStartedAt,
    queryKey: queryKeys.researchSafetyBackgroundJob('cas-lookup', lookupJobId),
    fetchJob: (id) => fetchSaBackgroundJob<{ found?: number; not_found?: number }>(id),
    pollIntervalMs: 3000,
    timeoutMs: 120_000,
  })

  useEffect(() => {
    if (!lookupJobId || handledLookupRef.current === lookupJobId) return
    if (lookupJob.phase === 'done') {
      handledLookupRef.current = lookupJobId
      const found = lookupJob.result?.found
      message.success(typeof found === 'number' ? `已补全 ${found} 条物料的 CAS 号` : 'CAS 查询已完成')
      void refreshList([materialsKey, queryKeys.researchSafetyMaterialDuplicates(reactionId)])
    } else if (lookupJob.phase === 'failed') {
      handledLookupRef.current = lookupJobId
      message.error(`CAS 查询失败：${lookupJob.errorMessage ?? '请稍后重试'}`)
    } else if (lookupJob.phase === 'unavailable') {
      handledLookupRef.current = lookupJobId
      message.error('CAS 查询任务状态已丢失，请重新发起')
    } else if (lookupJob.phase === 'timeout') {
      handledLookupRef.current = lookupJobId
      message.warning('查询耗时较长，请稍后刷新页面查看结果')
    }
  }, [lookupJobId, lookupJob.phase, lookupJob.result, lookupJob.errorMessage, materialsKey, message, reactionId, refreshList])

  const lookingUp = lookupSubmitting || lookupJob.phase === 'running'
  const missingCasCount = rows.filter((row) => !(row.cas_number ?? '').trim()).length

  /** 提交后台补 CAS，然后由 job 轮询完成后刷新物料快照 */
  /** 删除单条物料（从重复提示里操作时用） */
  async function removeMaterial(materialId: string) {
    const result = await deleteMaterialAction(reactionId, materialId)
    if (!result.ok) {
      message.error(result.message ?? '操作失败')
      return
    }
    message.success('已删除该条物料')
    setDupOpen(false)
    void refreshList([materialsKey, queryKeys.researchSafetyMaterialDuplicates(reactionId)])
    router.refresh()
  }

  /** 打开投料量预览：抽取结果先给人看，确认后才写库 */
  async function openQuantities() {
    setExtracting(true)
    try {
      const result = await previewQuantitiesAction(reactionId)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      if (result.items.length === 0) {
        message.warning('工艺描述里没有识别到「名称 + 数量」的写法，可手工填写当量与质量')
        return
      }
      setProposals(result.items)
      // 默认只勾选「能填实值」的行
      setSelectedKeys(result.items.filter((item) => item.mass != null || item.equivalents != null).map((item) => item.material_id))
      setQuantitiesOpen(true)
    } finally {
      setExtracting(false)
    }
  }

  async function applyQuantities() {
    const items = proposals
      .filter((item) => selectedKeys.includes(item.material_id))
      .map((item) => ({ material_id: item.material_id, mass: item.mass, equivalents: item.equivalents }))
    if (items.length === 0) {
      message.warning('请先勾选要写入的物料')
      return
    }
    setApplying(true)
    try {
      const result = await applyQuantitiesAction(reactionId, items)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      message.success(result.message ?? '已写入')
      setQuantitiesOpen(false)
      void refreshList([materialsKey])
      router.refresh()
    } finally {
      setApplying(false)
    }
  }

  async function handleLookupCas() {
    setLookupSubmitting(true)
    try {
      const result = await lookupCasAction(reactionId)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      message.info(result.message ?? '已提交 CAS 查询')
      if (result.jobId) {
        handledLookupRef.current = null
        setLookupJobId(result.jobId)
        setLookupStartedAt(Date.now())
      } else {
        void refreshList([materialsKey])
      }
    } finally {
      setLookupSubmitting(false)
    }
  }
  const [editing, setEditing] = useState<SaMaterialRead | null>(null)
  const [pending, startTransition] = useTransition()
  const [form] = Form.useForm<MaterialFormValues>()
  // 弹窗用 destroyOnHidden，Form 打开后才挂载；先暂存待填值，挂载完成后统一 setFieldsValue。
  // 待填值放 ref：effect 里只填表、不回写 state（避免 react-hooks/set-state-in-effect）
  const pendingValuesRef = useRef<Partial<MaterialFormValues> | null>(null)
  // 从工艺描述提取投料量：先预览，勾选确认后才写库
  const [quantitiesOpen, setQuantitiesOpen] = useState(false)
  const [proposals, setProposals] = useState<SaQuantityProposal[]>([])
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [extracting, setExtracting] = useState(false)
  const [applying, setApplying] = useState(false)
  // 疑似重复物料：只提示，不自动合并（同 CAS 的产物/溶剂是两条有意义的数据）
  const [dupOpen, setDupOpen] = useState(false)

  function openCreate() {
    setEditing(null)
    pendingValuesRef.current = {
      role: 'reactant',
      name: '',
      cas_number: '',
      molecular_formula: '',
      molecular_weight: null,
      equivalents: null,
      mass: null,
      is_limiting: false,
      notes: '',
    }
    setOpen(true)
  }

  function openEdit(row: SaMaterialRead) {
    setEditing(row)
    pendingValuesRef.current = {
      role: row.role,
      name: row.name,
      cas_number: row.cas_number ?? '',
      molecular_formula: row.molecular_formula ?? '',
      molecular_weight: row.molecular_weight,
      equivalents: row.equivalents,
      mass: row.mass,
      is_limiting: row.is_limiting,
      notes: row.notes ?? '',
    }
    setOpen(true)
  }

  function handleSubmit(values: MaterialFormValues) {
    const input = toInput(values)
    startTransition(async () => {
      if (editing) {
        const result = await updateMaterialAction(reactionId, editing.id, input)
        if (!result.ok) {
          message.error(result.message ?? '操作失败')
          return
        }
        queryClient.setQueryData<SaMaterialRead[]>(materialsKey, (prev) =>
          (prev ?? []).map((row) => (row.id === editing.id ? result.data : row)),
        )
        message.success('物料已更新')
      } else {
        const result = await createMaterialAction(reactionId, input)
        if (!result.ok) {
          message.error(result.message ?? '操作失败')
          return
        }
        queryClient.setQueryData<SaMaterialRead[]>(materialsKey, (prev) => [...(prev ?? []), result.data])
        message.success('物料已添加')
      }
      void refreshList([queryKeys.researchSafetyMaterialDuplicates(reactionId)])
      setOpen(false)
      form.resetFields()
    })
  }

  function handleDelete(materialId: string) {
    startTransition(async () => {
      const result = await deleteMaterialAction(reactionId, materialId)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      queryClient.setQueryData<SaMaterialRead[]>(materialsKey, (prev) =>
        (prev ?? []).filter((row) => row.id !== materialId),
      )
      void refreshList([queryKeys.researchSafetyMaterialDuplicates(reactionId)])
      message.success(result.message ?? '物料已删除')
    })
  }

  const [sdsTarget, setSdsTarget] = useState<SaMaterialRead | null>(null)
  const [structurePreview, setStructurePreview] = useState<{ name: string; uri: string } | null>(null)
  const [notesTarget, setNotesTarget] = useState<{ name: string; notes: string } | null>(null)

  /** 该物料（按 CAS）已有的 SDS 文件 */
  const sdsOfTarget = sdsTarget
    ? sdsFiles.filter((item) => (item.cas_number || '').trim() === (sdsTarget.cas_number || '').trim())
    : []

  function openSds(row: SaMaterialRead) {
    setSdsTarget(row)
  }

  /** 上传 SDS 并立即触发解析（与原系统「上传 SDS」一致） */
  async function handleUploadSds(row: SaMaterialRead, file: File) {
    if (!row.cas_number) {
      message.warning('请先补 CAS 号，SDS 需要按 CAS 归档')
      return
    }
    const formData = new FormData()
    formData.append('file', file)
    formData.append('file_name', file.name)
    formData.append('cas_number', row.cas_number)

    const uploaded = await uploadSaFileAction(reactionId, 'sds', formData)
    if (!uploaded.ok) {
      message.error(uploaded.message ?? '操作失败')
      return
    }
    message.success('SDS 已上传，正在解析危害数据（约 30~60 秒），完成后到「文件」页签刷新查看')
  }

  function downloadUrl(objectKey: string, fileName: string | null): string {
    const query = new URLSearchParams({ object_key: objectKey })
    if (fileName) query.set('file_name', fileName)
    return `/files/safety-assessment?${query.toString()}`
  }

  // Form 在弹窗打开后才挂载，设值必须等挂载完成，否则 antd 会报
  // 「useForm 实例未连接到 Form」；同时 Modal 保持 destroyOnHidden，避免 SSR 渲染 portal。
  useEffect(() => {
    const values = pendingValuesRef.current
    if (!open || !values) return
    pendingValuesRef.current = null
    form.setFieldsValue(values)
  }, [open, form])

  /** 危害列用的 SDS：按 CAS 匹配，且只认「已解析完成」的那条 */
  function hazardSdsOf(row: SaMaterialRead): SaSdsFile | null {
    const cas = (row.cas_number || '').trim()
    if (!cas) return null
    return sdsFiles.find((item) => (item.cas_number || '').trim() === cas && item.status === 'done') ?? null
  }

  /** 危害列取不到值时写明原因，不留空白（否则看不出是漏填还是没数据） */
  function hazardFallback(row: SaMaterialRead): string {
    const cas = (row.cas_number || '').trim()
    if (!cas) return '缺 CAS 号'
    const anySds = sdsFiles.find((item) => (item.cas_number || '').trim() === cas)
    if (!anySds) return '未上传 SDS'
    if (anySds.status === 'failed') return 'SDS 解析失败'
    if (anySds.status !== 'done') return 'SDS 解析中'
    return '—'
  }

  const columns: ColumnsType<SaMaterialRead> = [
    {
      title: '结构',
      dataIndex: 'structure',
      width: 110,
      align: 'center',
      render: (value: string | null, row) =>
        value ? (
          // 结构式由后端按 SMILES 用 RDKit 渲染成 data URI（白底、带原子符号与电荷），
          // 点击可看大图——与原系统物料表的「展开」行为一致
          <img
            src={value}
            alt={row.name}
            title="点击查看大图"
            onClick={() => setStructurePreview({ name: row.name, uri: value })}
            style={{ width: 96, height: 'auto', display: 'block', margin: '0 auto', cursor: 'zoom-in' }}
          />
        ) : (
          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{row.molecular_formula || '—'}</span>
        ),
    },
    {
      title: '中文名称',
      dataIndex: 'name',
      width: 170,
      ellipsis: true,
      render: (value: string, row: SaMaterialRead) => (
        <Space orientation="vertical" size={0}>
          <span>{value}</span>
          {/* 分子式单独一行：方程式解析出来的物料原本就叫 K2CO3，中文化后分子式仍要能看到 */}
          {row.molecular_formula || row.alias ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {[row.molecular_formula, row.alias ? `别名 ${row.alias}` : null].filter(Boolean).join(' · ')}
            </Typography.Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'IUPAC 名称',
      dataIndex: 'iupac_name',
      width: 200,
      ellipsis: true,
      render: (value: string | null) => value || <span style={{ color: 'var(--text-quaternary)' }}>—</span>,
    },
    {
      title: 'CAS 号',
      dataIndex: 'cas_number',
      width: 120,
      render: (value: string | null) => value || <span style={{ color: 'var(--text-quaternary)' }}>—</span>,
    },
    {
      title: '闪点',
      key: 'flash_point',
      width: 110,
      render: (_, row) => {
        const value = temperatureText(hazardSdsOf(row)?.flash_point)
        return value || <span style={{ color: 'var(--text-quaternary)' }}>{hazardFallback(row)}</span>
      },
    },
    {
      title: '沸点',
      key: 'boiling_point',
      width: 110,
      render: (_, row) => {
        const value = temperatureText(hazardSdsOf(row)?.boiling_point)
        return value || <span style={{ color: 'var(--text-quaternary)' }}>{hazardFallback(row)}</span>
      },
    },
    {
      title: '爆炸极限',
      key: 'explosive_limit',
      width: 130,
      render: (_, row) => {
        const sds = hazardSdsOf(row)
        const lel = percentText(sds?.lel)
        const uel = percentText(sds?.uel)
        if (!lel && !uel) {
          return <span style={{ color: 'var(--text-quaternary)' }}>{hazardFallback(row)}</span>
        }
        // 只有单边时标明是下限还是上限，避免看成范围
        return <span style={{ fontSize: 12 }}>{lel && uel ? `${lel} ~ ${uel}` : lel ? `下限 ${lel}` : `上限 ${uel}`}</span>
      },
    },
    {
      title: '法规清单',
      dataIndex: 'regulatory_lists',
      width: 220,
      render: (value: string[] | undefined) =>
        value && value.length > 0 ? (
          <Space size={4} wrap>
            {value.map((name) => (
              <Tag key={name} color="red">
                {name}
              </Tag>
            ))}
          </Space>
        ) : (
          <span style={{ color: 'var(--text-quaternary)' }}>—</span>
        ),
    },
    {
      title: '角色',
      dataIndex: 'role',
      width: 110,
      render: (value: SaMaterialRole, row) => (
        <Space size={4} wrap>
          <Tag color={value === 'reactant' ? 'blue' : value === 'product' ? 'green' : 'default'}>
            {SA_MATERIAL_ROLE_LABELS[value] ?? value}
          </Tag>
          {row.is_limiting && <Tag>主反应物</Tag>}
        </Space>
      ),
    },
    {
      title: '方程式',
      key: 'equation',
      width: 90,
      render: (_, row) => {
        // 物料名或分子式出现在方程式里，才算参与主反应——不做无依据的标注
        const text = equationText?.trim()
        if (!text) {
          return <span style={{ color: 'var(--text-quaternary)' }}>—</span>
        }
        const hit =
          (row.name && text.includes(row.name)) ||
          (row.molecular_formula ? text.includes(row.molecular_formula) : false)
        return hit ? <Tag>主反应</Tag> : <span style={{ color: 'var(--text-quaternary)' }}>—</span>
      },
    },
    {
      title: '备注',
      dataIndex: 'notes',
      width: 180,
      ellipsis: true,
      // 备注常是多行长文，且这一列在表格最右侧、常被固定的操作列压住半截：
      // 列内只给一行摘要，点击弹窗看全文（弹窗标题带物料名，避免认错行）
      render: (value: string | null, row) => {
        const text = (value ?? '').trim()
        if (!text) {
          return <span style={{ color: 'var(--text-quaternary)' }}>—</span>
        }
        return <Typography.Link onClick={() => setNotesTarget({ name: row.name, notes: text })}>{text}</Typography.Link>
      },
    },
    {
      title: '操作',
      key: 'actions',
      width: 210,
      fixed: 'right',
      render: (_, row) => (
        <Space size={4} wrap>
          {canUpdate && (
            <Button size="small" type="primary" icon={<EditOutlined />} onClick={() => openEdit(row)}>
              编辑
            </Button>
          )}
          <Button
            size="small"
            color="green"
            variant="solid"
            onClick={() => openSds(row)}
            disabled={!row.has_sds}
          >
            查看 SDS
          </Button>
          {canUpdate && (
            <Upload
              accept=".pdf,.docx"
              showUploadList={false}
              maxCount={1}
              disabled={!row.cas_number || pending}
              beforeUpload={(file) => {
                void handleUploadSds(row, file)
                return false
              }}
            >
              <Button
                size="small"
                color="orange"
                variant="solid"
                disabled={!row.cas_number}
                title={row.cas_number ? '上传并解析该物质的 SDS' : '先补 CAS 号才能挂 SDS'}
              >
                {row.has_sds ? '重新上传 SDS' : '上传 SDS'}
              </Button>
            </Upload>
          )}
          {canDelete && (
            <Popconfirm
              title="确定删除该物料？"
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => handleDelete(row.id)}
            >
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ color: 'var(--text-tertiary)', fontSize: 12 }}>
          共 {rows.length} 条物料
          {missingCasCount > 0 ? `（其中 ${missingCasCount} 条缺 CAS 号）` : '（CAS 号已全部填写）'}
          。闪点 / 沸点 / 爆炸极限取自该物质已解析的 SDS，SDS 可在「文件」页签上传并解析。
          {' '}表格列较多，可左右滚动查看（Shift + 滚轮，或拖动表格底部滚动条），备注在最右侧。
        </div>
        <Space size={8}>
          {canUpdate && (
            <Button
              icon={<SearchOutlined />}
              onClick={handleLookupCas}
              loading={lookingUp}
              disabled={missingCasCount === 0}
            >
              补全 CAS
            </Button>
          )}
          {canUpdate && (
            <Button icon={<ExperimentOutlined />} onClick={() => void openQuantities()} loading={extracting}>
              提取投料量
            </Button>
          )}
          {canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              添加物料
            </Button>
          )}
        </Space>
      </div>

      {duplicates.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`检测到 ${duplicates.length} 组疑似重复物料`}
          description="同一物质被录了多条（同 CAS 或同名）。同一物质的产物与溶剂属于不同用途，是否需要删除请人工判断。"
          action={
            <Button size="small" onClick={() => setDupOpen(true)}>
              查看
            </Button>
          }
        />
      ) : null}

      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有物料，先添加反应物与试剂" />
      ) : (
        <Table<SaMaterialRead>
          rowKey="id"
          size="middle"
          className="sa-materials-table"
          columns={columns}
          dataSource={rows}
          pagination={false}
          loading={pending}
          scroll={{ x: 1800 }}
        />
      )}

      <Modal
        title="疑似重复物料"
        open={dupOpen}
        onCancel={() => setDupOpen(false)}
        footer={null}
        destroyOnHidden
        width={760}
      >
        <Space orientation="vertical" size={16} style={{ width: '100%' }}>
          {duplicates.map((group) => (
            <div key={group.key}>
              <Space size={8}>
                <strong>{group.name}</strong>
                <Typography.Text type="secondary">
                  {group.cas_number ? `CAS ${group.cas_number}` : '无 CAS（按名称判断）'}
                </Typography.Text>
                <Tag color={group.same_role ? 'red' : 'orange'}>
                  {group.same_role ? '角色相同，很可能重复' : '角色不同，请确认后再删'}
                </Tag>
              </Space>
              <Table
                size="small"
                rowKey="id"
                style={{ marginTop: 8 }}
                dataSource={group.members}
                pagination={false}
                columns={[
                  { title: '物料', dataIndex: 'name', width: 150 },
                  { title: '角色', dataIndex: 'role_label', width: 100 },
                  {
                    title: '当量 / 质量',
                    render: (_: unknown, row: DuplicateMember) =>
                      `${row.equivalents ?? '—'} / ${row.mass ?? '—'}`,
                    width: 140,
                  },
                  {
                    title: '操作',
                    width: 100,
                    render: (_: unknown, row: DuplicateMember) => (
                      <Popconfirm
                        title="删除这条物料？"
                        description="只删这一条，另一条保留。"
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => void removeMaterial(row.id)}
                      >
                        <Button size="small" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    ),
                  },
                ]}
              />
            </div>
          ))}
        </Space>
      </Modal>

      <Modal
        title="从工艺描述提取投料量"
        open={quantitiesOpen}
        onCancel={() => setQuantitiesOpen(false)}
        onOk={() => void applyQuantities()}
        okText="写入勾选项"
        cancelText="取消"
        confirmLoading={applying}
        destroyOnHidden
        width={820}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="只识别「名称紧邻数量」的写法"
          description="例如「加入甲醇158.40 g」「配制22.08 g碳酸钾（0.89当量）」。已填过值的字段不会被覆盖；识别不到的行请手工填写。"
        />
        <Table<SaQuantityProposal>
          size="small"
          rowKey="material_id"
          dataSource={proposals}
          pagination={false}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            onChange: (keys) => setSelectedKeys(keys as string[]),
          }}
          columns={[
            { title: '物料', dataIndex: 'name', width: 150 },
            {
              title: '识别到的原文',
              dataIndex: 'snippet',
              render: (value: string) => (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {value}
                </Typography.Text>
              ),
            },
            {
              title: '质量(g)',
              dataIndex: 'mass',
              width: 100,
              render: (value: number | null, row: SaQuantityProposal) =>
                value == null ? '—' : row.current_mass != null ? `${value}（已有 ${row.current_mass}，不覆盖）` : value,
            },
            {
              title: '当量',
              dataIndex: 'equivalents',
              width: 100,
              render: (value: number | null, row: SaQuantityProposal) =>
                value == null
                  ? '—'
                  : row.current_equivalents != null
                    ? `${value}（已有，不覆盖）`
                    : value,
            },
            {
              title: '体积',
              dataIndex: 'volume',
              width: 90,
              render: (value: string | null) => value ?? '—',
            },
          ]}
        />
      </Modal>

      <Modal
        title={editing ? '编辑物料' : '添加物料'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        okText="保存"
        cancelText="取消"
        confirmLoading={pending}
        destroyOnHidden
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="role" label="角色" rules={[{ required: true, message: '请选择角色' }]} style={{ width: 160 }}>
              <Select options={SA_MATERIAL_ROLE_OPTIONS} />
            </Form.Item>
            <Form.Item
              name="name"
              label="名称"
              rules={[{ required: true, message: '请输入物质名称' }, { max: 200, message: '最多 200 个字符' }]}
              style={{ flex: 1 }}
            >
              <Input placeholder="例如：乙醇" />
            </Form.Item>
          </Space>
          <Form.Item
            name="alias"
            label="别名（可选）"
            extra="内部代号或工艺描述里的另一种写法，多个用 / 分隔；「提取投料量」会一起匹配"
          >
            <Input placeholder="例如：MN-SMA DM002 B/2,4-二氨基-6-氯嘧啶" maxLength={300} />
          </Form.Item>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="cas_number" label="CAS 号" style={{ width: 200 }}>
              <Input placeholder="64-17-5" />
            </Form.Item>
            <Form.Item name="molecular_formula" label="分子式" style={{ width: 160 }}>
              <Input placeholder="C2H6O" />
            </Form.Item>
            <Form.Item name="molecular_weight" label="分子量" style={{ width: 140 }}>
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
          </Space>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="equivalents" label="当量" style={{ width: 140 }}>
              <InputNumber min={0} step={0.1} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="mass" label="质量(g)" style={{ width: 140 }}>
              <InputNumber min={0} step={0.1} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="is_limiting" label="限制性底物" valuePropName="checked" style={{ width: 140 }}>
              <Switch />
            </Form.Item>
          </Space>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: -8, marginBottom: 12 }}>
            当量 = 相对「限制性底物」的摩尔当量；溶剂、催化剂通常按体积（V）计，不填当量。
          </Typography.Text>
          <Form.Item
            name="smiles"
            label="SMILES（可选）"
            extra="填了就能显示结构式；CAS 查不到的内部代号物质可在此手工填"
          >
            <Input placeholder="例如：CC(=O)O" />
          </Form.Item>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={structurePreview !== null}
        title={structurePreview?.name}
        footer={null}
        onCancel={() => setStructurePreview(null)}
        width={520}
        destroyOnHidden
      >
        {structurePreview && (
          <img
            src={structurePreview.uri}
            alt={structurePreview.name}
            style={{ width: '100%', height: 'auto', display: 'block' }}
          />
        )}
      </Modal>

      <Modal
        open={notesTarget !== null}
        title={notesTarget ? `${notesTarget.name} · 备注` : '备注'}
        footer={null}
        onCancel={() => setNotesTarget(null)}
        width={560}
        destroyOnHidden
      >
        {/* pre-wrap：保留人工录入的换行与缩进，长串不撑破弹窗 */}
        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13, lineHeight: 1.7 }}>
          {notesTarget?.notes}
        </div>
      </Modal>

      <Modal
        open={sdsTarget !== null}
        title={sdsTarget ? `SDS：${sdsTarget.name}` : 'SDS'}
        onCancel={() => setSdsTarget(null)}
        footer={null}
        width={620}
        destroyOnHidden
      >
        {sdsOfTarget.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="该物质还没有 SDS 文件，可点表格里的「上传 SDS」补充"
          />
        ) : (
          <Space orientation="vertical" size={8} style={{ width: '100%' }}>
            {sdsOfTarget.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  padding: 8,
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.file_name}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                    {item.status === 'done'
                      ? '已解析'
                      : item.status === 'failed'
                        ? '解析失败'
                        : item.status === 'parsing'
                          ? '解析中'
                          : '待解析'}
                    {item.signal_word ? ` · ${item.signal_word}` : ''}
                  </div>
                </div>
                <a href={downloadUrl(item.object_key, item.file_name)} target="_blank" rel="noreferrer">
                  <Button size="small" icon={<DownloadOutlined />}>
                    下载
                  </Button>
                </a>
              </div>
            ))}
          </Space>
        )}
      </Modal>
    </div>
  )
}