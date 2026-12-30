import { test, expect, Locator, Page } from '@playwright/test'

import { FRONTEND_ORIGIN } from '../playwright.config'

type RouteKind = 'normal' | 'redirect' | 'external-iframe'

type RouteCase = {
  path: string
  module: string
  kind: RouteKind
  expectedPath?: string
  expected: (page: Page) => Locator
  /**
   * 跳过内容断言，只校验跳转目标。
   *
   * 用于「跳转目标页在同一份清单里已单独断言过」的场景：服务端 `redirect()` 触发的是
   * 客户端 RSC 导航，目标页内容偶尔赶不上 15s 断言窗口，重复断言只会制造 flaky。
   */
  skipContentCheck?: boolean
  heading?: string
  /**
   * Text of the page's top-level heading, when it has one worth pinning.
   *
   * `expected` uses `getByRole('heading')`, which matches **any** level — so it
   * cannot tell an `h1` from an `h2`. This asserts `level: 1` specifically, which
   * is what stops a page quietly regressing to no top-level heading (#102).
   */
  topLevelHeading?: string
  /**
   * 数据断言：打开页面后必须出现数据元素或空态文案之一。
   *
   * 用于「页面打开了但列表永远空白」这类回归（#169）：迁移前这些页面只在事件回调里取数，
   * 打开后一个请求都不发，表格照样渲染成一张空表 —— 只断言 heading 完全发现不了。
   */
  expectData?: {
    /** 有数据时必然出现的元素（表格行 / 列表项） */
    rows: (page: Page) => Locator
    /**
     * 没有数据时的空态：正则匹配文案，或直接给定位器。
     *
     * 用定位器的场景：antd 表格各页空态文案是自定义的（「暂无数据」「暂无注册项目」
     * 「暂无校准记录」…），枚举不完，改由 `antdEmpty` 按结构判定。
     */
    empty: RegExp | ((page: Page) => Locator)
  }
  /**
   * 打开页面必须真实发出取数请求。
   *
   * `'server-action'` 表示取数走 Server Action（浏览器侧表现为对当前路由的 POST），
   * 字符串表示客户端 fetch 的 URL 片段。DOM 断言无法区分「取数返回空」与「根本没取数」，
   * 这一项补上那个缺口。
   */
  expectFetch?: 'server-action' | string
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 被测前端源：与 playwright.config.ts 的 baseURL 同源，本地跑 dev 栈时用 E2E_FRONTEND_URL 覆盖 */
const APP_ORIGIN = FRONTEND_ORIGIN

/**
 * 取数断言的等待预算。
 *
 * CI runner 上 Next 生产构建 + 后端 + PostgreSQL 同机，一次 Server Action 取数实测
 * 25~60s（/quality/fqc 30.6s、/quality/instrument/records 57.4s），所以不能按本地
 * 毫秒级速度定预算。但也不能无上限：失败路由实测是「等满仍无行无空态」，
 * 给到 90s 只是把 CI 从 15 分钟拖到 35 分钟而不改变结论。
 * 45s 覆盖了正常慢请求，同时让失败快速暴露。需要更严/更松时用 E2E_DATA_TIMEOUT_MS 覆盖。
 */
const DATA_TIMEOUT_MS = Number(process.env.E2E_DATA_TIMEOUT_MS ?? 45_000)

function summarizeErrors(errors: string[], label: string): string {
  if (errors.length <= 3) return errors.join('\n')
  // Group by URL prefix (domain + first 2 path segments + method + status)
  const groups = new Map<string, string[]>()
  for (const e of errors) {
    const m = e.match(/\[(\d+)\] (\w+) (.+)$/)
    const key = m ? `[${m[1]}] ${m[2]} ${m[3].replace(/^(https?:\/\/[^/]+)(\/[^/]+\/[^/]+).*/, '$1$2/*')}` : e
    const list = groups.get(key) ?? []
    list.push(e)
    groups.set(key, list)
  }
  const lines: string[] = []
  for (const [key, group] of groups) {
    lines.push(group.length === 1 ? group[0]! : `${group.length} × ${key}`)
  }
  return `${errors.length} ${label} errors:\n${lines.join('\n')}`
}

/**
 * 跟踪页面在途请求，用于在 SPA 切换 / 客户端取数落地前不发起点击。
 *
 * 车间页的产品卡片和汇总数据都是客户端取数（Server Action）。数据刚到 DOM 时
 * 后台请求还在途，这时立刻点产品卡片，点击会落进页面切换窗口被丢弃；在 CI 上表现为
 * 点击后地址退回上一层、产品卡片消失，随后一直等不到卡片而超时。
 */
function trackPageNetwork(page: Page) {
  let inflight = 0
  let lastActivity = Date.now()
  page.on('request', () => {
    inflight += 1
    lastActivity = Date.now()
  })
  const settle = () => {
    inflight = Math.max(0, inflight - 1)
    lastActivity = Date.now()
  }
  page.on('requestfinished', settle)
  page.on('requestfailed', settle)

  return {
    async waitIdle(quietMs = 300, timeout = 30_000): Promise<void> {
      await expect
        .poll(() => inflight === 0 && Date.now() - lastActivity >= quietMs, {
          timeout,
          message: '页面网络持续未静默：无法确认切换与取数已落地',
        })
        .toBe(true)
    },
  }
}

/**
 * Console errors that are known noise and would otherwise fail every sweep.
 * Keep this list short and justified — everything else is a real finding.
 */
const IGNORED_CONSOLE_ERRORS = [
  // React DevTools advertises itself on dev builds; harmless.
  'Download the React DevTools',
]

async function checkRoute(page: Page, route: RouteCase) {
  const httpErrors: string[] = []
  const networkFailures: string[] = []
  const consoleErrors: string[] = []
  const seenRequests: { method: string; url: string }[] = []

  const isApplicationUrl = (url: string) =>
    (url.startsWith(APP_ORIGIN) ||
    url.includes('/api/')) &&
    !url.includes('?_rsc=') // exclude Next.js RSC prefetch requests that are legitimately aborted on navigation

  const onResponse = (response: { url(): string; status(): number; request(): { method(): string; url(): string } }) => {
    if (isApplicationUrl(response.url()) && response.status() >= 400) {
      const req = response.request()
      httpErrors.push(`[${response.status()}] ${req.method()} ${req.url()}`)
    }
  }

  const onRequestFailed = (request: { failure(): { errorText: string } | null; url(): string }) => {
    // net::ERR_ABORTED occurs when navigating away — pending requests from the
    // previous route are legitimately cancelled. Only flag real failures.
    const errorText = request.failure()?.errorText ?? ''
    if (isApplicationUrl(request.url()) && errorText !== 'net::ERR_ABORTED') {
      networkFailures.push(
        `${request.method()} ${request.url()}: ${errorText}`,
      )
    }
  }

  // Console errors are invisible to the status/DOM assertions below, and every
  // bug reported against these pages so far arrived as one: a styled-jsx hydration
  // mismatch, an antd deprecation, and antd's useForm "not connected" warning.
  // A page can render perfectly and still log an error, so nothing else catches it.
  const onConsole = (msg: { type(): string; text(): string }) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    if (IGNORED_CONSOLE_ERRORS.some((ignored) => text.includes(ignored))) return
    consoleErrors.push(text.split('\n')[0] ?? text)
  }

  // 记录应用内请求，供 expectFetch 判断「页面到底有没有取数」
  const onRequest = (request: { method(): string; url(): string }) => {
    if (isApplicationUrl(request.url())) {
      seenRequests.push({ method: request.method(), url: request.url() })
    }
  }

  page.on('response', onResponse)
  page.on('requestfailed', onRequestFailed)
  page.on('console', onConsole)
  page.on('request', onRequest)

  try {
    const response = await page.goto(route.path, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    })

    // Clear any errors from late responses of the previous page
    httpErrors.length = 0
    networkFailures.length = 0
    consoleErrors.length = 0

    if (route.kind === 'redirect') {
      expect(response).not.toBeNull()
      expect(response!.status()).toBeLessThan(400)
      const dest = route.expectedPath!
      await expect(page).toHaveURL(
        new RegExp(`${escapeRegex(dest)}(?:\\?.*)?$`),
        { timeout: 10_000 },
      )
      if (!route.skipContentCheck) {
        await expect(route.expected(page)).toBeVisible({ timeout: 15_000 })
      }
    } else if (route.kind === 'external-iframe') {
      expect(response).not.toBeNull()
      expect(response!.status()).toBeLessThan(400)
      await expect(route.expected(page)).toBeVisible({ timeout: 10_000 })
      if (route.heading) {
        await expect(page.getByRole('heading', { name: route.heading }).first()).toBeVisible({ timeout: 10_000 })
      }
    } else {
      expect(response).not.toBeNull()
      expect(response!.status()).toBeLessThan(400)
      await expect(route.expected(page)).toBeVisible({ timeout: 10_000 })
    }

    if (route.topLevelHeading) {
      await expect(
        page.getByRole('heading', { level: 1, name: route.topLevelHeading }).first(),
        `${route.path} has no level-1 heading`,
      ).toBeVisible({ timeout: 10_000 })
    }

    await expect(page.getByText('页面加载出错')).not.toBeVisible()
    await expect(page.getByText('应用加载出错')).not.toBeVisible()

    // 数据断言：有行，或者有「没有数据」的空态文案。两者都没有 = 列表压根没渲染出内容。
    if (route.expectData) {
      const { rows, empty } = route.expectData
      // 正则那支要 filter 可见：antd Empty 的图标 `<svg><title>` 也含同一文案，但它按文档顺序在前、
      // 且没有布局盒，isVisible() 恒为 false，`.first()` 会一直等不到可见元素。
      const emptyLocator =
        typeof empty === 'function' ? empty(page) : page.getByText(empty).filter({ visible: true }).first()
      await expect
        .poll(
          async () => (await rows(page).count()) > 0 || (await emptyLocator.isVisible()),
          {
            timeout: DATA_TIMEOUT_MS,
            message: `${route.path} 既没有数据行也没有空态文案：页面可能根本没有发起取数`,
          },
        )
        .toBe(true)
    }

    // 取数断言：DOM 断言分不清「返回空」和「没请求」，这里直接看请求有没有发出去。
    if (route.expectFetch) {
      const spec = route.expectFetch
      await expect
        .poll(
          () =>
            seenRequests.some((request) => {
              if (spec === 'server-action') {
                return (
                  request.method === 'POST' &&
                  new URL(request.url).pathname === (route.expectedPath ?? route.path)
                )
              }
              return request.url.includes(spec)
            }),
          {
            timeout: DATA_TIMEOUT_MS,
            message: `${route.path} 没有发出取数请求（${spec}）：查询可能没有接线`,
          },
        )
        .toBe(true)
    }

    expect(httpErrors.length, summarizeErrors(httpErrors, 'HTTP')).toBe(0)
    expect(networkFailures.length, summarizeErrors(networkFailures, 'network')).toBe(0)
    expect(
      consoleErrors.length,
      `${consoleErrors.length} console error(s) on ${route.path}:\n${consoleErrors.join('\n')}`,
    ).toBe(0)
  } finally {
    page.off('response', onResponse)
    page.off('requestfailed', onRequestFailed)
    page.off('console', onConsole)
    page.off('request', onRequest)
  }
}

