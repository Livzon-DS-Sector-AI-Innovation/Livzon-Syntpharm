'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Button,
  Tag,
  Select,
  Input,
  Space,
  Alert,
  Badge,
  Empty,
  Spin,
  Card,
  Modal,
  Typography,
} from 'antd'
import {
  ThunderboltOutlined, CheckOutlined,
  ReloadOutlined, FileImageOutlined,
} from '@ant-design/icons'
import type {
  ChapterAsset,
  AIPreviewResult,
  AIFieldResult,
  AIFillResult,
  PageSplitInfo,
  PageSplitPreviewResult,
} from '@/types/dossier-writer'
import { fetchAssetCategories, fetchSelectedAssets } from '@/lib/api/client/dossier-writer'
import { unwrapResponse } from '@/lib/api/envelope'
import { aiConfirmAndFill, aiPreviewJob, aiPreviewSubmit, fetchDossierAsyncJob, splitPreview, splitConfirmAndInsert } from '@/actions/dossier-writer'
import { testLLMConnection } from '@/actions/settings'

const { Text, Paragraph } = Typography

interface AiFillPanelProps {
  chapterId: string
  chapterCode?: string
  assets: ChapterAsset[]
  refreshKey?: number
  onAssetsChange: () => void
  onFillComplete?: () => void
}

