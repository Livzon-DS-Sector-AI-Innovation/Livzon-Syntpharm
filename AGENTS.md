# AI 编程规范（总入口）

本仓库的 AI 编码规范分三层，违反会导致代码被拒绝：

| 文件 | 适用范围 |
|---|---|
| `AGENTS.md`（本文件） | 全仓库：红线、仓库组织、完成标准、受保护文件 |
| `backend/AGENTS.md` | `backend/` 下所有改动（Python / FastAPI） |
| `frontend/AGENTS.md` | `frontend/` 下所有改动（Next.js / TypeScript） |

## 0. 动手前必读

- 修改 `backend/` 下的任何文件前，**必须先完整阅读 `backend/AGENTS.md`**
- 修改 `frontend/` 下的任何文件前，**必须先完整阅读 `frontend/AGENTS.md`**
- 同时改前后端、或改动 API 契约（OpenAPI）时，两份都要读
- 部分工具不会自动加载子目录规则文件，以上要求不依赖工具是否自动加载
- 规则冲突时优先级：本文件 > 子目录 `AGENTS.md` > `docs/adr/` > 已有代码先例；仍不确定时先问，不要猜

## 1. 架构原则

本项目采用**模块化单体架构**，不是微服务。禁止引入微服务、消息队列或其他复杂架构。 原因：当前团队规模和业务复杂度不需要微服务，模块化单体更易维护、部署和调试。

## 2. 仓库通用规则

- 禁止硬编码绝对文件路径（使用配置、环境变量或相对路径）
- 禁止在 URL 中硬编码 `localhost` / `127.0.0.1`（使用环境变量）
- 禁止在日志或异常中输出 API key、token、密码等敏感信息
- 禁止提交 `.env` 文件 — 仅提交 `.env.example` 模板
- 前后端之间的交叉引用必须通过公共契约（OpenAPI spec）

**例外情况**：
- Docker 服务发现名称（如 `http://backend:8000`、`redis://erp-redis:6379`）不是硬编码 URL，而是 Docker 内部网络的服务名，仅在容器网络中有效
- CI/测试环境可以使用虚拟凭据（如 `POSTGRES_PASSWORD: postgres`），但这些文件不得用于生产环境

## 3. 仓库组织

### 测试
- 测试文件放在 `backend/tests/modules/<module>/`
- 测试 fixture（样本文件、测试数据）放在 `backend/tests/fixtures/`
- 单元测试放在 `backend/tests/unit/`，集成测试放在 `backend/tests/integration/`

### 脚本 (`backend/scripts/`)
按用途组织：

| 目录 | 用途 |
|---|---|
| `scripts/ci/` | CI 编排、spec 生成、迁移检查 |
| `scripts/seed/` | 数据库种子数据与模块设置 |
| `scripts/migration/` | 一次性数据迁移与回填 |
| `scripts/sync/` | 飞书同步与多维表格检查 |
| `scripts/import/` | Excel/CSV 数据导入脚本 |
| `scripts/test/` | 测试辅助与调试脚本 |
| `scripts/regulatory_poc/` | 法规追踪概念验证 |

### 第三方代码
- 第三方库放在 `backend/vendor/`
- 禁止将外部仓库直接克隆到 `backend/` 根目录
- `backend/edbo_service/` 是 EDBO+ 封装服务
- `backend/vendor/edboplus-main/` 是 EDBO+ 库

### 文档
- 后端文档放在 `backend/docs/`
- 培训模板放在 `backend/docs/training/`
- 禁止将 `.docx`、`.xlsx` 或 PDF 文件放在 `backend/` 根目录

## 4. 完成标准（交付前必须实跑）