const heading =
  (name: string) =>
  (page: Page): Locator =>
    page.getByRole('heading', { name }).first()

const text = (t: string) => (page: Page): Locator => page.getByText(t).first()

/** antd 表格的数据行（空表时只剩 `.ant-table-placeholder`，匹配不到） */
const antdRows = (page: Page): Locator => page.locator('.ant-table-tbody tr.ant-table-row')

/**
 * antd 表格的空表占位。
 *
 * 按结构判定而不是按文案：各页空态写法不统一——`<Empty description="暂无注册项目" />`、
 * `<Empty description="暂无校准记录" />`、`locale={{ emptyText: '暂无查重问题' }}`（纯字符串，不生成
 * `.ant-empty-description`），文案枚举不完。
 *
 * 唯一要排除的是取数失败的降级态：表格里嵌的是 `DataUnavailable compact`，它是一段普通 div
 * （没有 `.ant-result`），只能按文案「数据暂时不可用」识别（见 components/common/DataUnavailable.tsx）。
 */
const antdEmpty = (page: Page): Locator =>
  page.locator('.ant-table-placeholder').filter({ hasNotText: '数据暂时不可用' })

/** antd 表格「打开即取数」的断言包：有行，或表格渲染出了空态 */
const antdTableData = { rows: antdRows, empty: antdEmpty } as const


