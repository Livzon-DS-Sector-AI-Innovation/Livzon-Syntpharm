'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { Button, Image, Popconfirm, Upload } from 'antd'
import { DeleteOutlined, UploadOutlined } from '@ant-design/icons'
import { deleteDeviationAttachment, uploadDeviationAttachment } from '@/actions/quality'
import { deviationAttachmentPreviewUrl } from '@/lib/api/client/quality'
import type { DeviationLedgerDetail } from '@/types/quality'
import {
  DEVIATION_DESCRIPTION_IMAGE_KIND,
  DEVIATION_DESCRIPTION_IMAGE_MAX_BYTES,
  DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT,
  DEVIATION_DESCRIPTION_IMAGE_TYPES,
} from '../constants'

interface DescriptionImagesFieldProps {
  ledger: DeviationLedgerDetail
  /** 基础信息可编辑时才允许上传/删除，其余状态只读查看 */
  editable: boolean
  onUpdated: (ledger: DeviationLedgerDetail) => void
}

/** 偏差描述图片：缩略图网格 + 放大预览，基础信息可编辑时支持上传与删除（最多 9 张、单张 ≤10MB）。 */
export function DescriptionImagesField({ ledger, editable, onUpdated }: DescriptionImagesFieldProps) {
  const { message } = useAppError()
  const [uploading, setUploading] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const images = (ledger.attachments ?? []).filter((item) => item.kind === DEVIATION_DESCRIPTION_IMAGE_KIND)

  const handleUpload = async (file: File) => {
    if (!DEVIATION_DESCRIPTION_IMAGE_TYPES.includes(file.type)) {
      message.error('偏差描述图片仅支持 png / jpg / jpeg / gif / webp / bmp 格式')
      return
    }
    if (file.size > DEVIATION_DESCRIPTION_IMAGE_MAX_BYTES) {
      message.error('单张偏差描述图片不能超过 10MB')
      return
    }
    if (images.length >= DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT) {
      message.error(`偏差描述图片最多上传 ${DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT} 张`)
      return
    }
    setUploading(true)
    const formData = new FormData()
    formData.append('file', file)
    formData.append('attachment_kind', DEVIATION_DESCRIPTION_IMAGE_KIND)
    const result = await uploadDeviationAttachment(ledger.id, formData)
    setUploading(false)
    if (result.code === 200 && result.data) {
      message.success('图片已上传')
      onUpdated(result.data)
    } else {
      message.error(formatError(result))
    }
  }

  const handleDelete = async (fileId: string) => {
    setDeletingId(fileId)
    const result = await deleteDeviationAttachment(ledger.id, fileId)
    setDeletingId(null)
    if (result.code === 200 && result.data) {
      message.success('图片已删除')
      onUpdated(result.data)
    } else {
      message.error(formatError(result))
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">
          偏差描述图片 {images.length}/{DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT}
        </span>
        {editable && (
          <Upload
            accept={DEVIATION_DESCRIPTION_IMAGE_TYPES.join(',')}
            showUploadList={false}
            beforeUpload={(file) => {
              void handleUpload(file)
              return false
            }}
          >
            <Button
              size="small"
              icon={<UploadOutlined />}
              loading={uploading}
              disabled={images.length >= DEVIATION_DESCRIPTION_IMAGE_MAX_COUNT}
            >
              上传图片
            </Button>
          </Upload>
        )}
      </div>
      {images.length > 0 && (
        <Image.PreviewGroup>
          <div className="flex flex-wrap gap-2">
            {images.map((image) => (
              <div
                key={image.file_id}
                className="relative h-24 w-24 overflow-hidden rounded-md border border-[var(--color-hairline)]"
              >
                <Image
                  src={deviationAttachmentPreviewUrl(ledger.id, image.file_id)}
                  alt={image.file_name}
                  width={96}
                  height={96}
                  style={{ objectFit: 'cover' }}
                />
                {editable && (
                  <Popconfirm
                    title="删除这张图片？"
                    okText="删除"
                    cancelText="取消"
                    onConfirm={() => handleDelete(image.file_id)}
                  >
                    <Button
                      size="small"
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      loading={deletingId === image.file_id}
                      className="!absolute right-0 top-0"
                      aria-label={`删除图片 ${image.file_name}`}
                    />
                  </Popconfirm>
                )}
              </div>
            ))}
          </div>
        </Image.PreviewGroup>
      )}
      {images.length === 0 && !editable && (
        <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">暂无图片</span>
      )}
    </div>
  )
}
