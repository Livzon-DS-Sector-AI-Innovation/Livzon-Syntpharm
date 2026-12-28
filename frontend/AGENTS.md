# 前端规范 — Next.js / TypeScript

适用于 `frontend/` 下的所有改动。全仓库红线、完成标准、受保护文件（含 `src/proxy.ts`、`src/components/common/`）见根目录 `AGENTS.md`，本文件不重复。

原料药厂管理系统前端，Next.js 16 App Router，TypeScript。后端为独立的 Python FastAPI 服务。

UI 和组件样式必须遵守 [frontend/DESIGN.md](DESIGN.md)。使用 antd 组件时，用 Context7 查询最新参数文档。

## 技术栈

- **Next.js 16** + React 19 + TypeScript + Tailwind CSS
- **组件库**：Ant Design V6（antd）
- **客户端状态**：Zustand（`stores/` 目录）
- **服务端数据**：Server Component 通过 `lib/api/server/` 获取数据
- **客户端数据**：React Query（`@tanstack/react-query`）
- **表单**：Ant Design Form（默认）
- **数据边界校验**：Zod（选择性使用）

## 表单与数据校验

### 表单系统

前端表单默认使用 **Ant Design Form**。使用 `Form.Item` 的 `rules` 属性进行简单的 UI 校验和用户反馈。

**禁止**：在没有明确理由的情况下，将现有的 Ant Design Form 迁移到 React Hook Form 或 Zod。

### Zod 的使用场景

Zod 仅用于**数据边界**的运行时校验，不用于普通表单。适用场景：

1. **Server Actions 的复杂输入**：当 Server Action 接收复杂、嵌套或不可信的输入时
2. **Excel/CSV 文件导入**：解析用户上传的文件时，校验数据结构
3. **LLM 结构化输出**：解析 LLM 返回的 JSON 数据时
4. **环境变量校验**：应用启动时校验关键环境变量
5. **复杂的数据转换**：跨系统数据转换前的校验

**不适用**：普通的表单字段校验（用 Ant Design Form rules）、简单的 API 响应处理（用 TypeScript 类型）。

后端 FastAPI/Pydantic 校验仍然是 API 输入的最终来源。

## 目录结构

```
frontend/src/
├── app/(dashboard)/<模块>/   # 路由页面（Server Component，只做数据获取和布局）
├── components/<模块>/        # 该模块所有 UI 组件
├── components/common/        # 跨模块共享组件（BoundaryResult、DataUnavailable 等）
├── components/ui/            # 设计系统基础组件（PageHeader、DataTable、StatCard 等，无业务逻辑）
├── components/shared/        # 历史约定路径，当前仓库不存在；新增公共组件放 common/
├── actions/<模块>.ts         # 该模块所有写操作（Server Actions）
├── stores/<模块>.ts          # 该模块客户端状态
├── types/<模块>.ts           # 该模块 TypeScript 类型
├── lib/                      # 基础设施（只允许修改自己负责模块的部分）
│   └── api/
│       ├── client/           # 浏览器只读 API（GET/list/search/detail）
│       └── server/           # 服务器端 API（Server Component / Server Action）
└── proxy.ts                  # API 代理（禁止修改）
```

## Server Component 与 Client Component

`page.tsx` 默认是 Server Component，**不加** `'use client'`。

**规则**：
- 使用了 React Hooks、浏览器 API、事件处理器、Zustand store 或直接使用 antd 组件 → 必须加 `'use client'`
- 页面只是导入并渲染 Client Component → 不需要 `'use client'`
- 导出 `generateMetadata`，或 `async function` 只获取数据后传给 Client 组件 → 不需要 `'use client'`
- Client 组件放在 `components/<模块>/` 里，`page.tsx` 只负责获取数据然后传给 Client 组件

详见 [examples/server-component-pattern.md](../examples/server-component-pattern.md)。

**Barrel 文件规则**：`components/<模块>/index.ts` 导出的组件如果使用了 Zustand store 或 React Context，barrel 文件**必须**加 `'use client'`。原因：Next.js 构建时会在服务端评估所有导入，如果 barrel 文件导出的组件使用了 `createContext()`（如 zustand 的 `create()`），服务端无法执行，导致构建失败：`TypeError: createContext is not a function`。最佳实践：所有 barrel 文件统一加 `'use client'`。