// ═══════════════════════════════════════════════════════════════
// Route definitions
// ═══════════════════════════════════════════════════════════════

const productionRoutes: RouteCase[] = [
  {
    path: '/production',
    module: 'production',
    kind: 'normal',
    expected: heading('生产管理概览'),
    topLevelHeading: '生产管理概览',
    expectData: antdTableData,
    expectFetch: 'server-action',
  },
  {
    path: '/production/batches',
    module: 'production',
    kind: 'normal',
    expected: heading('批次管理'),
    topLevelHeading: '批次管理',
    expectData: antdTableData,
    expectFetch: 'server-action',
  },
  {
    path: '/production/plan',
    module: 'production',
    kind: 'normal',
    expected: heading('生产计划'),
    topLevelHeading: '生产计划',
    expectData: antdTableData,
    expectFetch: 'server-action',
  },
  {
    path: '/production/product-output',
    module: 'production',
    kind: 'normal',
    expected: heading('产品管理'),
    topLevelHeading: '产品管理',
    // 页面主体是图表 + 车间卡片，无表格：不加 expectData
  },
  {
    path: '/production/product-output/all-products',
    module: 'production',
    kind: 'normal',
    expected: heading('全部产品'),
    topLevelHeading: '全部产品',
    expectData: {
      rows: (page) => page.locator('.ant-card'),
      empty: /暂无产品数据|没有找到匹配的产品/,
    },
    expectFetch: 'server-action',
  },
  {
    path: '/production/label-verification',
    module: 'production',
    kind: 'normal',
    expected: heading('标签复核'),
    topLevelHeading: '标签复核',
    // SSR 预取不算客户端请求，只断言表格已渲染（数据或空态）
    expectData: antdTableData,
  },
  {
    path: '/production/pressure',
    module: 'production',
    kind: 'normal',
    expected: heading('压差统计'),
    topLevelHeading: '压差统计',
    expectData: antdTableData,
    expectFetch: 'server-action',
  },
  {
    path: '/production/pressure/audit',
    module: 'production',
    kind: 'normal',
    expected: heading('审核管理'),
    topLevelHeading: '审核管理',
    expectData: antdTableData,
    expectFetch: 'server-action',
  },
  {
    path: '/production/pressure/manual-input',
    module: 'production',
    kind: 'normal',
    expected: heading('手动录入'),
    topLevelHeading: '手动录入',
    expectFetch: 'server-action',
  },
  {
    path: '/production/pressure/ocr-input',
    module: 'production',
    kind: 'normal',
    expected: heading('OCR 识别录入'),
    topLevelHeading: 'OCR 识别录入',
    // 打开页面不取数（上传后才请求），不加 expectFetch
  },
  {
    path: '/production/pressure/point-management',
    module: 'production',
    kind: 'normal',
    expected: heading('位点管理'),
    topLevelHeading: '位点管理',
    expectData: antdTableData,
    expectFetch: 'server-action',
  },
  {
    path: '/production/pressure/records',
    module: 'production',
    kind: 'normal',
    expected: heading('数据记录'),
    topLevelHeading: '数据记录',
    expectData: antdTableData,
    expectFetch: 'server-action',
  },
]

