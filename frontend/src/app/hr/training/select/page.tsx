export const dynamic = 'force-dynamic'

import { BoundaryResult } from '@/components/common/BoundaryResult'
import TrainingSelectClient from '@/components/hr/TrainingSelectClient'
import { unwrapResponse } from '@/lib/api/envelope'
import { isPermissionDeniedError } from '@/lib/api/errors'
import { fetchTrainingSelectTask } from '@/lib/api/server/hr'
import { AppError, formatError } from '@/lib/errors'
import type { components } from '@/types/generated/schema'

type TrainingSelectTask = components['schemas']['TrainingSelectTask']

export default async function TrainingSelectPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token } = await searchParams

  if (!token) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <h1 className="sr-only">选择受训人员</h1>
        <p className="text-[var(--color-text-secondary)]">缺少任务令牌，请从飞书消息中点击链接进入。</p>
      </div>
    )
  }

  let taskData: TrainingSelectTask | null = null
  try {
    const res = await fetchTrainingSelectTask(token)
    taskData = unwrapResponse(res) ?? null
  } catch (err: unknown) {
    // 鉴权/权限错误如实呈现，不得吞掉后伪装成「任务已过期或不存在」
    if (err instanceof AppError && err.status === 401) {
      return (
        <div className="flex items-center justify-center min-h-screen px-4">
          <h1 className="sr-only">选择受训人员</h1>
          <BoundaryResult
            kind="unauthorized"
            title="请先登录"
            subTitle="访问培训人员选择任务需要先完成登录验证。"
            traceId={err.traceId}
          />
        </div>
      )
    }
    if (isPermissionDeniedError(err) || (err instanceof AppError && err.status === 403)) {
      return (
        <div className="flex items-center justify-center min-h-screen px-4">
          <h1 className="sr-only">选择受训人员</h1>
          <BoundaryResult
            kind="forbidden"
            title="无权访问该培训任务"
            subTitle="当前账号没有查看或提交此培训选择任务的权限，请联系管理员。"
            traceId={err instanceof AppError ? err.traceId : undefined}
          />
        </div>
      )
    }
    if (err instanceof AppError && err.status !== 404) {
      return (
        <div className="flex items-center justify-center min-h-screen px-4">
          <h1 className="sr-only">选择受训人员</h1>
          <BoundaryResult
            kind="error"
            subTitle={formatError(err, '加载培训选择任务失败，请稍后重试。')}
            traceId={err.traceId}
          />
        </div>
      )
    }
    // 404：任务不存在或已过期，走下方提示
    taskData = null
  }

  if (!taskData) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <h1 className="sr-only">选择受训人员</h1>
        <p className="text-[var(--color-text-secondary)]">任务已过期或不存在，请重新发送选择任务。</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[var(--color-bg-layout)] py-8 px-4">
      <div className="max-w-3xl mx-auto">
        <TrainingSelectClient token={token} initialData={taskData} />
      </div>
    </div>
  )
}