### 动态渲染

Server Component 页面如果通过 `actions/` 获取运行时数据（调用后端 API），**必须**在页面顶部添加：

```typescript
export const dynamic = 'force-dynamic'
```

原因：Next.js 默认尝试静态预渲染 Server Component，但后端 API 在构建时不可用，会导致构建失败或返回过期数据。只有纯静态页面（不调用后端 API）才不需要此配置。

## 写操作必须用 Server Actions

所有 POST/PUT/DELETE 操作写在 `actions/` 目录。**禁止**在 Client 组件里直接 fetch 写接口。

**例外：** 需要流式响应（SSE/ReadableStream）或上传进度追踪时，允许在 `lib/api/client/` 中使用直接 fetch。

**CI 强制：** 该规则由前端 CI 检查（`frontend/scripts/check-client-api-readonly.mjs`）在 `frontend-lint` 门禁中强制执行——只读目录 `src/lib/api/client/` 内禁止出现 HTTP 写动词（`POST`/`PUT`/`PATCH`/`DELETE`）字面量；仅符合上述明文例外的辅助函数允许按文件与函数名显式登记在脚本白名单中，新增条目须经代码审查，且失效或已迁移的过期条目会触发 CI 报错要求清理。

原因：Server Actions 自动处理 CSRF、revalidation 和错误边界，客户端 fetch 写操作会绕过这些安全机制。

**边界**：`revalidatePath` 只让 Server Component 重新取数，不会让客户端 React Query 缓存失效。列表页的新增/编辑/删除成功后，必须在客户端调用 `invalidateQueries`（见「React Hooks 与 React Compiler」第 6 条）。

**`'use server'` 类型定义**：不要定义并导出类型（`export type` / `export interface`），类型集中到 `types/<模块>.ts`；禁止 `export type { ... }` 再导出。例外：仅在本 action 文件内使用、且未在 `types/` 重复定义的 interface 可以保留。

详见 [examples/server-actions.md](../examples/server-actions.md)。

## 模块边界

**禁止**跨模块直接 import 组件内部文件。如果需要用其他模块的东西，只能从该模块的 `index.ts` 导入：

```typescript
✗ import { BatchForm } from '@/components/production/BatchForm'
✓ import { BatchTable } from '@/components/production'
```

## 公共组件与共享 Hook

跨模块共享组件统一放在 `components/common/`，共享 Hook 放在 `hooks/`。以下场景**必须**复用现有公共实现，禁止在业务模块内重复造轮子（新增或修改 `components/common/` 需先获批准，见根目录 `AGENTS.md`「禁止修改的文件」）：

| 场景 | 必须使用 | 导入路径 | 禁止 |
|---|---|---|---|
| 展示人名（表格、详情、列表、卡片、审批记录） | `UserLabel`（纯头像用 `UserAvatar`） | `@/components/common/UserAvatar` | 裸渲染纯文本人名；自拼 antd `<Avatar>` 或手写首字色块 |
| 选人（单选 / 多选） | `PersonSelect` / `PersonMultiSelect` | `@/components/common/PersonSelect` | 全量 `options={userOptions}` 下拉；使用已废弃的 `RemoteUserSelect` |
| 选部门 | `DepartmentTreeSelect` | `@/components/common/DepartmentTreeSelect` | 自写部门 `Select`；Client 组件直连部门接口 |
| 页内数据区块取数失败降级 | `DataUnavailable` | `@/components/common/DataUnavailable` | `catch` 里只弹 toast 并置空列表（把故障伪装成空表） |
| 整页边界（401/403/404/500/维护中） | `BoundaryResult` | `@/components/common/BoundaryResult` | 各页面自写不同的错误页或无下一步按钮 |
| RSC 服务端数据边界（含 `RetryRefreshButton`） | `PageBoundary` | `@/components/common/PageBoundary` | 服务端取数失败直接抛白屏或绕过统一降级 |
| 表单 / 卡片行内错误提示 | `ErrorAlert` | `@/components/common/ErrorAlert` | 自拼错误横幅、忽略 `normalizeError` 与 traceId |
| 客户端列表写后刷新 | `useListRefresh` | `@/hooks/useListRefresh` | 只调 `router.refresh()` / `revalidatePath` 或全局 `invalidateQueries()` |
| 异步任务轮询 | `usePollingJob` | `@/hooks/usePollingJob` | 在组件内手写 `setInterval` / `useEffect` 轮询 |
| 客户端权限判断 | `usePermission` | `@/hooks/usePermission` | `loading` 为 `true` 时渲染受控按钮导致闪烁 |
| 列表筛选条件回链 URL（S4 起） | `useUrlFilterState` | `@/hooks/useUrlFilterState` | 页面自拼 `useSearchParams` + `router.replace`；筛选值再存一份独立 `useState` 导致地址栏与界面不一致 |