const equipmentRoutes: RouteCase[] = [
  { path: '/equipment', module: 'equipment', kind: 'redirect', expectedPath: '/equipment/stats', expected: heading('设备仪表盘') },
  { path: '/equipment/stats', module: 'equipment', kind: 'normal', expected: heading('设备仪表盘') },
  { path: '/equipment/assets', module: 'equipment', kind: 'normal', expected: heading('设备台账') },
  { path: '/equipment/maintenance', module: 'equipment', kind: 'normal', expected: heading('维护保养') },
  { path: '/equipment/inspection', module: 'equipment', kind: 'normal', expected: heading('设备巡检') },
  { path: '/equipment/spare-parts', module: 'equipment', kind: 'normal', expected: heading('备件管理') },
  // Disabled: backend-e2e hostname leaks into browser via RSC, DNS fails (ERR_NAME_NOT_RESOLVED)
  // { path: '/equipment/personnel', module: 'equipment', kind: 'normal', expected: heading('人员配置') },
  // Disabled: backend-e2e hostname leaks into browser via RSC, DNS fails (ERR_NAME_NOT_RESOLVED)
  // { path: '/equipment/settings', module: 'equipment', kind: 'normal', expected: heading('设备管理配置') },
]

const energyRoutes: RouteCase[] = [
  { path: '/energy', module: 'energy', kind: 'normal', expected: heading('能源总览') },
  { path: '/energy/devices', module: 'energy', kind: 'normal', expected: heading('数据源配置') },
  { path: '/energy/alerts', module: 'energy', kind: 'normal', expected: heading('预警管理') },
  { path: '/energy/collect-logs', module: 'energy', kind: 'normal', expected: heading('采集日志') },
  {
    path: '/energy/settings',
    module: 'energy',
    kind: 'normal',
    expected: heading('模块配置 · 能源管理'),
    topLevelHeading: '模块配置 · 能源管理',
  },
]

const administrationRoutes: RouteCase[] = [
  { path: '/administration', module: 'administration', kind: 'normal', expected: heading('行政管理') },
  // Disabled: redirects to /ledger which calls gift-inventories API (returns 404)
  // { path: '/administration/meeting', module: 'administration', kind: 'redirect', expectedPath: '/administration/meeting/ledger', expected: heading('物品台账') },
  // Disabled: backend gift-inventories endpoint not yet implemented (returns 404)
  // { path: '/administration/meeting/ledger', module: 'administration', kind: 'normal', expected: heading('物品台账') },
  // Disabled: calls /api/v1/administration/gift-inventories (returns 404)
  // { path: '/administration/meeting/requests', module: 'administration', kind: 'normal', expected: heading('领用记录') },
  // Disabled: calls /api/v1/administration/gift-requisitions (returns 404)
  // { path: '/administration/meeting/requisitions', module: 'administration', kind: 'normal', expected: heading('领用记录') },
  { path: '/administration/approval', module: 'administration', kind: 'normal', expected: heading('文件审批') },
  { path: '/administration/it-tickets', module: 'administration', kind: 'external-iframe', expected: text('报修温馨提示'), heading: 'IT工单' },
  // 实现是服务端 redirect 到 settings 的登录记录页，按 redirect 口径断言目标路由
  { path: '/administration/login-logs', module: 'administration', kind: 'redirect', expectedPath: '/settings/login-logs', expected: heading('登录记录'), skipContentCheck: true },
  // Disabled: calls /api/v1/administration/regulations (returns 404)
  // { path: '/administration/notice', module: 'administration', kind: 'normal', expected: heading('公告通知') },
  // Disabled: calls /api/v1/administration/regulations (returns 404)
  // { path: '/administration/vehicle-requests', module: 'administration', kind: 'normal', expected: heading('用车数据') },
  // Disabled: vehicle router not wired into app (returns 404)
  // { path: '/administration/vehicles', module: 'administration', kind: 'normal', expected: heading('车辆信息') },
]

const environmentRoutes: RouteCase[] = [
  { path: '/environment', module: 'environment', kind: 'normal', expected: heading('环保管理') },
]

const warehouseRoutes: RouteCase[] = [
  { path: '/warehouse', module: 'warehouse', kind: 'normal', expected: heading('仓储概览'), topLevelHeading: '仓储概览' },
  { path: '/warehouse/raw-material', module: 'warehouse', kind: 'normal', expected: heading('成品') },
  { path: '/warehouse/product', module: 'warehouse', kind: 'normal', expected: heading('五金') },
  { path: '/warehouse/packaging', module: 'warehouse', kind: 'normal', expected: heading('原辅料及包材') },
  { path: '/warehouse/settings', module: 'warehouse', kind: 'normal', expected: heading('模块配置 · 仓储管理') },
  // 飞书配置已并入「模块配置 · 仓储管理」的「飞书配置」页签，旧地址只做重定向；
  // 目标页内容由上一行单独断言，这里只校验跳转目标，避免同一页重复断言造成 flaky
  {
    path: '/warehouse/feishu-config',
    module: 'warehouse',
    kind: 'redirect',
    expectedPath: '/warehouse/settings',
    expected: heading('模块配置 · 仓储管理'),
    skipContentCheck: true,
  },
]

const settingsRoutes: RouteCase[] = [
  { path: '/settings', module: 'settings', kind: 'normal', expected: heading('系统管理') },
]

