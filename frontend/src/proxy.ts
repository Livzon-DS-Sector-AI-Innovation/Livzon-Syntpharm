import { NextRequest, NextResponse } from 'next/server'

const BACKEND_URL = process.env.API_BASE_URL || 'http://localhost:8000'

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname.startsWith('/api')) {
    const url = new URL(pathname + request.nextUrl.search, BACKEND_URL)
    return NextResponse.rewrite(url)
  }

  // 把当前页面路由透传给下游（Server Component / Server Action 内 headers() 可读），
  // 供操作记录标注「来源页面」。仅供展示与筛选，不参与任何鉴权判断。
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-client-route', pathname)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  if (
    !pathname.startsWith('/_next/static') &&
    !pathname.startsWith('/_next/image') &&
    !pathname.includes('/favicon.ico')
  ) {
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
    response.headers.set('Pragma', 'no-cache')
    response.headers.set('Expires', '0')
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
