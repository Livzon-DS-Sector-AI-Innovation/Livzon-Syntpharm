# ADR-0015：全路由强制登录、禁止 allowlist 机制、以派生路由表测试强制执行

- **状态**：已接受（Accepted）
- **日期**：2026-12-23
- **关联议题**：#105（#143–#150）

## 背景

系统的书面规范长期承诺「每个业务 API 都要求登录」，但路由普查揭示实际状态与承诺严重漂移：

- 曾有 **298 条** 路由仅解析调用者身份而不强制登录（其中 **149 条** 为写路由，涉及请购单创建、仓库与设备配置写入、QC 记录、注册台账与申报资料撰写等）；
- 曾有 **约 23 条** 路由完全没有任何身份解析（含 `module-info`、系统模块列表、配置读写、集成控制端点，以及一个不验证任何凭据即可由任意匿名调用者将员工状态翻转为「在职」的飞书审批回调）；
- 仓库内唯一守卫鉴权的测试是一份手写的 20 条路由清单（位于 `tests/modules/quality/test_static_data_api.py`）与几条 Phase 1 时期仍放行 200 的访问测试：手写清单只覆盖写下那天已存在的路由，后续新增任意未设防路由都不会触发任何失败；
- 多处前端服务端调用绕过 `lib/api/server/base.ts` 的 `apiFetch` / `apiFetchRaw` 直接调用裸 `fetch()`，在后端全面强制登录后会静默丢失登录凭据。

## 决策

建立「一条规则、一套零手工清单的证明机制」：

1. **全路由强制登录**：应用挂载的每一条 HTTP 路由都必须强制登录（依赖链到达 `app.platform.identity.deps.require_current_user`，即注入 `RequiredUser` 或经由 `require_permission(...)` 等依赖），未登录一律返回 `401`。
2. **禁用 `OptionalUser` / `CurrentUser` 路由注解**：不再从 `app.core.deps` 与 `app.platform.identity.deps` 导出 `OptionalUser` 和 `CurrentUser`，彻底消除「只解析身份但不强制登录」的灰色地带；仅保留底层原语 `get_current_user` 供 `require_current_user` 复用及集成测试覆写。
3. **不引入可扩张的 allowlist / 路由装饰器机制**：明确否决 router 级免登录装饰器或集中白名单配置。允许无用户 token 的豁免集仅限物理上无法携带用户 token 的三类端点（健康探针、登录流程本身、以及改用 HMAC-SHA256 签名与 Verification Token 校验的飞书审批回调），直接写死在派生测试中、每条附一行理由，并在每次 CI 运行时自证该路由仍存在于挂载表且匹配声明类别——既不会悄悄扩张，也不会随路由下线而腐化。
4. **以派生路由表测试作为唯一真实来源**：`backend/tests/integration/test_route_auth_coverage.py` 在运行时直接遍历 FastAPI 应用自身挂载的全部路由（兼容顶层 `APIRoute` 与嵌套 `_IncludedRouter.effective_route_contexts()`）：
   - 静态校验每条非豁免路由的依赖图到达 `require_current_user` 且无仅挂 `get_current_user` 的路由；
   - 使用既有 `anonymous_client`（仅覆写 `get_current_user -> None` 与 `get_db`，无网络、无真实 token、无生产测试钩子）向每条非豁免路由发送真实无 token 请求，要求在参数校验前返回 `401`；
   - 任何新增未设防路由会立即让 CI 失败并在报错信息中点名该路由的 `METHOD /path` 与处理函数。
5. **删除手写路由鉴权清单并统一服务端转发**：删除静态数据测试中的手写 `UNAUTHENTICATED_ROUTES` 与过时的 Phase 1 访问测试；前端全部服务端调用统一经 `apiFetch` / `apiFetchRaw` 转发认证头。

## 否决的备选方案

- **维护一份全局「公开路由 allowlist / `@public` 装饰器」**：多数项目习惯采用此模式，但恰恰容易演变为随手加一行的绕过通道，且缺乏类别约束与腐化检测；本仓库物理上无用户 token 的路由极少且高度稳定（健康检查 ×3、登录流程 ×7、飞书签名回调 ×1），写死在测试文件并由代码评审把关的阻力与安全性远优于可配置 allowlist。
- **继续扩充手写路由测试清单**：手写清单天然落后于路由增长，无法证明「未列出的路由也受保护」。
- **仅靠中间件拦截而放任路由不声明 `RequiredUser`**：会使端点签名与实际行为脱节，也无法在单元测试/路由自检层面一眼识别依赖关系；双层校验（依赖链 + 真实匿名 401 探针）保证契约与运行时行为一致。

## 影响与约束

- **不改变业务模块响应契约**：鉴权依赖收口不改动各业务模块响应 schema（平台层 `/api/v1/system/modules` 同步补齐标准响应信封 `BusinessModuleListResponse` 并经脚本重生成 OpenAPI 与前端类型），由 CI 类型同步检查守护。
- **范围边界**：本决策仅覆盖 HTTP 挂载路由的认证（登录态）；登录后的细粒度授权归属权限体系；未挂载的遗留路由、WebSocket 与 ASGI 挂载（`/uploads`、`/mcp`）不在本决策约束范围内。
- **文档同步**：`backend/AGENTS.md`「认证与权限」、`backend/docs/development-guide.md`「认证与权限使用」及 `GLOSSARY.md` 与本 ADR 保持一致。
