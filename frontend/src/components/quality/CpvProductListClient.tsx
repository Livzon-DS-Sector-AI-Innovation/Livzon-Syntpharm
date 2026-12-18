'use client'

import { useState } from 'react'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useRouter } from 'next/navigation'
import { deleteCpvProduct } from '@/actions/quality-cpv'
import { CpvProductCreateDrawer } from '@/components/quality/CpvProductCreateDrawer'
import type { CpvProductWithStats } from '@/types/quality-cpv'

interface CpvProductListClientProps {
  initialProducts: CpvProductWithStats[]
}

export function CpvProductListClient({ initialProducts }: CpvProductListClientProps) {
  const { modal, message } = useAppError()
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const products = initialProducts ?? []

  function openProduct(productId: string) {
    router.push(`/quality/cpv/${productId}`)
  }

  function openCqa(productId: string, standardCode: string) {
    router.push(`/quality/cpv/${productId}/cqa?std=${encodeURIComponent(standardCode)}`)
  }

  return (
    <>
      <section className="rounded-[14px] border border-[var(--border-default)] bg-white shadow-[0_1px_2px_rgba(31,41,55,0.05),0_4px_14px_rgba(31,41,55,0.04)]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] px-[20px] py-[18px]">
          <div>
            <h2 className="flex items-center gap-2.5 text-[17px] font-extrabold tracking-tight text-[var(--text-primary)]">
              <span className="h-4 w-1 rounded-sm bg-gradient-to-b from-[var(--brand-primary)] to-[var(--brand-hover)]" />
              持续工艺确认
            </h2>
            <p className="mt-1 text-xs text-[var(--text-tertiary)]">
              共 <b className="font-extrabold text-[var(--text-secondary)]">{products.length}</b> 个品种 · 点击行进入品种详情，点击产品标准直达该标准 CQA 分析
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="h-[34px] cursor-pointer rounded-[9px] px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_14px_rgba(79,70,201,0.28)] transition hover:-translate-y-px"
              style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))' }}
            >
              ＋ 新建品种
            </button>
          </div>
        </header>

        <div className="flex flex-col gap-2.5 px-[18px] py-4">
          {products.length === 0 && (
            <div className="py-14 text-center text-sm text-[var(--text-tertiary)]">
              还没有 CPV 品种，点击右上角「新建品种」从质量检验台账绑定
            </div>
          )}

          {products.map((product, index) => {
            const hasData = product.batch_count > 0 || product.cpp_batch_count > 0
            return (
              <div
                key={product.id}
                role="button"
                tabIndex={0}
                onClick={() => openProduct(product.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') openProduct(product.id)
                }}
                style={{ animationDelay: `${index * 50}ms` }}
                className="cpv-rise group relative flex cursor-pointer flex-wrap items-center gap-[18px] overflow-hidden rounded-[14px] border border-[var(--border-default)] bg-white px-[18px] py-[14px] transition hover:-translate-y-0.5 hover:border-[var(--brand-border-tint)] hover:shadow-[0_2px_4px_rgba(31,41,55,0.05),0_12px_28px_rgba(31,41,55,0.08)]"
              >
                <span
                  className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[11px] text-[13px] font-extrabold text-white"
                  style={{ background: 'linear-gradient(135deg,var(--brand-primary),var(--brand-hover))', letterSpacing: '0.02em' }}
                >
                  {product.abbr ?? product.name.slice(0, 2)}
                </span>

                <div className="min-w-0">
                  <div className="flex items-center text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
                    <span className="truncate">{product.name}</span>
                    <span
                      className={`ml-2 inline-block rounded-full border px-2.5 py-[3px] text-[10.5px] font-bold ${
                        hasData
                          ? 'border-[var(--sem-success-bd)] bg-[var(--ok-50)] text-[var(--ok-600)]'
                          : 'border-[var(--border-default)] bg-[var(--border-subtle)] text-[var(--text-tertiary)]'
                      }`}
                    >
                      {hasData ? '数据在库' : '数据待补充'}
                    </span>
                  </div>
                </div>

                <div className="ml-2 flex gap-[22px]">
                  {(product.std_codes ?? []).length > 0 ? (
                    <>
                      <div>
                        <div className="max-w-[110px] truncate text-[13px] font-extrabold leading-tight text-[var(--text-primary)]">
                          {(product.std_codes ?? []).join('、')}
                        </div>
                        <div className="mt-0.5 whitespace-nowrap text-[10px] text-[var(--text-tertiary)]">已绑定标准</div>
                      </div>
                      <div>
                        <div className="text-[15px] font-extrabold leading-tight text-[var(--text-primary)]">
                          {product.cqa_batch_count}
                          <small className="ml-0.5 text-[10.5px] font-semibold text-[var(--text-tertiary)]"> 批</small>
                        </div>
                        <div className="mt-0.5 whitespace-nowrap text-[10px] text-[var(--text-tertiary)]">在库批次</div>
                      </div>
                      <div>
                        <div className="max-w-[110px] truncate text-[13px] font-extrabold leading-tight text-[var(--text-primary)]">
                          {product.last_batch_no ?? '—'}
                        </div>
                        <div className="mt-0.5 whitespace-nowrap text-[10px] text-[var(--text-tertiary)]">最近入库批次</div>
                      </div>
                    </>
                  ) : (
                    // 没绑标准就没有 CQA 口径可言，不显示 0 这类无意义数字
                    <div>
                      <div className="text-[13px] font-bold leading-tight text-[var(--text-tertiary)]">未绑定标准</div>
                      <div className="mt-0.5 whitespace-nowrap text-[10px] text-[var(--text-tertiary)]">—</div>
                    </div>
                  )}
                  <div>
                    <div className="text-[15px] font-extrabold leading-tight text-[var(--text-primary)]">
                      {product.cpp_parameter_count}
                      <small className="ml-0.5 text-[10.5px] font-semibold text-[var(--text-tertiary)]"> 项</small>
                    </div>
                    <div className="mt-0.5 whitespace-nowrap text-[10px] text-[var(--text-tertiary)]">CPP 参数</div>
                  </div>
                  <div>
                    <div className="text-[15px] font-extrabold leading-tight text-[var(--text-primary)]">
                      {product.cpp_batch_count}
                      <small className="ml-0.5 text-[10.5px] font-semibold text-[var(--text-tertiary)]"> 批</small>
                    </div>
                    <div className="mt-0.5 whitespace-nowrap text-[10px] text-[var(--text-tertiary)]">CPP 批次</div>
                  </div>
                </div>

                <div className="ml-auto flex flex-none gap-[7px]">
                  {(product.std_codes ?? []).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        openCqa(product.id, code)
                      }}
                      className="cursor-pointer rounded-[7px] border border-[var(--brand-tint)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-bold tracking-[0.04em] text-[var(--brand-primary)] transition hover:border-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                      title={`按 ${code} 标准直接进入 CQA 分析`}
                    >
                      {code}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    modal.confirm({
                      title: `确认删除品种「${product.name}」？`,
                      content: '删除后该品种的 CPP 数据与分析入口不再显示，QC 台账不受影响。',
                      okText: '删除',
                      okType: 'danger',
                      cancelText: '取消',
                      onOk: async () => {
                        try {
                          await deleteCpvProduct(product.id)
                          router.refresh()
                        } catch (err) {
                          console.error(err)
                          message.error(formatError(err, '删除失败，请稍后重试'))
                        }
                      },
                    })
                  }}
                  className="flex-none cursor-pointer rounded-md px-2 py-1 text-[11.5px] font-semibold text-[var(--text-disabled)] opacity-0 transition hover:bg-[var(--red-bg)] hover:text-[var(--red)] group-hover:opacity-100"
                >
                  删除
                </button>

                <span className="flex-none text-[15px] font-bold text-[var(--text-disabled)] transition group-hover:translate-x-1 group-hover:text-[var(--brand-primary)]">
                  →
                </span>
              </div>
            )
          })}
        </div>
      </section>

      <CpvProductCreateDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSuccess={() => router.refresh()}
      />

    </>
  )
}