后续每新增一个要求全站复用的公共组件或 Hook，必须同步在本表登记一行。

### 人员展示（人名左侧必须带头像）

- 所有展示系统用户或员工姓名的位置（表格列、详情页、列表项、卡片、审批与流转记录、下拉选项），**必须**在人名左侧显示头像，统一使用 `UserLabel`（纯头像用 `UserAvatar`）
- 头像地址优先传 `avatar_thumb`，其次 `avatar_url`；接口未返回或为空时仍传 `name`，组件自动用确定性色块 + 姓名首字兜底，**不得**因缺少头像 URL 退回纯文本人名
- **禁止**裸渲染纯文本人名、禁止自己拼 antd `<Avatar>` 或手写随机背景色 / 首字逻辑

### 人员与部门选择

**人员**统一使用 `components/common/PersonSelect.tsx`（数据源：`identity.users` 启用账号，接口 `identity/users/lookup`，返回值：`identity.users.id`）；**部门**统一使用 `components/common/DepartmentTreeSelect.tsx`（数据源：HR 组织树 `/api/v1/hr/directory/departments`，返回值：`hr.departments.id`）。

**禁止**：

- 再写页面级 `options={userOptions}` 的全量人员 `Select`
- 在 Client 组件里自己 `fetch` 人员 / 部门接口（人员走 `PersonSelect`；部门走 `lib/api/client/hr.ts` 的 `fetchDirectoryDepartments`）
- 在页面里自己拼 `identity.users` / `hr.employees` 的全量下拉，或在 Client 组件直连人员表；人员选择必须走 `PersonSelect`（内部已封装系统用户名单的搜索与分页）
- 新代码继续导入已废弃的 `components/common/RemoteUserSelect.tsx`

**必须**：

- 人员值只存 UUID（单选 `string`，多选 `string[]`），姓名 / 头像通过 `label` / `labels` 快照回显，保证未展开下拉时不显示 UUID
- 部门值存 `hr.departments.id`；权限数据范围使用的部门编码单独取 `code`
- 历史表以**部门名称**为业务键的字段（安全台账、质量偏差、部门联系人等）使用 `DepartmentTreeSelect valueField="name"`：UI 走组织树，写回值仍是部门名；树中缺失的历史部门名原样保留，不做迁移、不强制清空
- 多选场景使用 `PersonMultiSelect`

组件交互细节与代码示例详见 [examples/person-department-select.md](../examples/person-department-select.md)。

## 命名规范

- 组件文件：PascalCase（`BatchTable.tsx`）
- 非组件文件：camelCase（`useBatch.ts`、`batchApi.ts`）
- 类型名：PascalCase（`BatchStatus`、`CreateBatchInput`）
- Server Action 函数：动词开头（`createBatch`、`updateBatch`、`submitApproval`）
- API 请求函数：以 `fetch` 开头（`fetchBatches`、`fetchBatchById`）

## 新增页面的步骤

1. 在 `app/(dashboard)/<模块>/` 下新建目录和 `page.tsx`
   - 每个 `page.tsx` 必须有独立语义化标题，且**只能由 `PageHeader` 渲染**（内部已是真 `<h1>`，见 `frontend/DESIGN.md` §9.1）；禁止自写 `<h1>` 或 `Typography.Title`，不得用 `<Card title="...">` 替代；标题文本与 E2E heading 断言一致
2. `page.tsx` 里 fetch 数据，传给 `components/<模块>/` 里的组件
3. 组件写在 `components/<模块>/` 里，需要交互的加 `'use client'`
4. 如果有写操作，写在 `actions/<模块>.ts` 里
5. 类型定义更新到 `types/<模块>.ts`
6. 新增的对外组件记得在 `components/<模块>/index.ts` 里导出

## API 调用架构

### 路由转发

