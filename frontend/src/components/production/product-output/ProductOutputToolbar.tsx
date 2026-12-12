'use client'

import { Button, Space } from 'antd'
import {
  DeleteOutlined,
  DownloadOutlined,
  PlusOutlined,
  UndoOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { ProductOutputSyncMenu } from './ProductOutputSyncMenu'

interface Props {
  onAdd: () => void
  onOpenImport: () => void
  onExport: () => void
  onUndoImport: () => void
  undoImportDisabled: boolean
  productId: string
  onSynced: () => void
  selectedCount: number
  onBatchDelete: () => void
}

/** 产量记录页工具栏主操作区（按钮集合与迁移前一致，顺序不变） */
export function ProductOutputToolbar({
  onAdd,
  onOpenImport,
  onExport,
  onUndoImport,
  undoImportDisabled,
  productId,
  onSynced,
  selectedCount,
  onBatchDelete,
}: Props) {
  return (
    <Space wrap>
      <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>
        新建
      </Button>
      <Button icon={<UploadOutlined />} onClick={onOpenImport}>
        导入
      </Button>
      <ProductOutputSyncMenu productId={productId} onSynced={onSynced} />
      <Button icon={<DownloadOutlined />} onClick={onExport}>
        导出
      </Button>
      <Button icon={<UndoOutlined />} onClick={onUndoImport} disabled={undoImportDisabled}>
        撤销导入
      </Button>
      {selectedCount > 0 && (
        <Button danger icon={<DeleteOutlined />} onClick={onBatchDelete}>
          批量删除 ({selectedCount})
        </Button>
      )}
    </Space>
  )
}