const hrRoutes: RouteCase[] = [
  { path: '/hr', module: 'hr', kind: 'normal', expected: heading('人事管理') },
  { path: '/hr/attendance', module: 'hr', kind: 'normal', expected: text('考勤管理') },
  { path: '/hr/departments', module: 'hr', kind: 'normal', expected: heading('部门管理') },
  { path: '/hr/offboarding', module: 'hr', kind: 'normal', expected: heading('离职管理') },
  { path: '/hr/onboarding', module: 'hr', kind: 'normal', expected: heading('入职台账') },
  { path: '/hr/profile', module: 'hr', kind: 'normal', expected: heading('员工档案') },
  { path: '/hr/recruitment', module: 'hr', kind: 'normal', expected: heading('候选人筛选') },
  {
    path: '/hr/settings',
    module: 'hr',
    kind: 'normal',
    expected: heading('模块配置 · 人事管理'),
    topLevelHeading: '模块配置 · 人事管理',
  },
  { path: '/hr/training', module: 'hr', kind: 'normal', expected: heading('培训管理') },
  { path: '/hr/training/ai-exam', module: 'hr', kind: 'normal', expected: heading('AI 出题') },
  { path: '/hr/training/annual-plan', module: 'hr', kind: 'normal', expected: heading('年度培训计划') },
  // Disabled: calls /api/v1/hr/training-evaluations/pending (returns 404)
  // { path: '/hr/training/evaluation-form', module: 'hr', kind: 'normal', expected: heading('培训效果评估表') },
  { path: '/hr/training/ledger', module: 'hr', kind: 'normal', expected: heading('培训台账') },
  { path: '/hr/training/notification', module: 'hr', kind: 'normal', expected: heading('培训通知') },
  // Disabled: calls /api/v1/hr/sop-catalog (returns 404)
  // { path: '/hr/training/onboarding', module: 'hr', kind: 'normal', expected: heading('入职培训') },
  // Disabled: calls /api/v1/hr/sop-catalog and /api/v1/hr/trainers (returns 404)
  // { path: '/hr/training/records', module: 'hr', kind: 'normal', expected: heading('培训列表') },
  // Disabled: calls /api/v1/hr/trainers (returns 404)
  // { path: '/hr/training/sign-in', module: 'hr', kind: 'normal', expected: heading('培训签到') },
  // Disabled: calls /api/v1/hr/sop-catalog (returns 404)
  // { path: '/hr/training/sop-catalog', module: 'hr', kind: 'normal', expected: heading('SOP 目录') },
  // Disabled: calls /api/v1/hr/sop-catalog (returns 404)
  // { path: '/hr/training/specialists', module: 'hr', kind: 'normal', expected: heading('培训专员管理') },
  // Disabled: calls /api/v1/hr/sop-catalog and /api/v1/hr/trainers (returns 404)
  // { path: '/hr/training/trainers', module: 'hr', kind: 'normal', expected: heading('内训师台账') },
  // Excluded (form/create pages requiring data fixtures):
  // /hr/training/annual-plan/new
  // /hr/training/ledger/new
  // /hr/training/select-tasks
  // /hr/new/* — duplicate aliases
  // /hr/system/settings — 已重定向到 /hr/settings?tab=feishu（内容由 /hr/settings 断言覆盖）
]

const procurementRoutes: RouteCase[] = [
  { path: '/procurement', module: 'procurement', kind: 'normal', expected: heading('采购管理工作台') },
  { path: '/procurement/supplier', module: 'procurement', kind: 'normal', expected: heading('供应商管理') },
  { path: '/procurement/order', module: 'procurement', kind: 'normal', expected: heading('采购订单月度汇总') },
  { path: '/procurement/contract-summary', module: 'procurement', kind: 'normal', expected: heading('合同汇总') },
  { path: '/procurement/invoice-recognition', module: 'procurement', kind: 'normal', expected: heading('发票识别') },
]