客户端代码使用相对路径 `/api/v1/...`，由 `src/proxy.ts` 转发到后端。服务器端代码使用 `API_BASE_URL` 环境变量。

**禁止**：硬编码后端地址、暴露后端端口、使用 `NEXT_PUBLIC_API_BASE_URL`、硬编码绝对文件路径或固定地址。

### proxy.ts 规则

`src/proxy.ts` 是 Next.js 请求中间层，仅负责 API 转发、流式响应处理和轻量登录状态判断。当前项目使用 Turbopack，因此不使用 `next.config.js` 的 `rewrites()`，而通过 `proxy.ts` 转发 `/api/v1/*`。

**允许：**
- 将 `/api/v1/*` 转发到后端
- 透传 HTTP method、body、headers 和 cookies
- 保持流式响应和 SSE 行为
- 仅判断 session cookie 或 token 是否存在
- 将明显未登录的页面请求重定向到 `/login`
- 通过 `matcher` 排除公开路由和静态资源

**禁止：**
- 调用数据库或 API 验证 token
- 角色、权限或模块访问判断
- 业务规则和模块专属逻辑
- 请求或响应数据转换
- LLM 调用
- 审计日志写入
- 数据库访问
- 将 `proxy.ts` 的检查视为正式授权结果

真实身份验证、权限判断、业务规则、审计和数据访问必须由 FastAPI 后端执行。Server Actions 可以调用后端，但不能替代后端授权。

### 新增 API 调用

1. **客户端调用**：在 `lib/api/client/<模块>.ts` 中使用相对路径 `/api/v1/...`
2. **服务器端调用**：在 `lib/api/server/<模块>.ts` 中通过 `base.ts` 的 `apiFetch` / `apiFetchRaw` 访问后端（内部使用 `API_BASE_URL`）
3. **写操作**：在 `actions/<模块>.ts` 中调用 `lib/api/server/` 的函数，不要直接 fetch

## 类型系统

### API 类型来源

所有 API 相关的类型（请求参数、响应数据）**必须**从 `@/types/generated/schema` 导入。**禁止**手写 API 类型。原因：OpenAPI spec 是前后端契约的唯一来源，手写类型会与后端漂移。


**禁止**：手写 API 响应类型、手写 API 请求类型、在 API 调用中使用手写类型。

**判断标准**：如果类型用在 `fetch()`、`apiGet()`、`apiPost()`、`apiFetch()` 或任何 API 调用中，就是 API 契约类型，必须使用生成类型。UI 类型（表单状态、组件 props、本地状态）可以手写。

> [已审批澄清 · 见 `docs/adr/0014-frontend-api-type-alias-layer.md`] 在 `frontend/src/types/` 中以一行类型别名（`export type X = components['schemas']['Y']` 或 `operations[...]`）绑定生成类型属于合规用法；同时用于 API 传输与 UI 状态的混合类型一律计为 API 契约类型，禁止手写。

### API 调用层级

```
frontend/src/types/generated/     ← 自动生成，禁止编辑
frontend/src/lib/api/client/*.ts     ← 浏览器 GET/list/search/detail，使用 /api/v1/...
frontend/src/lib/api/server/*.ts     ← Server Component / Server Action 使用，经 base.ts 的 apiFetch（内部 API_BASE_URL）
frontend/src/actions/*.ts         ← Server Actions，调用 lib/api
```

这防止了服务端代码被意外导入到客户端组件中。

- **GET / list / search / detail**：浏览器调用放在 `src/lib/api/client/`，服务器调用放在 `src/lib/api/server/`
- **create / update / delete / upload**：必须通过 Server Actions

### 服务器端 apiFetch 一致性

- 服务器端 API 调用必须通过 `lib/api/server/base.ts` 的 `apiFetch` / `apiFetchRaw`。`apiFetch` 返回完整信封 `{code, data, message, meta}`；取 `data` 用 `unwrapResponse()` 或 `apiFetchData()`，禁止在调用点临时访问 `.data`。
- `getApiBaseUrl()` 只在 `base.ts` 定义，禁止在其他文件重复实现；禁止在其他文件自定义名为 `apiFetch` 的实现。
- `safeApiFetch`（不抛异常，错误作为返回值）和 `apiFetchPaginated`（分页）是 `base.ts` 的正式导出。
- 例外：文件上传可用 `uploadFetch`（`apiFetch` 已识别 `FormData` 并跳过 `Content-Type`，需要自定义超时/进度时仍可用）；流式响应用 `apiFetchRaw` 或原始 fetch；`loginApi` 可用原始 fetch（登录前无 token，需区分 HTTP 状态与业务错误）。

