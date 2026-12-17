'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CpvAttachStandardDialog } from '@/components/quality/CpvAttachStandardDialog'

interface Props {
  productId: string
  /** 为空表示需要先选质量检验品种（原品种已删或从未绑定） */
  qcProductId: string | null
  /** 已关联的标准代码，绑定弹窗里要排除 */
  attachedCodes: string[]
}

/**
 * CQA 页在没有可分析内容时的落地页：
 * 仍然给出「添加标准」入口，而不是一个只能看的空提示。
 */
export function CpvCqaEmptyBind({ productId, qcProductId, attachedCodes }: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)

  return (
    <section className="rounded-[14px] border border-dashed border-[var(--brand-border-tint)] bg-[var(--bg-surface)] px-4 py-10 text-center">
      <p className="text-[13px] font-bold text-[var(--text-primary)]">
        {qcProductId ? '该品种还没有绑定质量标准' : '请先选择质量检验品种'}
      </p>
      <p className="mx-auto mt-1 max-w-[520px] text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        {qcProductId
          ? '从质量检验台账选择一个标准并勾选纳入 CQA 的检验项目后，这里就会出现趋势与统计。'
          : '点下方按钮，先选质量检验品种，再选该品种下的标准并勾选考察项。若下拉里没有品种，说明质检台账还没有在库品种。'}
      </p>
      <div className="mt-4 flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-8 cursor-pointer items-center rounded-lg px-4 text-[12.5px] font-bold !text-white"
          style={{ background: 'linear-gradient(135deg,var(--brand-primary),var(--brand-hover))' }}
        >
          ＋ 添加标准
        </button>
      </div>

      <CpvAttachStandardDialog
        isOpen={open}
        productId={productId}
        qcProductId={qcProductId}
        attachedCodes={attachedCodes}
        onClose={() => setOpen(false)}
        onDone={() => {
          setOpen(false)
          router.refresh()
        }}
      />
    </section>
  )
}