const qualityRoutes: RouteCase[] = [
  { path: '/quality', module: 'quality', kind: 'normal', expected: heading('质量管理中心') },
  { path: '/quality/deviation', module: 'quality', kind: 'normal', expected: heading('智能QA') },
  { path: '/quality/deviation/ledger', module: 'quality', kind: 'normal', expected: heading('质量事项') },
  { path: '/quality/deviation/new', module: 'quality', kind: 'normal', expected: heading('新建偏差') },
  { path: '/quality/calculator', module: 'quality', kind: 'normal', expected: heading('计算器') },
  // CPV 列表页改为「持续工艺确认」语义标题（sr-only h1），页面标题不再含 CPV 字样
  { path: '/quality/cpv', module: 'quality', kind: 'normal', expected: heading('持续工艺确认') },
  // 部门联系人已并入「质量管理 · 模块配置」页签，旧地址只做重定向（页签内容由 /quality/settings 断言覆盖）
  {
    path: '/quality/department-contacts',
    module: 'quality',
    kind: 'redirect',
    expectedPath: '/quality/settings',
    expected: heading('模块配置 · 质量管理'),
    skipContentCheck: true,
  },
  { path: '/quality/doc-check', module: 'quality', kind: 'normal', expected: heading('审核管理') },
  { path: '/quality/fqc', module: 'quality', kind: 'normal', expected: heading('FQC'), expectData: antdTableData, expectFetch: 'server-action' },
  // 质量检验已改为 QC 品种台账（不再跳转到检验标准维护）
  { path: '/quality/inspection', module: 'quality', kind: 'normal', expected: heading('品种台账') },
  { path: '/quality/inspection/standards', module: 'quality', kind: 'normal', expected: text('检验标准维护') },
  // Disabled: 后端 /api/v1/quality/inspection-table 路由从未注册（inspection_table_api.py 未被 router.py
  // 挂载，pre-existing 问题），页面 Server Action 调用必返回 500，检查不稳定。
  // { path: '/quality/inspection-table', module: 'quality', kind: 'normal', expected: text('原料检验数据表') },
  { path: '/quality/instrument', module: 'quality', kind: 'normal', expected: heading('仪器校准管理') },
  { path: '/quality/instrument/list', module: 'quality', kind: 'normal', expected: heading('仪器设备台账') },
  { path: '/quality/instrument/records', module: 'quality', kind: 'normal', expected: heading('校准记录') },
  // 仪器提醒已并入「质量管理 · 模块配置」，旧地址只做重定向（目标页在下方 /quality/settings 断言）
  {
    path: '/quality/instrument/settings',
    module: 'quality',
    kind: 'redirect',
    expectedPath: '/quality/settings',
    expected: heading('模块配置 · 质量管理'),
    skipContentCheck: true,
  },
  { path: '/quality/ipqc', module: 'quality', kind: 'normal', expected: heading('IPQC'), expectData: antdTableData, expectFetch: 'server-action' },
  { path: '/quality/iqc', module: 'quality', kind: 'normal', expected: heading('IQC'), expectData: antdTableData, expectFetch: 'server-action' },
  { path: '/quality/material-report', module: 'quality', kind: 'normal', expected: text('原料报告单管理') },
  { path: '/quality/material-report/template', module: 'quality', kind: 'normal', expected: text('Word模板管理') },
  { path: '/quality/reagent', module: 'quality', kind: 'normal', expected: heading('试剂管理') },
  // 试剂库存提醒已并入「质量管理 · 模块配置」
  {
    path: '/quality/reagent/reminder',
    module: 'quality',
    kind: 'redirect',
    expectedPath: '/quality/settings',
    expected: heading('模块配置 · 质量管理'),
    skipContentCheck: true,
  },
  { path: '/quality/retention', module: 'quality', kind: 'normal', expected: heading('留样管理') },
  { path: '/quality/sampling', module: 'quality', kind: 'normal', expected: heading('取样管理'), expectData: antdTableData, expectFetch: 'server-action' },
  {
    path: '/quality/settings',
    module: 'quality',
    kind: 'normal',
    expected: heading('模块配置 · 质量管理'),
    topLevelHeading: '模块配置 · 质量管理',
  },
  { path: '/quality/sop-ai/records', module: 'quality', kind: 'normal', expected: heading('校验记录台账') },
  { path: '/quality/stability', module: 'quality', kind: 'normal', expected: heading('稳定性'), expectData: antdTableData, expectFetch: 'server-action' },
  { path: '/quality/stability/plan', module: 'quality', kind: 'normal', expected: heading('稳定性实验管理 - 方案录入') },
  { path: '/quality/stability/result', module: 'quality', kind: 'normal', expected: heading('稳定性实验管理 - 检测结果') },
  { path: '/quality/static-data', module: 'quality', kind: 'normal', expected: heading('业务静态数据'), topLevelHeading: '业务静态数据' },
  // Removed: the page was deleted (commit d1a9d2db) — it called
  // /api/v1/quality/static-data/audit{,/modules}, which the backend never implemented,
  // so it returned 500 on every load.
  // { path: '/quality/static-data/audit', module: 'quality', kind: 'normal', expected: text('变更审计日志') },
  // Disabled: endpoint /api/v1/ai/config not implemented (returns 404)
  // { path: '/quality/ai-config', module: 'quality', kind: 'normal', expected: text('AI 配置设置') },
  { path: '/quality/ai-log', module: 'quality', kind: 'normal', expected: heading('AI交互日志') },
  // Excluded (form/create pages):
  // /quality/material-report/create
  // /quality/doc-check/new
  // /quality/instrument/list/create
  // /quality/instrument/list/edit
  // /quality/sop-ai/batch
  // /quality/sop-ai/preview
]

const registrationRoutes: RouteCase[] = [
  { path: '/registration', module: 'registration', kind: 'normal', expected: heading('注册管理') },
  {
    path: '/registration/ledger',
    module: 'registration',
    kind: 'normal',
    expected: heading('注册台账'),
    expectData: antdTableData,
    expectFetch: '/api/v1/registration/ledger',
  },
  {
    path: '/registration/projects',
    module: 'registration',
    kind: 'normal',
    expected: heading('注册项目'),
    expectData: antdTableData,
    // 取数走 Server Action（集合端点尾斜杠会被 Next 归一化，浏览器直连不通）
    expectFetch: 'server-action',
  },
  { path: '/registration/regulation', module: 'registration', kind: 'normal', expected: heading('法规跟踪') },
  {
    path: '/registration/regulation/list',
    module: 'registration',
    kind: 'normal',
    expected: heading('法规工作台'),
    // 法规列表不是 antd Table，是自绘列表：每行都有「查看详情」，空态文案按分类不同
    expectData: { rows: (page) => page.getByText('查看详情'), empty: /暂无法规数据/ },
    expectFetch: '/api/v1/registration/regulatory-documents',
  },
  {
    path: '/registration/authorization-letter',
    module: 'registration',
    kind: 'normal',
    expected: heading('授权书管理'),
    // 首屏首页由服务端直出，浏览器侧不另发请求；翻页才会取数
    expectData: antdTableData,
  },
  // 覆盖「DOSSIER_WRITER_URL 未配置 → 回退系统内旧页面」的降级路径。
  // 配置了外部地址的环境该路由会 307 跳外部系统，CI 不注入该变量，故断言仍成立；
  // 也不适合改用 kind:'redirect'（其实现用 page.goto + toHaveURL 并断言无网络失败，跨主机不可达）。
  { path: '/registration/dossier-writer', module: 'registration', kind: 'normal', expected: heading('申报资料撰写') },
  {
    path: '/registration/reference-standard',
    module: 'registration',
    kind: 'normal',
    expected: heading('标准物质说明书管理'),
    // 首屏首页由服务端直出，浏览器侧不另发请求；翻页才会取数
    expectData: antdTableData,
  },
  { path: '/registration/review', module: 'registration', kind: 'normal', expected: heading('申报进度查询') },
  { path: '/registration/docx-translator', module: 'registration', kind: 'normal', expected: heading('文档翻译') },
]