| 改动范围 | 必须运行（与 CI 一致） |
|---|---|
| 后端代码 | `cd backend && bash scripts/ci/ci.sh lint && bash scripts/ci/ci.sh typecheck`，并运行受影响模块测试 `uv run pytest tests/modules/<module>/` |
| 后端 Model / 迁移 | 同一提交内包含迁移；`cd backend && bash scripts/ci/ci.sh migration-scope` |
| 后端权限相关 | `cd backend && bash scripts/ci/ci.sh permissions` |
| 后端 API 契约（路由、schema） | `bash scripts/ci.sh openapi`（导出 OpenAPI → 生成前端类型 → 检查漂移） |
| 前端代码 | `cd frontend && bash scripts/ci.sh lint && bash scripts/ci.sh typecheck` |
| 页面流程 | 视影响范围运行 `bash scripts/ci.sh e2e` |

- 测试要覆盖本次改动的行为，全量通过不等于本次改动正确
- 某项无法运行（缺数据库、缺依赖等）时，必须说明哪项没跑、原因是什么，不得声称已通过

## 5. 规则引用方式

在代码注释、ADR、PR 描述中引用本规范时，写「文件 + 章节名」，如 `backend/AGENTS.md`「异步任务」。**禁止**引用行号（如 `AGENTS.md:308`），行号会随文档修改而失效。

## 6. 禁止修改的文件

以下文件修改前**必须**获得批准（影响所有开发者和部署流程）：

**架构文件**（只有架构负责人可以修改）：
- `frontend/src/proxy.ts`
- `frontend/src/components/common/` 下所有文件（跨模块共享组件；历史文档里的 `components/shared/` 已不存在）
- `frontend/src/hooks/usePermission.ts`

**治理文件**（影响 AI 审计和开发规范）：
- `AGENTS.md`
- `docs/ai-audit-plan.md`
- `docs/ai-audit-findings.md`

**部署文件**（影响所有环境）：
- `frontend/Dockerfile`
- `backend/Dockerfile`
- `docker-compose.yml`
- `docker-compose.dev.yml`
- `docker-compose.ci.yml`
- `docker-compose.uat-infra.yml`
- `docker-compose.uat.yml`

修改这些文件前，请：
1. 在 PR 中说明修改原因
2. 验证所有环境（生产、UAT、开发、CI）均能正常工作
3. 确保不破坏现有工作流
- `backend/AGENTS.md`
- `frontend/AGENTS.md`

## 7. Docker 开发环境

前端使用**单文件多阶段构建**（`frontend/Dockerfile`），包含四个阶段：
- **base** — 共享基础：Node 22 Alpine、pnpm 10.33.0、依赖安装
- **dev** — 开发阶段：复制源代码，运行 `pnpm dev`，支持热更新
- **builder** — 生产构建阶段：运行 `pnpm build`
- **runtime** — 生产运行阶段：仅包含 standalone 输出，运行 `node server.js`

五种 docker-compose 配置：
- `docker-compose.yml` — 基础栈：PostgreSQL/Redis/MinIO 与应用服务；生产环境与本地开发共用，无热更新
- `docker-compose.dev.yml` — 覆盖文件：叠加在 `docker-compose.yml` 之上，开启前后端热更新（本地开发用）
- `docker-compose.ci.yml` — CI 环境：CI 流水线专用（E2E 测试、前端构建等），`target: runtime`
- `docker-compose.uat-infra.yml` — UAT 基础设施层：独立 `uat-data/` 数据目录与 `uat-net` 网络
- `docker-compose.uat.yml` — UAT 应用层：必须与 `uat-infra.yml` 一起传入

本地开发（基础设施也跑在本地，与 UAT 数据隔离）：

```bash
bash scripts/dev.sh
```

等价于：

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

完整步骤见 README 的「个人开发启动模式」。

## 8. 协作与领域文档

- **Issue 跟踪**：使用 GitHub Issues，见 `docs/agents/issue-tracker.md`
- **分诊标签**：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`，见 `docs/agents/triage-labels.md`
- **领域文档**：单上下文结构，术语见 `GLOSSARY.md`，架构决策见 `docs/adr/`，用法见 `docs/agents/domain.md`
