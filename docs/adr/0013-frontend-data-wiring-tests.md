# ADR 0013: 前端数据接线测试体系（Vitest 3 + MSW-only 双入口）

## Status

Accepted（2026-12-22）

关联议题：Issue #92（父规格）及子任务 #123–#129。编号顺延预留 `0010–0012` 给配置中心化专项（Issue #239）。

## Context

在引入本体系之前，前端（`frontend/`）没有单元/组件测试运行器，也没有对应 CI 门禁。当页面数据接线断裂——例如接口路径指错、query 参数被忽略、或 API Response Envelope（`{ code, message, data, meta? }`）解包投影出错——页面仍能通过 `tsc --noEmit`、ESLint、Design Gate 与生产构建：静态标题照常渲染，但屏上数据行已与后端脱节。`safety` 模块数据层迁移已暴露这一结构性失效模式。

现有的 Playwright route sweep 侧重真实浏览器渲染与路由级冒烟，运行成本高、需要完整后端与数据库栈，且不验证单页的筛选参数拼装、空态、错误态与细粒度信封投影。我们需要一套轻量、无需 Docker/数据库、可在每个 PR 上毫秒至秒级执行的测试体系，把页面数据接线问题在合入前截住。

## Decision

### 1. 测试运行器与管线隔离

- 采用 **Vitest 3 + jsdom + React Testing Library + `@testing-library/jest-dom`**。
- 测试文件集中放在专用目录树 `frontend/tests/modules/<模块>/`（镜像后端 `backend/tests/modules/<模块>/`），与 `frontend/src/` 分离（不干扰 App Router 路由发现与 `design-gate.mjs` 扫描），同时纳入 `tsconfig.json` 类型检查范围。
- **React Compiler 不进入测试管线**（`vitest.config.ts` 仅挂载 `@vitejs/plugin-react`），保证测试编译快速、行为直观且与编译优化解耦。
- 本地与 CI 共享唯一入口 `bash scripts/ci.sh test`；GitHub Actions 新增 `frontend-test` 门禁任务（Node 22 + pnpm 10.33.0，无 Docker、不改动任何 compose 文件）。

### 2. 唯一网络 Mock 接缝：MSW-only + Generated Types

- **MSW v2（`setupServer`）拦截全局 `fetch` 是唯一允许的网络 mock 接缝**，并开启 `onUnhandledRequest: 'error'`。
- **禁止**对自有 API 模块（`@/lib/api/*`）或 Server Actions（`@/actions/*`）使用 `vi.mock`：模块级 mock 只会验证「调用了自己写的函数」，无法捕获接口路径写错、query 参数遗漏、以及公共信封解包逻辑出错。
- 在测试 setup 中将 `jsdom.url` 与 `process.env.API_BASE_URL` 对齐至同一 origin（`http://localhost:3000`），使客户端相对路径 `/api/v1/...` 与服务端 `${API_BASE_URL}/api/v1/...` 统一汇聚到同一 MSW `fetch` 接缝。
- MSW handler 按模块归属在 `frontend/tests/mocks/handlers/<模块>.ts`，通过 `mockTypedGet` / `mockTypedPost` 绑定 `@/types/generated/schema`（Generated Types）构造真实 API Response Envelope；后端契约变更时，类型化 handler 在 `pnpm typecheck` 阶段即报错，避免测试静默漂移。

### 3. 双入口替代实验性 RSC 渲染

- 不在 jsdom/Vitest 中引入脆弱的实验性 React Server Components 渲染器。
- 两条数据路径采用双入口覆盖：
  - **Render Entry**：客户端页面/组件在 `renderWithProviders`（`QueryClientProvider` + Ant Design `ConfigProvider` + `AppErrorProvider`）中渲染，断言发出的 HTTP URL/query 参数与用户可见 DOM（数据行、合计、空态、错误态）。
  - **Function Entry**：服务端页面与薄服务端页面的服务端取数函数（`lib/api/server/*` 与只读 `actions/*`）直接调用并经由 MSW 拦截，断言请求形状与信封解包；被委托取数的客户端子组件另附 Render Entry 测试。

### 4. 全量补齐与定义排除（不维护例外清单）

- 目标是对全仓所有渲染路径取数页面完成补齐（分 7 批增量推进：`#123` `energy` 引路弹先落地，随后 `#124–#129` 覆盖其余业务模块，每批保持 CI 绿）。
- 边界按「渲染路径是否取数」定义自然界定：静态壳、纯重定向、登录页等无取数页面按定义排除，不维护会随演进而腐化的静态白名单，也不为其编写空洞测试。
- CI 无法自动回答「某新增取数页面是否补了接线测试」，因此同步在 `frontend/AGENTS.md` 写入强制规则并在 `docs/ai-audit-plan.md` 新增第 17 类「前端测试」由 PR 审计兜底。

## Alternatives Considered

1. **使用 `vi.mock('@/lib/api/...')` 做模块级 mock**：实现最省事，但完全绕过了 URL 拼装、`buildQueryString`、`fetchApi`/`apiFetch` 错误处理与 `unwrapResponse`/`unwrapPaginated` 公共解包层，恰恰拦不住引发本议题的数据接线断裂，故否决。
2. **在 Vitest 中模拟完整 Next.js App Router RSC 渲染管线**：对 Next.js 16 内部实现强耦合、升级极易断裂且维护成本高；双入口（Function Entry + 子组件 Render Entry）能穿透同一 `fetch` 接缝验证真实请求与解包，收益更高、复杂度低，故否决 RSC 渲染器方案。
3. **仅靠 Playwright E2E 补齐所有页面断言**：依赖 Docker、PostgreSQL 与后端进程，耗时长且难以稳定构造各类筛选、空态、错误态组合；保留 Playwright 负责端到端与浏览器级冒烟，由 Vitest + MSW 负责高频细粒度数据接线门禁，二者互补。
4. **仅对新页面要求测试、不补齐存量页面**：存量模块（尤其是 `safety`、`hr`、`quality`）仍是持续演进和重构的高频区域，不补齐将导致数据层迁移继续存在静默破坏风险，故选择分批全量补齐。

## Consequences

### Positive
- 接口指错、参数忽略、信封投影错误在 PR 阶段即可被 `frontend-test` 拦截；
- 后端 OpenAPI 契约变动会通过 `Generated Types` 直接打断类型化 MSW handler，杜绝测试漂移；
- 运行器无 Docker 依赖，本地与 CI 统一通过 `bash scripts/ci.sh test` 快速反馈。

### Negative
- 首次引入需新增 Vitest/RTL/MSW 开发依赖并完成全仓存量模块 7 批补齐工作量；
- 当后端部分接口尚未补齐具体 OpenAPI `response_model`（契约返回 `unknown`）时，需待契约清理（Issue #93）落地后逐步收紧对应 handler 的类型约束。