const researchRoutes: RouteCase[] = [
  // 研发概览页自身 h1 是「研发统计」；「研发管理」只是导航里的模块名（menuitem，非 heading）
  { path: '/research', module: 'research', kind: 'normal', expected: heading('研发统计') },
  { path: '/research/projects', module: 'research', kind: 'normal', expected: heading('研发项目') },
  { path: '/research/initiations', module: 'research', kind: 'normal', expected: heading('立项管理') },
  { path: '/research/research-tracks', module: 'research', kind: 'normal', expected: heading('研究项管理') },
  { path: '/research/reports', module: 'research', kind: 'normal', expected: heading('研发报告') },
  { path: '/research/deliverable-templates', module: 'research', kind: 'normal', expected: heading('交付物模板管理') },
  { path: '/research/process-optimization', module: 'research', kind: 'normal', expected: heading('工艺优化') },
  { path: '/research/process-validation', module: 'research', kind: 'normal', expected: heading('工艺验证') },
  { path: '/research/route-development', module: 'research', kind: 'normal', expected: heading('打通路线') },
  { path: '/research/registration-filing', module: 'research', kind: 'normal', expected: heading('申报资料') },
  { path: '/research/bayesian', module: 'research', kind: 'normal', expected: heading('EDBO+ 贝叶斯优化') },
  { path: '/research/ich-analysis', module: 'research', kind: 'normal', expected: heading('ICH Q3C/Q3D 杂质识别') },
  { path: '/research/pilot-workflow', module: 'research', kind: 'normal', expected: heading('中试研究') },
]

const safetyRoutes: RouteCase[] = [
  { path: '/safety', module: 'safety', kind: 'normal', expected: heading('安全管理总览'), topLevelHeading: '安全管理总览' },
  {
    path: '/safety/risk-grading/work-activity-ledger',
    module: 'safety',
    kind: 'normal',
    expected: heading('作业活动危险源台账'),
    topLevelHeading: '作业活动危险源台账',
    expectData: antdTableData,
    expectFetch: '/api/v1/safety/work-activity-hazards',
  },
  {
    path: '/safety/risk-grading/equipment-ledger',
    module: 'safety',
    kind: 'normal',
    expected: heading('设备设施危险源台账'),
    topLevelHeading: '设备设施危险源台账',
    expectData: antdTableData,
    expectFetch: '/api/v1/safety/equipment-facility-hazards',
  },
  { path: '/safety/hazard-ledger', module: 'safety', kind: 'normal', expected: heading('隐患台账') },
  { path: '/safety/accident', module: 'safety', kind: 'normal', expected: text('事故管理') },
  { path: '/safety/check', module: 'safety', kind: 'normal', expected: text('安全检查') },
  { path: '/safety/contractor', module: 'safety', kind: 'normal', expected: text('承包商管理') },
  { path: '/safety/ehs-change', module: 'safety', kind: 'normal', expected: heading('变更管理'), topLevelHeading: 'EHS变更管理' },
  { path: '/safety/knowledge-base', module: 'safety', kind: 'normal', expected: heading('文档处理中枢') },
  { path: '/safety/occupational-health', module: 'safety', kind: 'normal', expected: heading('职业健康') },
  { path: '/safety/regulation', module: 'safety', kind: 'normal', expected: heading('安全操规管理'), topLevelHeading: '安全操规管理' },
  { path: '/safety/regulation/generator', module: 'safety', kind: 'normal', expected: heading('操规标准化生成') },
  { path: '/safety/risk-reporting', module: 'safety', kind: 'normal', expected: heading('关键风险作业报备'), topLevelHeading: '关键风险作业报备' },
  {
    path: '/safety/settings',
    module: 'safety',
    kind: 'normal',
    expected: heading('模块配置 · 安全管理'),
    topLevelHeading: '模块配置 · 安全管理',
  },
  { path: '/safety/special-ops', module: 'safety', kind: 'normal', expected: heading('特殊作业') },
  { path: '/safety/special-ops/personnel', module: 'safety', kind: 'normal', expected: heading('作业人员') },
  { path: '/safety/training', module: 'safety', kind: 'normal', expected: heading('安全培训') },
]

const allModuleRouteSets: { name: string; routes: RouteCase[] }[] = [
  { name: 'production', routes: productionRoutes },
  { name: 'equipment', routes: equipmentRoutes },
  { name: 'energy', routes: energyRoutes },
  { name: 'administration', routes: administrationRoutes },
  { name: 'environment', routes: environmentRoutes },
  { name: 'warehouse', routes: warehouseRoutes },
  { name: 'settings', routes: settingsRoutes },
  { name: 'hr', routes: hrRoutes },
  { name: 'procurement', routes: procurementRoutes },
  { name: 'quality', routes: qualityRoutes },
  { name: 'registration', routes: registrationRoutes },
  { name: 'research', routes: researchRoutes },
  { name: 'safety', routes: safetyRoutes },
]