export function AiFillPanel({ chapterId, chapterCode, assets: _assets, refreshKey, onAssetsChange, onFillComplete }: AiFillPanelProps) {
  const { message } = useAppError()
  const activeChapterRef = useRef(chapterId)
  const mountedRef = useRef(true)
  useEffect(() => {
    activeChapterRef.current = chapterId
  }, [chapterId])
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Categories (for display labels)

  // AI preview
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewResult, setPreviewResult] = useState<AIPreviewResult | null>(null)
  const [editedFields, setEditedFields] = useState<AIFieldResult[]>([])

  // Page split
  const [splitModalOpen, setSplitModalOpen] = useState(false)
  const [splitLoading, setSplitLoading] = useState(false)
  const [splitAsset, setSplitAsset] = useState<ChapterAsset | null>(null)
  const [splitPages, setSplitPages] = useState<PageSplitInfo[]>([])
  const [splitInserting, setSplitInserting] = useState(false)

  // Asset selection modal (when multiple assets match a category)
  const [assetSelectModalOpen, setAssetSelectModalOpen] = useState(false)
  const [assetSelectCandidates, setAssetSelectCandidates] = useState<ChapterAsset[]>([])
  const [assetSelectTargetField, setAssetSelectTargetField] = useState<AIFieldResult | null>(null)

  // Fill
  const [filling, setFilling] = useState(false)
  const [fillDone, setFillDone] = useState(false)
  const [fillResults, setFillResults] = useState<Array<{field_name: string; status: string; message: string}>>([])

  // LLM availability

  const { data: llmTestResult } = useQuery({
    queryKey: ['llm-connection-test'],
    queryFn: async () => {
      try {
        const res = await testLLMConnection()
        const payload = unwrapResponse<{ status?: string } | null>(res)
        return payload?.status === 'ok'
      } catch {
        return false
      }
    },
  })
  const llmAvailable = llmTestResult ?? null


  // Selected assets (loaded from API)
  // Note: Component remounts when chapterId changes (via key prop in parent)

  // Load selected assets (including inherited)
  const { data: selectedAssets = [], refetch: _refetchSelectedAssets } = useQuery({
    queryKey: ['selected-assets', chapterId, refreshKey],
    queryFn: async () => {
      const res = await fetchSelectedAssets(chapterId)
      return res || []
    },
  })

  // Load categories for label display
  const { data: categories = [] } = useQuery({
    queryKey: ['asset-categories', chapterCode],
    queryFn: async () => {
      if (!chapterCode) return []
      const res = await fetchAssetCategories(chapterCode)
      return res || []
    },
    enabled: !!chapterCode,
  })

  // loadSelectedAssets and loadCategories are now handled by useQuery

  // Build category name map from assets
  const _getCategoryName = (asset: ChapterAsset): string | undefined => {
    if (!asset.category_id) return undefined
    const cat = categories.find(c => c.id === asset.category_id)
    return cat?.category_name
  }

  // Group selected assets by category for display
  const groupedAssets = categories.map(cat => ({
    category: cat,
    assets: (selectedAssets || []).filter(a => a.category_id === cat.id),
  })).filter(g => g.assets.length > 0)

  const uncategorizedAssets = (selectedAssets || []).filter(a => !a.category_id)

  // AI preview
  const handleAiPreview = async () => {
    setPreviewLoading(true)
    try {
      // 解析是后台任务：提交拿 job_id 后轮询（逐类目 LLM 调用 >5s，不再同步等 10 分钟）
      const jobId = await aiPreviewSubmit(chapterId)
      const POLL_MS = 2000
      const TIMEOUT_MS = 10 * 60_000
      const startedAt = Date.now()
      let result: AIPreviewResult | null = null
      for (;;) {
        if (Date.now() - startedAt > TIMEOUT_MS) {
          message.error('AI 解析超时，请稍后重试或减少素材数量', 10)
          return
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
        let state
        try {
          state = await aiPreviewJob(jobId)
        } catch {
          message.error('查询解析任务失败（服务可能已重启），请重试', 10)
          return
        }
        if (state.status === 'failed') {
          message.error(state.error || 'AI解析失败', 10)
          return
        }
        if (state.status === 'done') {
          result = (state.result ?? null) as AIPreviewResult | null
          break
        }
      }

      if (!result) {
        message.error('AI 服务返回为空，请检查后端日志或稍后重试', 10)
        return
      }

      if (result.success) {
        const resultFields = result.fields ?? []
        setPreviewResult(result)
        setEditedFields(resultFields)
        
        // 检查是否部分成功
        if (result.partial_success) {
          if (result.llm_error) {
            message.error(`LLM 服务未配置，文本字段提取失败。${resultFields.length - (result.failed_count ?? 0)}/${resultFields.length} 个非文本字段已完成。`)
          } else {
            message.warning(`部分提取成功: ${resultFields.length - (result.failed_count ?? 0)}/${resultFields.length} 个字段，其余字段提取失败`)
          }
        } else {
          message.success(`提取完成: ${resultFields.length} 个字段`)
        }
      } else {
        // 提取失败，显示详细错误信息
        const resultKeys = Object.keys(result || {})
        let errorMsg = result?.message || '素材解析失败'
        
        // 如果返回结果为空或结构异常，记录完整信息
        if (resultKeys.length === 0) {
          errorMsg = 'AI 服务返回为空，请检查后端日志或稍后重试'
          console.error('[AI Preview] 返回结果为空，完整响应:', JSON.stringify(result))
        } else {
          // 如果有详细错误信息，构建更详细的提示
          if (result.error_details && Array.isArray(result.error_details)) {
            const details = result.error_details.slice(0, 3).map((err: unknown) => {
              if (typeof err === 'object' && err !== null && 'filename' in err && 'reason' in err) {
                const { filename, reason } = err as { filename?: string; reason?: string }
                if (filename && reason) return `${filename}: ${reason}`
              }
              return typeof err === 'string' ? err : JSON.stringify(err)
            }).join('; ')
            errorMsg = `${errorMsg}\n${details}`
          }
          console.error('[AI Preview] 详细错误:', JSON.stringify(result, null, 2))
        }
        
        message.error(errorMsg, 10)  // 显示10秒
      }
    } catch (err: unknown) {
      let errorMsg = (err instanceof Error ? err.message : null) || 'AI 提取失败'
      
      // 如果是超时错误
      if (err instanceof Error && err.name === 'AbortError' || errorMsg.includes('超时')) {
        errorMsg = 'AI 解析超时，请稍后重试或减少素材数量'
      }
      
      message.error(errorMsg, 10)
      console.error('[AI Preview] 异常:', err)
    } finally {
      setPreviewLoading(false)
    }
  }

  // Handle field edit
  const handleFieldEdit = (index: number, value: unknown) => {
    setEditedFields(prev => {
      const next = [...prev]
      next[index] = { ...next[index], value: value as string | number | null | Array<Array<string>> }
      return next
    })
  }

  // Confirm and fill（后台异步任务提交 + 轮询，切章或卸载时中止更新）
  const handleConfirmFill = async () => {
    if (filling) return
    const targetChapterId = chapterId
    setFilling(true)
    try {
      const jobId = await aiConfirmAndFill(targetChapterId, { fields: editedFields })
      const POLL_MS = 1500
      const TIMEOUT_MS = 10 * 60_000
      const startedAt = Date.now()
      let result: AIFillResult | null = null
      for (;;) {
        if (!mountedRef.current || activeChapterRef.current !== targetChapterId) return
        if (Date.now() - startedAt > TIMEOUT_MS) {
          throw new Error('AI 填充超时，请稍后重试')
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
        if (!mountedRef.current || activeChapterRef.current !== targetChapterId) return
        const state = await fetchDossierAsyncJob(jobId)
        if (state.status === 'failed') {
          throw new Error(state.error || '填充失败')
        }
        if (state.status === 'done') {
          result = (state.result ?? null) as AIFillResult | null
          break
        }
      }
      if (!mountedRef.current || activeChapterRef.current !== targetChapterId) return
      if (result?.success) {
        setFillResults(result.results || [])
        setFillDone(true)
        onFillComplete?.()
        const filled = (result.results || []).filter((r: { status: string }) => r.status === 'filled').length
        const total = (result.results || []).length
        if (filled === total) {
          message.success(`填充完成: ${filled}/${total} 个字段`)
        } else {
          message.warning(`部分填充成功: ${filled}/${total} 个字段`)
        }
      } else {
        message.error(result?.message || '填充失败', 8)
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        message.error((err instanceof Error ? err.message : null) || '填充失败', 8)
      }
      console.error('[AI Fill] 异常:', err)
    } finally {
      if (mountedRef.current) {
        setFilling(false)
      }
    }
  }

  // Asset selection from category
  const handleChooseAssetForField = (field: AIFieldResult) => {
    console.log('[ChooseAsset] Field:', field.field_name, 'source_category:', field.source_category)
    console.log('[ChooseAsset] Categories loaded:', categories.length, categories.map(c => c.category_name))
    console.log('[ChooseAsset] Assets available:', selectedAssets.length, selectedAssets.map(a => ({ name: a.original_filename, cat_id: a.category_id })))

    if (!field.source_category) {
      message.warning('该字段未配置素材分类，请联系管理员')
      return
    }

    const targetCategory = categories.find(c => c.category_name === field.source_category)
    if (!targetCategory) {
      message.error(`未找到分类"${field.source_category}"，请确保素材分类配置正确`)
      console.error('[ChooseAsset] Category not found:', field.source_category, 'Available:', categories.map(c => c.category_name))
      return
    }

    console.log('[ChooseAsset] Target category found:', targetCategory.id, targetCategory.category_name)

    const matchingAssets = selectedAssets.filter(a => a.category_id === targetCategory.id)
    console.log('[ChooseAsset] Matching assets:', matchingAssets.length, matchingAssets.map(a => a.original_filename))

    if (matchingAssets.length === 0) {
      message.warning(`分类"${field.source_category}"下没有素材文件，请先在素材 Tab 中上传文件并选择此分类`)
      return
    }

    // If only one asset, proceed directly
    if (matchingAssets.length === 1) {
      console.log('[ChooseAsset] Only one asset, proceeding directly:', matchingAssets[0].original_filename)
      handlePageSplit(matchingAssets[0])
      return
    }

    // Multiple assets: show selection modal
    console.log('[ChooseAsset] Multiple assets, showing selection modal')
    setAssetSelectCandidates(matchingAssets)
    setAssetSelectTargetField(field)
    setAssetSelectModalOpen(true)
  }

  // Page split for image fields（后台异步任务提交 + 轮询，切章或卸载时中止更新）
  const handlePageSplit = async (asset: ChapterAsset) => {
    if (splitLoading) return
    const targetChapterId = chapterId
    setSplitAsset(asset)
    setSplitLoading(true)
    setSplitModalOpen(true)
    try {
      const slots = imageFields.map(f => f.field_name)
      const jobId = await splitPreview(asset.id, slots)
      const POLL_MS = 1500
      const TIMEOUT_MS = 10 * 60_000
      const startedAt = Date.now()
      let result: PageSplitPreviewResult | null = null
      for (;;) {
        if (!mountedRef.current || activeChapterRef.current !== targetChapterId) return
        if (Date.now() - startedAt > TIMEOUT_MS) {
          throw new Error('页面拆分超时，请稍后重试')
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
        if (!mountedRef.current || activeChapterRef.current !== targetChapterId) return
        const state = await fetchDossierAsyncJob(jobId)
        if (state.status === 'failed') {
          throw new Error(state.error || '页面拆分失败')
        }
        if (state.status === 'done') {
          result = (state.result ?? null) as PageSplitPreviewResult | null
          break
        }
      }
      if (!mountedRef.current || activeChapterRef.current !== targetChapterId) return
      setSplitPages(result?.pages || [])
    } catch (err: unknown) {
      if (mountedRef.current) {
        message.error((err instanceof Error ? err.message : null) || '页面拆分失败')
      }
    } finally {
      setSplitLoading(false)
    }
  }

  const handleInsertPage = async (page: PageSplitInfo, slotName: string) => {
    if (!splitAsset) return
    setSplitInserting(true)
    try {
      await splitConfirmAndInsert(chapterId, [{
        split_id: `${splitAsset.id}_${page.page_number}`,
        appendix_slot: slotName,
        asset_id: splitAsset.id,
        page_number: page.page_number,
      }])
      message.success(`已插入第 ${page.page_number} 页到 ${slotName}`)
      
      // Close the split modal
      setSplitModalOpen(false)
      
      // Update the field value to show which page was inserted
      const fieldIndex = editedFields.findIndex(f => f.field_name === slotName)
      if (fieldIndex !== -1) {
        setEditedFields(prev => {
          const next = [...prev]
          next[fieldIndex] = { 
            ...next[fieldIndex], 
            value: `已插入: ${splitAsset.original_filename} 第${page.page_number}页`,
            source: `素材: ${splitAsset.original_filename}`
          }
          return next
        })
      }
      
      // Trigger refresh
      onAssetsChange()
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '插入失败')
    } finally {
      setSplitInserting(false)
    }
  }

  // Get image fields that need pages
  const imageFields = editedFields.filter(f => f.field_type === 'image_appendix')
  const hasUncategorized = uncategorizedAssets.length > 0

  return (
    <div className="p-2 space-y-3">
      {/* Asset overview (read-only) */}
      {selectedAssets.length > 0 && (
        <Card size="small" title={<span className="text-xs">素材概览 <Badge count={selectedAssets.length} showZero style={{ backgroundColor: '#8884' }} /></span>}>
          {(groupedAssets || []).map(g => (
            <div key={g.category.id} className="mb-2">
              <div className="text-xs font-medium text-gray-600 mb-1">
                {g.category.category_name}
                <Tag style={{ marginLeft: 4 }}>{g.assets.length}</Tag>
              </div>
              {(g.assets || []).map(a => (
                <div key={a.id} className="text-xs text-gray-500 truncate pl-2">
                  📄 {a.original_filename}
                </div>
              ))}
            </div>
          ))}
          {uncategorizedAssets.length > 0 && (
            <div className="mb-2">
              <div className="text-xs font-medium text-orange-600 mb-1">
                ⚠ 未分类
                <Tag color="orange" style={{ marginLeft: 4 }}>{uncategorizedAssets.length}</Tag>
              </div>
              {(uncategorizedAssets || []).map(a => (
                <div key={a.id} className="text-xs text-orange-500 truncate pl-2">
                  📄 {a.original_filename}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {hasUncategorized && (
        <Alert
          type="warning"
          showIcon
          title="有素材未分类"
          description="请在素材 Tab 中为每个素材指定分类，否则 AI 提取可能不准确。"
          className="text-xs"
        />
      )}

      {llmAvailable === false && (
        <Alert
          type="error"
          showIcon
          title="LLM 服务未配置"
          description="文本字段的 AI 提取将不可用。请在系统设置中配置 LLM 或设置 LLM_API_KEY 环境变量。"
          className="text-xs"
        />
      )}

      {/* AI Preview button */}
      <Button
        type="primary"
        icon={<ThunderboltOutlined />}
        loading={previewLoading}
        disabled={selectedAssets.length === 0}
        onClick={handleAiPreview}
        block
      >
        AI 智能提取
      </Button>

      {/* Preview results */}
      {previewResult && !fillDone && (
        <>
          {previewResult.llm_error && (
            <Alert
              type="error"
              showIcon
              title="LLM 提取失败"
              description="AI 文本字段提取失败。请检查系统设置中的 LLM 配置是否正确。"
              className="text-xs"
            />
          )}
          <Card
          size="small"
          title={
            <span className="text-xs">
              提取结果 ({editedFields.filter(f => f.value != null).length}/{editedFields.length})
            </span>
          }
          extra={
            <Space>
              <Button size="small" icon={<ReloadOutlined />} onClick={handleAiPreview}>
                重新提取
              </Button>
              <Button
                size="small"
                type="primary"
                icon={<CheckOutlined />}
                onClick={handleConfirmFill}
                loading={filling}
              >
                确认并填充
              </Button>
            </Space>
          }
        >
          <div className="space-y-2 max-h-[400px] overflow-auto">
            {(editedFields || []).map((field, idx) => (
              <div key={idx} className="border border-gray-100 rounded p-2">
                <div className="flex items-center justify-between mb-1">
                  <Text strong className="text-xs">{field.field_name}</Text>
                  <Space size={4}>
                    <Tag color={field.confidence >= 0.8 ? 'green' : field.confidence >= 0.5 ? 'orange' : 'red'} style={{ fontSize: 10 }}>
                      {Math.round(field.confidence * 100)}%
                    </Tag>
                    <Tag style={{ fontSize: 10 }}>{field.field_type}</Tag>
                  </Space>
                </div>

                {field.field_type === 'table' && Array.isArray(field.value) ? (
                  <div className="text-xs text-gray-500">
                    表格数据: {field.value.length} 行 × {(field.value[0] as unknown[])?.length || 0} 列
                  </div>
                ) : field.field_type === 'image_appendix' ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Tag color="purple" style={{ fontSize: 10 }}>图片字段</Tag>
                      <Text className="text-xs text-gray-500">{String(field.value || '待插入')}</Text>
                    </div>
                    <Button
                      size="small"
                      icon={<FileImageOutlined />}
                      onClick={() => handleChooseAssetForField(field)}
                    >
                      选择页
                    </Button>
                  </div>
                ) : (
                  <Input
                    size="small"
                    value={field.value as string}
                    onChange={(e) => handleFieldEdit(idx, e.target.value)}
                    className="w-full"
                  />
                )}

                <div className="text-xs text-gray-400 mt-1 truncate">
                  来源: {field.source || '未知'}
                </div>
              </div>
            ))}
          </div>
        </Card>
        </>
      )}

      {fillDone && (
        <Alert
          type="success"
          title="填充完成"
          description={(() => {
            const textFilled = fillResults.filter(r => r.status === 'filled').filter(r => !r.message.includes('图片')).length
            const imgFilled = fillResults.filter(r => r.status === 'filled' && r.message.includes('图片')).length
            const imgFailed = fillResults.filter(r => r.status === 'failed' && r.message.includes('图片')).length
            const textFailed = fillResults.filter(r => r.status === 'failed' && !r.message.includes('图片')).length
            return (
              <div className="text-xs space-y-1">
                <div>文本字段: {textFilled} 成功{textFailed > 0 ? `, ${textFailed} 失败` : ''}</div>
                <div>图片插入: {imgFilled} 成功{imgFailed > 0 ? `, ${imgFailed} 失败（缺少对应素材文件，请在素材 Tab 上传）` : ''}</div>
              </div>
            )
          })()}
          showIcon
          className="flex-1"
          action={
            <Button
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => {
                setFillDone(false)
                setPreviewResult(null)
                setEditedFields([])
                setFillResults([])
              }}
            >
              重新填充
            </Button>
          }
        />
      )}

      {/* Page Split Modal */}
      <Modal
        title={`页面拆分 - ${splitAsset?.original_filename}`}
        open={splitModalOpen}
        onCancel={() => setSplitModalOpen(false)}
        footer={null}
        width={600}
      >
        {splitLoading ? (
          <div className="flex justify-center py-8"><Spin /></div>
        ) : splitPages.length > 0 ? (
          <div className="space-y-3 max-h-[400px] overflow-auto">
            {(splitPages || []).map((page) => (
              <div key={page.page_number} className="border border-gray-200 rounded p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Text strong>第 {page.page_number} 页</Text>
                    {page.content_summary && (
                      <Paragraph className="text-xs text-gray-500 mt-1 mb-0" ellipsis={{ rows: 2 }}>
                        {page.content_summary}
                      </Paragraph>
                    )}
                  </div>
                  <Select
                    size="small"
                    placeholder="插入到..."
                    style={{ width: 180 }}
                    onChange={(slot) => handleInsertPage(page, slot)}
                    disabled={splitInserting}
                    optionLabelProp="label"
                  >
                    {(imageFields || []).map(f => (
                      <Select.Option 
                        key={f.field_name} 
                        value={f.value || f.field_name}
                        label={`${f.field_name} → ${f.value || '无位置'}`}
                      >
                        <div className="flex justify-between items-center">
                          <span className="text-sm">{f.field_name}</span>
                          <span className="text-gray-400 text-xs ml-2">
                            {typeof f.value === 'string' || typeof f.value === 'number'
                              ? f.value
                              : f.value != null
                                ? JSON.stringify(f.value)
                                : '待插入'}
                          </span>
                        </div>
                      </Select.Option>
                    ))}
                  </Select>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty description="无法拆分页面" />
        )}
      </Modal>

      {/* Asset Selection Modal - shown when multiple assets match a category */}
      <Modal
        title={`选择素材文件 - ${assetSelectTargetField?.field_name || ''}`}
        open={assetSelectModalOpen}
        onCancel={() => setAssetSelectModalOpen(false)}
        footer={null}
        width={500}
      >
        <div className="space-y-2">
          <Text className="text-xs text-gray-500">
            分类「{assetSelectTargetField?.source_category}」下有 {assetSelectCandidates.length} 个素材文件，请选择要使用的文件：
          </Text>
          {(assetSelectCandidates || []).map(asset => (
            <div
              key={asset.id}
              className="border border-gray-200 rounded-lg p-3 hover:border-blue-400 hover:bg-blue-50 cursor-pointer transition-colors"
              onClick={() => {
                setAssetSelectModalOpen(false)
                handlePageSplit(asset)
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileImageOutlined className="text-gray-400" />
                  <span className="text-sm font-medium">{asset.original_filename}</span>
                </div>
                <Tag color="blue" style={{ fontSize: 10 }}>
                  {asset.file_size ? `${(asset.file_size / 1024).toFixed(0)} KB` : ''}
                </Tag>
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}
