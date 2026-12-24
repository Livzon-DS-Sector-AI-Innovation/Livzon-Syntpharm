'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useParams,
  useRouter } from 'next/navigation'
import {
  App,
  Tree,
  Space,
  Upload,
  Spin,
  Empty,
  Popconfirm,
  Typography,
  Tabs,
  Modal,
  Select,
  Checkbox,
} from 'antd'
import {
  ArrowLeftOutlined, FileWordOutlined, UploadOutlined, DeleteOutlined,
  ThunderboltOutlined,
  WarningOutlined, NodeIndexOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import type { DataNode } from "antd/es/tree";
import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query/keys'
import { useListRefresh } from '@/hooks/useListRefresh'
import {
  getDownloadUrl, fetchChapterAssets,
  getChapterDocxUrl, fetchAssetCategories, fetchAvailableAssets,
  fetchProductDossier, fetchChapterTree,
} from '@/lib/api/client/dossier-writer'
import {uploadTemplates, uploadChapterAsset, deleteChapterAsset, exportDossier, matchAssetsToChapters, fillChapterFields, fetchDossierAsyncJob, updateAssetCategory, toggleAssetUsage} from '@/actions/dossier-writer'
import type { Chapter, ChapterAsset, AssetCategory, AvailableAsset, FieldFillResult } from '@/types/dossier-writer'
import type { UploadResponse } from '@/types/dossier-writer'
import { AiFillPanel } from './AiFillPanel'
import { DocxPreview } from './DocxPreview'
import { PageHeader } from '@/components/ui'
import ui from './registration-ui.module.css'

const { Text: _Text, Title: _Title, Paragraph: _Paragraph } = Typography

// M3 标准目录结构（固定）
const _M3_STRUCTURE = [
  { code: "3.2", title: "主体数据", level: 1, parent_code: null },
  { code: "3.2.S", title: "原料药", level: 2, parent_code: "3.2" },
  { code: "3.2.S.1", title: "基本信息", level: 3, parent_code: "3.2.S" },
  { code: "3.2.S.1.1", title: "药品名称", level: 4, parent_code: "3.2.S.1" },
  { code: "3.2.S.1.2", title: "结构", level: 4, parent_code: "3.2.S.1" },
  { code: "3.2.S.1.3", title: "基本性质", level: 4, parent_code: "3.2.S.1" },
  { code: "3.2.S.2", title: "生产", level: 3, parent_code: "3.2.S" },
  { code: "3.2.S.2.1", title: "生产商", level: 4, parent_code: "3.2.S.2" },
  { code: "3.2.S.2.2", title: "生产工艺控制", level: 4, parent_code: "3.2.S.2" },
  { code: "3.2.S.2.3", title: "物料控制", level: 4, parent_code: "3.2.S.2" },
  { code: "3.2.S.2.4", title: "关键步骤和中间体的控制", level: 4, parent_code: "3.2.S.2" },
  { code: "3.2.S.2.5", title: "工艺验证和/或评价", level: 4, parent_code: "3.2.S.2" },
  { code: "3.2.S.2.6", title: "生产工艺的开发", level: 4, parent_code: "3.2.S.2" },
  { code: "3.2.S.3", title: "特性鉴定", level: 3, parent_code: "3.2.S" },
  { code: "3.2.S.3.1", title: "结构和理化性质", level: 4, parent_code: "3.2.S.3" },
  { code: "3.2.S.3.2", title: "杂质", level: 4, parent_code: "3.2.S.3" },
  { code: "3.2.S.4", title: "原料药的质量控制", level: 3, parent_code: "3.2.S" },
  { code: "3.2.S.4.1", title: "质量标准", level: 4, parent_code: "3.2.S.4" },
  { code: "3.2.S.4.2", title: "分析方法", level: 4, parent_code: "3.2.S.4" },
  { code: "3.2.S.4.3", title: "分析方法的验证", level: 4, parent_code: "3.2.S.4" },
  { code: "3.2.S.4.4", title: "批分析", level: 4, parent_code: "3.2.S.4" },
  { code: "3.2.S.4.5", title: "质量标准制定依据", level: 4, parent_code: "3.2.S.4" },
  { code: "3.2.S.5", title: "对照品", level: 3, parent_code: "3.2.S" },
  { code: "3.2.S.6", title: "包装系统", level: 3, parent_code: "3.2.S" },
  { code: "3.2.S.7", title: "稳定性", level: 3, parent_code: "3.2.S" },
  { code: "3.2.S.7.1", title: "稳定性总结和结论", level: 4, parent_code: "3.2.S.7" },
  { code: "3.2.S.7.2", title: "批准后稳定性研究方案和承诺", level: 4, parent_code: "3.2.S.7" },
  { code: "3.2.S.7.3", title: "稳定性数据", level: 4, parent_code: "3.2.S.7" },
]

interface ChapterWithAssets extends Chapter {
  assets: ChapterAsset[]
  working_file?: string | null
  source_file?: string | null
}

export function DossierWriterDetailPageClient() {
  const { message } = useAppError()
  const params = useParams()
  const router = useRouter()
  const dossierId = params.id as string

  const refreshList = useListRefresh()
  const { data: currentDossier = null } = useQuery({
    queryKey: queryKeys.registrationDossier(dossierId),
    queryFn: () => fetchProductDossier(dossierId),
    enabled: Boolean(dossierId),
  })
  const { data: chapterTree = [], isLoading: chapterTreeLoading } = useQuery({
    queryKey: queryKeys.registrationDossierTree(dossierId),
    queryFn: () => fetchChapterTree(dossierId),
    enabled: Boolean(dossierId),
  })

  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null)
  const [selectedAssets, setSelectedAssets] = useState<ChapterAsset[]>([])
  const [exporting, setExporting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadTemplateOpen, setUploadTemplateOpen] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [matching, setMatching] = useState(false)
  const [filling, setFilling] = useState(false)
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0)
  const [assetRefreshKey, setAssetRefreshKey] = useState(0)
  const [assetCategories, setAssetCategories] = useState<AssetCategory[]>([])
  const [availableAssets, setAvailableAssets] = useState<AvailableAsset[]>([])
  const [availableAssetsLoading, setAvailableAssetsLoading] = useState(false)
  const [togglingAssetId, setTogglingAssetId] = useState<string | null>(null)

  // 当前章节由「章节树节点 + 单独拉取的素材」派生，不再用 effect + setState 同步
  const selectedChapter = useMemo<ChapterWithAssets | null>(() => {
    if (!selectedChapterId) return null
    const findChapter = (chapters: Chapter[]): Chapter | null => {
      for (const ch of chapters) {
        if (ch.id === selectedChapterId) return ch
        if (ch.children) {
          const found = findChapter(ch.children)
          if (found) return found
        }
      }
      return null
    }
    const chapter = findChapter(chapterTree)
    if (!chapter) return null
    return { ...chapter, assets: selectedAssets }
  }, [chapterTree, selectedChapterId, selectedAssets])

  // 加载章节的素材分类
  const loadCategories = useCallback(async (chapterCode: string) => {
    try {
      const cats = await fetchAssetCategories(chapterCode)
      setAssetCategories(cats)
    } catch {
      setAssetCategories([])
    }
  }, [])

  // 加载章节的可用素材（自有 + 继承）
  const loadAvailableAssets = useCallback(async (chapterId: string) => {
    setAvailableAssetsLoading(true)
    try {
      const assets = await fetchAvailableAssets(chapterId)
      setAvailableAssets(assets)
    } catch {
      setAvailableAssets([])
    } finally {
      setAvailableAssetsLoading(false)
    }
  }, [])

  // 切换素材使用状态
  const handleToggleAsset = useCallback(async (assetId: string, currentSelected: boolean) => {
    if (!selectedChapterId) return
    setTogglingAssetId(assetId)
    try {
      await toggleAssetUsage(selectedChapterId, assetId, !currentSelected)
      // 更新本地状态
      setAvailableAssets(prev =>
        prev.map(a => a.id === assetId ? { ...a, is_selected: !currentSelected } : a)
      )
      message.success(!currentSelected ? '已选择使用' : '已取消使用')
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '操作失败')
    } finally {
      setTogglingAssetId(null)
    }
  }, [selectedChapterId, message])

  // 构建树数据
  const buildTreeData = () => {
    const convertToTreeData = (chapters: Chapter[]): DataNode[] => {
      return chapters.map(ch => {
        const children = ch.children ? convertToTreeData(ch.children) : []
        return {
          key: ch.id,
          title: (
            <span className="flex items-center gap-2">
              <span className="text-gray-500">{ch.chapter_code}</span>
              <span className="font-medium">{ch.chapter_title}</span>
              {ch.has_assets && ch.asset_count > 0 && (
                <span className={ui.tagInfo} style={{ fontSize: 12 }}>
                  {ch.asset_count}素材
                </span>
              )}
              {ch.has_content && (
                <span className={ui.tagOk} style={{ fontSize: 12 }}>
                  已匹配
                </span>
              )}
            </span>
          ),
          chapter: ch,
          children,
          isLeaf: children.length === 0,
        }
      })
    }
    return convertToTreeData(chapterTree)
  }

  // 选择章节
  const handleSelectChapter = async (selectedKeys: React.Key[]) => {
    if (selectedKeys.length > 0) {
      const chapterId = selectedKeys[0] as string
      const findChapter = (chapters: Chapter[]): Chapter | null => {
        for (const ch of chapters) {
          if (ch.id === chapterId) return ch
          if (ch.children) {
            const found = findChapter(ch.children)
            if (found) return found
          }
        }
        return null
      }

      const chapter = findChapter(chapterTree)
      if (chapter) {
        let assets: ChapterAsset[] = []
        try {
          assets = await fetchChapterAssets(chapterId)
        } catch {
          assets = []
        }
        setSelectedChapterId(chapterId)
        setSelectedAssets(assets)
        setPreviewRefreshKey(prev => prev + 1)
        // 加载该章节的素材分类
        if (chapter.chapter_code) {
          loadCategories(chapter.chapter_code)
        }
        // 加载可用素材（含继承）
        loadAvailableAssets(chapterId)
      }
    }
  }

  // 上传素材
  const handleUploadAsset = async (file: File) => {
    if (!selectedChapterId) return false
    setUploading(true)
    try {
      await uploadChapterAsset(selectedChapterId, [file])
      message.success('素材上传成功')
      const assets = await fetchChapterAssets(selectedChapterId)
      setSelectedAssets(assets)
      void refreshList([queryKeys.registrationDossierTree(dossierId)])
      loadAvailableAssets(selectedChapterId)
    } catch {
      message.error('上传失败')
    } finally {
      setUploading(false)
    }
    return false
  }

  // 删除素材
  const handleDeleteAsset = async (assetId: string) => {
    if (!selectedChapterId) return
    try {
      await deleteChapterAsset(assetId)
      message.success('删除成功')
      const assets = await fetchChapterAssets(selectedChapterId)
      setSelectedAssets(assets)
      void refreshList([queryKeys.registrationDossierTree(dossierId)])
      loadAvailableAssets(selectedChapterId)
    } catch {
      message.error('删除失败')
    }
  }

  // 更新素材分类
  const handleCategoryChange = async (assetId: string, categoryId: string | null) => {
    try {
      await updateAssetCategory(assetId, categoryId)
      setSelectedAssets(prev =>
        prev.map(a => (a.id === assetId ? { ...a, category_id: categoryId } : a))
      )
      loadAvailableAssets(selectedChapterId!)
      setAssetRefreshKey(prev => prev + 1)
      message.success('分类已更新')
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '更新分类失败')
    }
  }

  // 上传模板
  const handleUploadTemplate = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setParsing(true)
    try {
      const _fileArray = Array.from(files)
      const result: UploadResponse = await uploadTemplates(dossierId, files)
      if (result.success_count > 0) {
        message.success(`上传成功 ${result.success_count} 个文件，已自动匹配 ${result.matched_count || 0} 个章节`)
      }
      if (result.failed_count > 0) {
        message.warning(`${result.failed_count} 个文件上传失败`)
      }
      setUploadTemplateOpen(false)
      
      // Reset the input element so the same file can be selected again
      const input = document.getElementById('detail-template-upload') as HTMLInputElement
      if (input) input.value = ''
      
      // 重新取档案与章节树（React Query 缓存失效）
      void refreshList([
        queryKeys.registrationDossier(dossierId),
        queryKeys.registrationDossierTree(dossierId),
      ])
      
      // Trigger preview refresh
      setPreviewRefreshKey(prev => prev + 1)
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '上传失败')
    } finally {
      setParsing(false)
    }
  }

  // 智能匹配素材
  const handleMatchAssets = async () => {
    setMatching(true)
    try {
      if (!dossierId) return
      const result = await matchAssetsToChapters(dossierId)
      message.success(result.message)
      void refreshList([queryKeys.registrationDossierTree(dossierId)])
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '匹配失败')
    } finally {
      setMatching(false)
    }
  }

  // 导出
  const handleExportAll = async () => {
    if (!currentDossier) return
    setExporting(true)
    try {
      const result = await exportDossier(currentDossier.id)
      if (result.success) {
        message.success(`导出成功: ${result.filename}`)
        const downloadUrl = getDownloadUrl(currentDossier.id, result.filename!)
        window.open(downloadUrl, '_blank')
      } else {
        message.error(formatError(result))
      }
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '导出失败')
    } finally {
      setExporting(false)
    }
  }

  const handleExportChapter = async () => {
    if (!currentDossier || !selectedChapterId) return
    setExporting(true)
    try {
      const result = await exportDossier(currentDossier.id, [selectedChapterId])
      if (result.success) {
        message.success(`导出成功: ${result.filename}`)
        const downloadUrl = getDownloadUrl(currentDossier.id, result.filename!)
        window.open(downloadUrl, '_blank')
      } else {
        message.error(formatError(result))
      }
    } catch (err: unknown) {
      message.error((err instanceof Error ? err.message : null) || '导出失败')
    } finally {
      setExporting(false)
    }
  }

  // 下载当前章节工作副本
  const handleDownloadChapter = () => {
    if (!selectedChapterId) return
    const url = getChapterDocxUrl(selectedChapterId)
    window.open(url, '_blank')
  }

  // 填充章节字段（后台异步任务提交 + 轮询，切章或卸载时自动丢弃陈旧结果）
  const activeChapterRef = useRef<string | null>(selectedChapterId)
  const mountedRef = useRef(true)
  useEffect(() => {
    activeChapterRef.current = selectedChapterId
  }, [selectedChapterId])
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const handleFillFields = async () => {
    if (!selectedChapterId || filling) {
      if (!selectedChapterId) message.warning('请先选择章节')
      return
    }
    const targetChapterId = selectedChapterId
    try {
      setFilling(true)
      message.loading({ content: '正在从素材提取并填充内容...', key: 'filling', duration: 0 })
      const jobId = await fillChapterFields(targetChapterId)
      const POLL_MS = 1500
      const TIMEOUT_MS = 10 * 60_000
      const startedAt = Date.now()
      let result: FieldFillResult | null = null
      for (;;) {
        if (!mountedRef.current || activeChapterRef.current !== targetChapterId) {
          message.destroy('filling')
          return
        }
        if (Date.now() - startedAt > TIMEOUT_MS) {
          throw new Error('章节字段填充超时，请稍后重试')
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
        if (!mountedRef.current || activeChapterRef.current !== targetChapterId) {
          message.destroy('filling')
          return
        }
        const state = await fetchDossierAsyncJob(jobId)
        if (state.status === 'failed') {
          throw new Error(state.error || '填充失败')
        }
        if (state.status === 'done') {
          result = (state.result ?? null) as FieldFillResult | null
          break
        }
      }
      message.destroy('filling')
      if (result?.success) {
        message.success({ content: `填充完成：${result.filled_count}/${result.total_fields} 个字段`, duration: 5 })
        setPreviewRefreshKey(prev => prev + 1)
        if (dossierId) await refreshList([queryKeys.registrationDossier(dossierId)])
      } else {
        message.warning(formatError({ message: result?.message }, '生成失败'))
      }
    } catch (error: unknown) {
      message.destroy('filling')
      if (mountedRef.current) {
        message.error((error instanceof Error ? error.message : null) || '填充失败')
      }
    } finally {
      if (mountedRef.current) {
        setFilling(false)
      }
    }
  }

  // AI 填充完成后刷新预览
  const handleFillComplete = useCallback(() => {
    setPreviewRefreshKey(prev => prev + 1)
  }, [])

  // 素材变更后刷新
  const handleAssetsChange = useCallback(async () => {
    if (selectedChapterId) {
      const assets = await fetchChapterAssets(selectedChapterId)
      setSelectedAssets(assets)
      void refreshList([queryKeys.registrationDossierTree(dossierId)])
    }
  }, [selectedChapterId, dossierId, refreshList])

  const treeData = buildTreeData()

  // 统计未分类素材数
  const uncategorizedCount = selectedChapter?.assets?.filter(a => !a.category_id).length || 0

  return (
    <App>
    <div className={`${ui.tokenScope} h-full flex flex-col`} style={{ height: 'calc(100vh - 64px)' }}>
      {/* Top bar */}
      <div
        className="px-5 py-2.5 bg-white flex-shrink-0"
        style={{ borderBottom: '1px solid var(--line)' }}
      >
        <PageHeader
          variant="plain"
          title={currentDossier?.product_name || '加载中...'}
          badge={
            currentDossier?.status ? (
              <span className={currentDossier.status === 'active' ? ui.tagOk : ui.tagPlain}>
                {currentDossier.status}
              </span>
            ) : undefined
          }
          subtitle={
            currentDossier?.sterile_type || currentDossier?.manufacturer ? (
              <span>
                {currentDossier?.sterile_type && <span>{currentDossier.sterile_type}</span>}
                {currentDossier?.manufacturer && <span className="ml-2">{currentDossier.manufacturer}</span>}
              </span>
            ) : undefined
          }
          actions={
            <Space size={8} wrap>
              <button
                type="button"
                className={ui.btn}
                onClick={() => router.push('/registration/dossier-writer')}
              >
                <ArrowLeftOutlined />
                返回列表
              </button>
              <button type="button" className={ui.btn} onClick={handleMatchAssets} disabled={!currentDossier || matching}>
                {matching ? '匹配中…' : '智能匹配素材'}
              </button>
              <button type="button" className={ui.btn} onClick={handleFillFields} disabled={!selectedChapterId || filling}>
                <ThunderboltOutlined />
                {filling ? '填充中…' : '提取并填充'}
              </button>
              <button type="button" className={ui.btn} onClick={handleExportChapter} disabled={!selectedChapterId || exporting}>
                导出当前章节
              </button>
              <button type="button" className={ui.btnPrimary} onClick={handleExportAll} disabled={!currentDossier || exporting}>
                {exporting ? '导出中…' : '导出全部'}
              </button>
              <button type="button" className={ui.btn} onClick={() => setUploadTemplateOpen(true)}>
                <UploadOutlined />
                上传模板
              </button>
            </Space>
          }
        />
      </div>

      {/* Main content: left-right split */}
      <div className="flex flex-1 min-h-0">
        {/* Left panel */}
        <div className="w-[420px] max-xl:w-[320px] flex-shrink-0 bg-white flex flex-col" style={{ borderRight: '1px solid var(--line)' }}>
          {/* Chapter tree */}
          <div className="h-[260px] flex-shrink-0 overflow-auto p-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="text-xs mb-2 font-medium" style={{ color: 'var(--ink-3)' }}>M3 目录结构</div>
            {chapterTreeLoading ? (
              <div className="flex justify-center py-8"><Spin /></div>
            ) : treeData.length > 0 ? (
              <Tree
                treeData={treeData}
                onSelect={handleSelectChapter}
                selectedKeys={selectedChapterId ? [selectedChapterId] : []}
                defaultExpandAll
                blockNode
                className="text-sm"
              />
            ) : (
              <Empty description="请先上传并解析模板" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </div>

          {/* Bottom panel: tabs for assets + AI fill */}
          <div className="flex-1 min-h-0 overflow-auto">
            {selectedChapter ? (
              <Tabs
                size="small"
                className="px-1"
                defaultActiveKey="assets"
                items={[
                  {
                    key: 'assets',
                    label: (
                      <span>
                        素材 ({availableAssets.length || selectedChapter.assets?.length || 0})
                        {availableAssets.filter(a => a.is_inherited).length > 0 && (
                          <span className={ui.tagInfo} style={{ marginLeft: 4, fontSize: 12 }}>
                            {availableAssets.filter(a => a.is_inherited).length}继承
                          </span>
                        )}
                        {uncategorizedCount > 0 && (
                          <span className={ui.tagWarn} style={{ marginLeft: 4, fontSize: 12 }}>
                            {uncategorizedCount}未分类
                          </span>
                        )}
                      </span>
                    ),
                    children: (
                      <div className="p-2">
                        <div className="mb-3">
                          <Upload
                            beforeUpload={handleUploadAsset}
                            showUploadList={false}
                            disabled={!selectedChapterId}
                          >
                            <button
                              type="button"
                              className={ui.btnPrimary}
                              disabled={!selectedChapterId || uploading}
                              style={{ width: '100%', justifyContent: 'center' }}
                            >
                              <UploadOutlined />
                              {uploading ? '上传中…' : '上传素材'}
                            </button>
                          </Upload>
                        </div>

                        {uncategorizedCount > 0 && (
                          <div
                            className="mb-3 p-2 rounded text-xs"
                            style={{
                              background: 'var(--warn-50)',
                              border: '1px solid color-mix(in srgb, var(--warn-600) 20%, #fff)',
                              color: 'var(--warn-600)',
                            }}
                          >
                            <WarningOutlined /> 有 {uncategorizedCount} 个素材未分类，AI 填充时可能无法准确提取。请为每个素材指定正确的分类。
                          </div>
                        )}

                        {availableAssetsLoading ? (
                          <div className="flex justify-center py-6"><Spin /></div>
                        ) : availableAssets.length > 0 ? (
                          <div>
                            {/* 本章节素材 */}
                            {availableAssets.filter(a => !a.is_inherited).length > 0 && (
                              <div className="mb-3">
                                <div className="text-xs font-medium text-gray-500 mb-1.5">本章节素材</div>
                                <div className="divide-y divide-gray-100">
                                  {availableAssets.filter(a => !a.is_inherited).map((asset) => (
                                    <div key={asset.id} className="py-2">
                                      <div className="flex items-center gap-2 mb-1">
                                        <Checkbox
                                          checked={asset.is_selected}
                                          onChange={() => handleToggleAsset(asset.id, asset.is_selected)}
                                          disabled={togglingAssetId === asset.id}
                                        />
                                        <FileWordOutlined className="flex-shrink-0" style={{ color: 'var(--brand-500)' }} />
                                        <div className="flex-1 min-w-0">
                                          <div className="font-medium text-sm truncate">{asset.original_filename}</div>
                                          <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-500">
                                            {asset.file_type && <span className={ui.tagPlain}>{asset.file_type.toUpperCase()}</span>}
                                            {asset.file_size && <span>{(asset.file_size / 1024).toFixed(1)} KB</span>}
                                            <span>{dayjs(asset.uploaded_at).format('MM-DD HH:mm')}</span>
                                          </div>
                                        </div>
                                        <Popconfirm
                                          title="确定删除此素材？"
                                          onConfirm={() => handleDeleteAsset(asset.id)}
                                          okText="确定"
                                          cancelText="取消"
                                        >
                                          <button type="button" className={ui.opDel} title="删除素材">
                                            <DeleteOutlined />
                                          </button>
                                        </Popconfirm>
                                      </div>
                                      <div className="ml-10">
                                        <Select
                                          size="small"
                                          placeholder="选择分类"
                                          allowClear
                                          value={asset.category_id || undefined}
                                          onChange={(val) => handleCategoryChange(asset.id, val || null)}
                                          className="w-full"
                                          style={{ fontSize: 12 }}
                                          options={assetCategories.map(cat => ({
                                            label: cat.category_name,
                                            value: cat.id,
                                          }))}
                                          notFoundContent={<span className="text-xs text-gray-400">该章节暂无分类配置</span>}
                                        />
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* 继承自父章节的素材 */}
                            {availableAssets.filter(a => a.is_inherited).length > 0 && (
                              <div className="mb-3">
                                <div className="text-xs font-medium text-gray-500 mb-1.5">
                                  <NodeIndexOutlined /> 可使用的继承素材
                                </div>
                                <div className="divide-y divide-gray-100">
                                  {availableAssets.filter(a => a.is_inherited).map((asset) => (
                                    <div key={asset.id} className="py-2">
                                      <div className="flex items-center gap-2">
                                        <Checkbox
                                          checked={asset.is_selected}
                                          onChange={() => handleToggleAsset(asset.id, asset.is_selected)}
                                          disabled={togglingAssetId === asset.id}
                                        />
                                        <FileWordOutlined className="flex-shrink-0" style={{ color: 'var(--ok-600)' }} />
                                        <div className="flex-1 min-w-0">
                                          <div className="font-medium text-sm truncate">{asset.original_filename}</div>
                                          <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-500">
                                            <span className={ui.tagInfo} style={{ fontSize: 12 }}>
                                              来自 {asset.parent_chapter_code || '父章节'}
                                            </span>
                                            {asset.file_type && <span className={ui.tagPlain}>{asset.file_type.toUpperCase()}</span>}
                                            {asset.file_size && <span>{(asset.file_size / 1024).toFixed(1)} KB</span>}
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <Empty description="暂无素材" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'ai-fill',
                    label: 'AI 智能填充',
                    children: (
                      <AiFillPanel
                        key={selectedChapter.id}
                        chapterId={selectedChapter.id}
                        chapterCode={selectedChapter.chapter_code || undefined}
                        assets={selectedChapter.assets || []}
                        refreshKey={assetRefreshKey}
                        onAssetsChange={handleAssetsChange}
                        onFillComplete={handleFillComplete}
                      />
                    ),
                  },
                ]}
              />
            ) : (
              <div className="flex items-center justify-center h-full">
                <Empty description="请从上方目录选择一个章节" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              </div>
            )}
          </div>
        </div>

        {/* Right panel: Document Preview */}
        <div className="flex-1 min-w-0">
          <DocxPreview
            chapterId={selectedChapterId}
            chapterTitle={selectedChapter ? `${selectedChapter.chapter_code} ${selectedChapter.chapter_title}` : undefined}
            onDownload={handleDownloadChapter}
            refreshKey={previewRefreshKey}
          />
        </div>
      </div>

      {/* 上传模板弹窗 */}
      <Modal
        title="上传申报资料模板"
        open={uploadTemplateOpen}
        onCancel={() => setUploadTemplateOpen(false)}
        footer={null}
        width={500}
      >
        <div className="py-4">
          <p className="mb-4 text-gray-600">
            请上传 Word 格式的申报资料模板文件（.docx），支持多文件批量上传
          </p>
          <div
            className="border-2 border-dashed rounded-lg p-8 text-center"
            style={{ borderColor: 'var(--line)' }}
          >
            <FileWordOutlined className="text-4xl mb-4" style={{ color: 'var(--brand-500)' }} />
            <p className="mb-4">点击或拖拽文件到此处上传（可多选）</p>
            <input
              type="file"
              accept=".docx"
              multiple
              onChange={(e) => handleUploadTemplate(e.target.files)}
              className="hidden"
              id="detail-template-upload"
            />
            <label
              htmlFor="detail-template-upload"
              className={ui.btnPrimary}
              style={{ cursor: 'pointer' }}
            >
              {parsing ? '处理中...' : '选择文件'}
            </label>
          </div>
        </div>
      </Modal>
    </div>
    </App>
  )
}
