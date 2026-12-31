import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'

import { getApiBaseUrl } from '@/lib/api/server/base'

/**
 * 安全评估附件下载代理。
 *
 * 为什么放在 `/files/...` 而不是 `/api/...`：`src/proxy.ts` 会把所有 `/api` 前缀
 * 重写到后端，Route Handler 永远不会被执行（且 proxy.ts 不可修改）。
 *
 * 浏览器不能直接调后端（token 在 httpOnly cookie 里），因此由本路由带上
 * `auth_token` 转发到后端 `/files/download`，再把文件流原样回给浏览器。
 * 只允许代理安全评估自己的对象键，避免变成任意文件读取通道。
 */
export async function GET(request: NextRequest) {
  const objectKey = request.nextUrl.searchParams.get('object_key')
  const fileName = request.nextUrl.searchParams.get('file_name')

  if (!objectKey || !objectKey.startsWith('safety-assessment/')) {
    return NextResponse.json({ code: 400, message: '缺少或非法的文件键' }, { status: 400 })
  }

  const token = (await cookies()).get('auth_token')?.value
  if (!token) {
    return NextResponse.json({ code: 401, message: '请先登录' }, { status: 401 })
  }

  const params = new URLSearchParams({ object_key: objectKey })
  if (fileName) params.set('file_name', fileName)

  let upstream: Response
  try {
    upstream = await fetch(`${getApiBaseUrl()}/api/v1/research/safety-assessment/files/download?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
  } catch {
    return NextResponse.json({ code: 502, message: '文件服务暂时不可用' }, { status: 502 })
  }

  if (!upstream.ok) {
    const message = upstream.status === 404 ? '文件不存在或已被清理' : '下载失败'
    return NextResponse.json({ code: upstream.status, message }, { status: upstream.status })
  }

  const content = await upstream.arrayBuffer()
  return new NextResponse(content, {
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': upstream.headers.get('content-disposition') ?? 'attachment',
      'Cache-Control': 'no-store',
    },
  })
}