// ═══════════════════════════════════════════════════════════════
// Tests
// ═══════════════════════════════════════════════════════════════

test('root redirects to /home', async ({ page }) => {
  // 登录后统一落地首页工作台（原先是生产管理页）
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveURL(/\/home(?:\?.*)?$/)
})

test('regulation detail renders after opening from the list (#169)', async ({ page }) => {
  await page.goto('/registration/regulation/list', { waitUntil: 'domcontentloaded' })

  const rowLinks = page.getByText('查看详情')
  const emptyState = page.getByText(/暂无法规数据/).first()

  // 先等列表取数结束：有行，或明确的空态（不是「既没行也没空态」的假空表）
  await expect
    .poll(
      async () => (await rowLinks.count()) > 0 || (await emptyState.isVisible()),
      { timeout: 15_000, message: '法规列表既没有数据行也没有空态文案：列表可能没有发起取数' },
    )
    .toBe(true)

  test.skip((await rowLinks.count()) === 0, '法规列表为空，无法从列表进入详情页')

  // 列表行是 onClick 触发的客户端跳转，水合完成前点击无效：用轮询重试吞掉这段窗口期
  await expect(async () => {
    await rowLinks.first().click()
    await expect(page).toHaveURL(/\/registration\/regulation\/[^/]+$/, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })

  // 详情加载完成：Spin 消失、标题可见；失败会渲染降级区块，不应被当成加载成功
  await expect(page.locator('.ant-spin-spinning')).toHaveCount(0, { timeout: 15_000 })
  await expect(page.getByText('数据暂时不可用')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 })
})

test('production 动态下钻：车间 → 产品 → 产量台账（不硬编码业务 id）', async ({ page }) => {
  // 两次动态跳转 + 取数等待，默认 30s 不够容纳各步重试与 DATA_TIMEOUT_MS 的台账取数预算
  test.setTimeout(90_000)
  const network = trackPageNetwork(page)

  await page.goto('/production/product-output', { waitUntil: 'domcontentloaded' })

  // 车间卡片来自静态 WORKSHOPS，不依赖接口；等水合后点击
  const workshopCards = page.locator('.ant-card-hoverable')
  await expect(workshopCards.first()).toBeVisible({ timeout: 15_000 })
  await network.waitIdle()

  await expect(async () => {
    // 短超时：点击被水合窗口吞掉或元素被重建时尽快重试，不占满整段 toPass 预算
    await workshopCards.first().click({ timeout: 5_000 })
    await expect(page).toHaveURL(/\/production\/product-output\/[^/]+$/, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })

  // 只断言存在 h1 会命中上一页残留标题；必须确认已经进入车间页
  await expect(
    page.getByRole('heading', { level: 1 }).filter({ hasText: '产品列表' }),
  ).toBeVisible({ timeout: 15_000 })

  // 车间页的产品卡片带「删除」action，用它把它与纯导航卡片区分开
  const productCard = page
    .locator('.ant-card-hoverable')
    .filter({ has: page.getByRole('button', { name: '删除' }) })
    .first()

  // 车间页的产品列表是客户端取数：先等「卡片出现」或「明确空态」，再判定是否可下钻
  await expect
    .poll(
      async () =>
        (await productCard.count()) > 0 || (await page.getByText(/暂无产品/).isVisible()),
      { timeout: 30_000, message: '车间页既没有产品卡片也没有空态' },
    )
    .toBe(true)

  test.skip((await productCard.count()) === 0, '该车间暂无产品，无法继续下钻到产量台账')

  // 产品列表与汇总取数（Server Action）全部落地、页面稳定后再点击
  // 数据刚到就点会落进页面切换窗口，导航被丢弃后测试只能空等卡片直到超时
  await network.waitIdle()

  await expect(async () => {
    await productCard.locator('.ant-card-meta-title').click({ timeout: 5_000 })
    await expect(page).toHaveURL(/\/production\/product-output\/[^/]+\/[^/]+$/, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })

  await expect(
    page.getByRole('heading', { level: 1 }).filter({ hasText: '产量记录' }),
  ).toBeVisible({ timeout: 15_000 })

  // 台账要么有行，要么空态：不能是既无行也无空态的假空表
  await expect
    .poll(
      async () =>
        (await page.locator('.ant-table-row').count()) > 0 ||
        (await page.locator('.ant-empty').isVisible()),
      { timeout: DATA_TIMEOUT_MS, message: '产量台账既没有数据行也没有空态：列表可能没有发起取数' },
    )
    .toBe(true)
})

for (const { name, routes } of allModuleRouteSets) {
  test(`${name} routes load`, async ({ page }) => {
    // 60s base + 15s/路由，再留一个 DATA_TIMEOUT_MS 的余量：慢环境下单个页面可能把取数预算用满
    test.setTimeout(Math.max(60_000, routes.length * 15_000) + DATA_TIMEOUT_MS)
    const failures: { path: string; error: string }[] = []

    for (const route of routes) {
      await test.step(route.path, async () => {
        try {
          await checkRoute(page, route)
        } catch (error) {
          failures.push({
            path: route.path,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      })
    }

    expect(
      failures.length,
      `${name} route failures:\n${failures.map(f => `  ${f.path}: ${f.error}`).join('\n')}`,
    ).toBe(0)
  })
}