### 类型检查

后端 API 变化后，前端必须重新生成类型：`cd ../backend && uv run python scripts/ci/export_openapi.py` 然后 `cd ../frontend && pnpm generate:api`。CI 会检查类型同步。

### 跨项目 CI

- `bash scripts/ci.sh openapi` — 后端导出 OpenAPI → 前端生成类型 → 检查漂移
- `bash scripts/ci.sh e2e` — 启动 PostgreSQL + 后端 + 前端 → 运行 Playwright → 清理

## React Hooks 与 React Compiler

React Compiler 已启用（`reactCompiler: true`），编写代码时必须遵循以下规则以确保编译器能够正确优化：

1. **数据获取**: 使用 React Query，禁止 useEffect + setState
2. **派生状态**: 使用 useMemo，禁止 useEffect + setState
3. **useEffect 依赖**: 必须完整，禁止省略或抑制
4. **不可变状态**: 禁止直接修改，使用展开运算符
5. **依赖稳定化**: 使用 useCallback/useRef
6. **写后失效**: 客户端列表（useQuery/useQueries）在新增、编辑、删除成功后必须失效对应 queryKey（统一走 `hooks/useListRefresh.ts`，key 登记在 `lib/query/keys.ts`）。`router.refresh()` 只重跑 Server Component，`revalidatePath` 也只影响 RSC，二者都不会刷新客户端缓存；只写这两个调用属于未完成。

详细示例和说明参见 [`examples/react-hooks-pattern.md`](../examples/react-hooks-pattern.md)。

## 前端测试（数据接线测试）

> 本节涉及受保护治理文档更新，需架构负责人审批（决策依据见 `docs/adr/0013-frontend-data-wiring-tests.md`）。

前端使用 **Vitest 3 + jsdom + React Testing Library + MSW** 运行数据接线测试，校验页面数据通路（接口路径、query 参数、API Response Envelope 解包与用户可见渲染结果）。React Compiler 不进入测试管线。

### 覆盖规则

- **每个新增或变更的渲染路径取数页面**必须同步提供数据接线测试。
- **无取数页面**（静态壳、重定向页、登录页等渲染路径不触发数据请求的页面）按定义排除，不维护例外清单，也不为其编写空洞测试。
- 测试文件按模块组织在 `frontend/tests/modules/<模块>/`（镜像 `backend/tests/modules/<模块>/`）。

### 唯一 Mock 接缝（MSW-only）

- **唯一网络 Mock 接缝**：使用 MSW（`tests/mocks/server.ts`）拦截全局 `fetch`，未命中请求按 `onUnhandledRequest: 'error'` 直接失败。
- **禁止** `vi.mock` 自有 API 模块（`@/lib/api/*`）或 Server Actions 模块（`@/actions/*`）；模块级 mock 无法捕获接口路径写错、query 参数被忽略或信封解包回归。
- MSW handler 按模块归属在 `tests/mocks/handlers/<模块>.ts`，**必须**基于 `@/types/generated/schema`（Generated Types）类型化并构造完整的 API Response Envelope（`{ code, message, data, meta? }`），确保后端契约变更时测试随之失败。

### 双入口与断言纪律

- **客户端路径（Render Entry）**：通过 `tests/utils/render.tsx` 的 `renderWithProviders` 渲染页面或客户端组件，同时断言发出的 HTTP 请求（URL、query 参数）与用户可见渲染结果（数据行、合计、空态、错误态）。
- **服务端 / 薄服务端路径（Function Entry + 子组件 Render Entry）**：不引入实验性 RSC 渲染；通过直接调用 `lib/api/server/*` 或只读 Server Action 断言请求形状与信封解包，受委托取数的子组件另附 Render Entry 测试。
- **断言纪律**：只断言外部行为（离开页面的 HTTP 请求与用户可见 DOM），不断言组件内部状态或自有模块内部调用。

### 运行方式

```bash
cd frontend && bash scripts/ci.sh test   # 与 CI frontend-test 门禁完全一致
```

