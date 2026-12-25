# dazah-backend 开发指南

本文档提供详细的开发流程和操作指南。规则和约束请参考 [AGENTS.md](../AGENTS.md)。

## 目录

- [本地开发环境](#本地开发环境)
- [类型检查（Mypy）](#类型检查mypy)
- [认证与权限使用](#认证与权限使用)
- [LLM 调用](#llm-调用)
- [配置管理](#配置管理)
- [文件存储](#文件存储)
- [OCR 服务](#ocr-服务)
- [数据库迁移操作](#数据库迁移操作)
- [错误处理策略](#错误处理策略)

---


## 本地开发环境

本项目采用模块化单体架构。不同开发者可以维护不同的业务模块，但所有数据库结构变更必须通过 Alembic 迁移文件提交到仓库。

### 数据库对齐规则

- 禁止对开发数据库使用 `Base.metadata.create_all()`
- 每个影响 PostgreSQL 的 ORM 模型变更必须有对应的 Alembic 迁移文件
- 创建迁移前，先拉取最新分支并运行迁移：

```powershell
uv run alembic upgrade head
```

- 编辑模型后创建迁移：

```powershell
uv run alembic revision --autogenerate -m "add production batch table"
```

- 提交前审查生成的迁移文件。Alembic 可以检测很多变更，但无法可靠推断数据回填、列重命名或破坏性操作
- 如果两个开发者从同一个父版本创建迁移，合并前先解决分支冲突。通常做法是 rebase 一个分支并重新生成迁移。只有当两个迁移分支都需要保留时，才使用 Alembic merge revision

### Windows 本地 PostgreSQL 和 Redis

复制环境变量模板：

```powershell
Copy-Item .env.example .env
```

仅启动 PostgreSQL 和 Redis：

```powershell
docker compose up -d db redis
```

运行迁移：

```powershell
uv run alembic upgrade head
```

本地启动后端：

```powershell
uv run uvicorn app.main:app --reload
```

本地应用使用 `.env` 中的这些 URL：

```env
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/dazah
REDIS_URL=redis://localhost:6379/0
```

### 完整 Docker 运行（可选）

在 Docker 中运行整个应用：

```powershell
docker compose --profile app up --build
```

应用容器在启动 Uvicorn 前会运行 `alembic upgrade head`。使用 `.env.example` 中的 Docker 服务主机名：

```env
APP_DATABASE_URL=postgresql+asyncpg://postgres:postgres@db:5432/dazah
APP_REDIS_URL=redis://redis:6379/0
```

### 常用命令

```powershell
docker compose ps
docker compose logs -f db
docker compose logs -f redis
docker compose down
```

重置本地容器数据：

```powershell
docker compose down -v
docker compose up -d db redis
uv run alembic upgrade head
```

## 类型检查（Mypy）

**唯一规则**：应用代码（`app/`）执行全量 `strict`；测试代码（`tests/`）完整检查测试体（`check_untyped_defs = true`），仅放宽两条函数签名规则（`disallow_untyped_defs = false`、`disallow_incomplete_defs = false`）；**全仓（`app/`、`tests/`、`scripts/`）零例外禁止任何源文件级 ignore 头**（含 `# mypy:` 配置指令与文件顶层独立 `# type: ignore`），由 CI 机械禁令强制执行。

- **本地校验命令**：`cd backend && bash scripts/ci/ci.sh typecheck`（依次执行 `scripts/ci/check_mypy_directives.py` 与 `uv run mypy app tests --explicit-package-bases`）。
- **唯一受控豁免出口**：仅允许经维护者审批后集中配置在 `backend/pyproject.toml`（`[tool.mypy].exclude` 或受限 `[[tool.mypy.overrides]]`），且每项必须附书面理由；禁止无书面理由新增豁免，也禁止通过文件头注释局部退出检查。
- **局部行内注释**：仅在第三方库 stub 存在已知缺陷且无法通过合理类型声明消除时，允许在具体代码行尾使用带明确错误码和中文理由的 `# type: ignore[<error-code>]`；`strict = true` 开启了 `warn_unused_ignores`，过期的行内注释须及时清理。

决策背景、存量集中豁免清单与被否备选详见 [docs/adr/0016-mypy-calibrated-strictness.md](../../docs/adr/0016-mypy-calibrated-strictness.md)。

## 认证与权限使用

**唯一规则**：除物理上无法携带用户 token 的固定豁免路由（健康检查、登录流程本身、以及改为签名校验的飞书审批回调）外，**所有挂载的后端 HTTP 路由一律要求登录**。

通过 `app.core.deps.RequiredUser`（或内部已依赖 `require_current_user` 的 `require_permission(...)`）注入当前已登录用户：

```python
from app.core.deps import PermissionContext, RequiredUser, require_permission
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession


@router.get("/batches")
async def list_batches(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batch:read")),
    db: AsyncSession = Depends(get_db),
):
    # current_user 必然是已登录且启用的 User 对象，未登录已在依赖层返回 401
    ...
```

**认证来源**：`Authorization: Bearer <jwt>` header 或 `auth_token` cookie（飞书 SSO / 本地登录）。

**禁止事项**：
- **禁止**在任何业务路由中使用"解析身份但不强制登录"的模式；原 `OptionalUser` 与 `CurrentUser` 路由注解已停止导出，仅保留底层原语 `get_current_user` 供 `require_current_user` 复用及测试覆写。
- **禁止**新增 router 级免登录装饰器或可扩张的 allowlist；新增不带登录依赖的路由会被派生路由表测试 `backend/tests/integration/test_route_auth_coverage.py` 在 CI 直接拦截并点名该路由路径。
- 前端服务端调用一律经由 `frontend/src/lib/api/server/base.ts` 的 `apiFetch` / `apiFetchRaw`（自动转发 `auth_token` cookie 为 `Authorization: Bearer`），不得裸调 `fetch()` 漏带凭据。

决策背景与边界详见 [docs/adr/0015-all-routes-require-login.md](../../docs/adr/0015-all-routes-require-login.md) 及 `backend/AGENTS.md`「认证与权限」。

---

## LLM 调用

使用全局单例 `llm_client`（`app/core/llm/`），不要手动构造客户端。

### 基本用法

```python
from app.core.llm import llm_client

# 文本对话
result = await llm_client.chat([{"role": "user", "content": "分析这段文本"}])

# 结构化 JSON 输出
parsed = await llm_client.chat_json(messages, expected_keys=["risk_level", "summary"])

# 视觉（图片分析）
result = await llm_client.chat_vision_json("描述图片中的安全隐患", image_urls=[url])

# 流式输出
async for chunk in llm_client.stream_chat(messages):
    yield chunk  # {"type": "reasoning" | "content", "text": "..."}
```

### 异常处理

```python
from app.core.llm import LLMOutputError, LLMProviderError, LLMRateLimitError

try:
    result = await llm_client.chat_json(messages=messages)
except LLMOutputError:
    logger.error("LLM 输出格式错误")
except LLMProviderError:
    logger.error("LLM 服务调用失败")
except LLMRateLimitError:
    logger.warning("LLM 速率限制")
```

**参考实现**：`app/modules/safety/service/hazard.py`

---

## 配置管理

配置分两层——

**1. 部署配置（Deployment Settings）**：`.env` + `core/config.py`，存放 API keys、数据库连接、飞书凭证。

**2. 运行时配置（Runtime Settings）**：数据库 `core.module_settings` 表，存放模型名称、功能开关、调度参数。

### 读取配置

```python
# 运行时配置（从数据库）
from app.shared.config_reader import get_module_setting, get_module_setting_bool

model = await get_module_setting("safety", "SAFETY_AI_TEXT_MODEL", "deepseek-v4-flash")

# 部署配置（从环境变量）
from app.core.config import get_settings

settings = get_settings()
api_key = settings.SAFETY_AI_TEXT_API_KEY
```

### 读取飞书配置

```python
from app.core.config import get_settings

settings = get_settings()
app_id = settings.feishu.platform.app_id
safety_app_id = settings.feishu.safety.credentials.app_id
```

环境变量命名：`FEISHU__{MODULE}__{FIELD}` 或 `FEISHU__{MODULE}__CREDENTIALS__{FIELD}`。

### 新增配置

- LLM API keys → 通过管理界面配置，加密存储在 `core.llm_configs` 表
- 其他 API key / 凭证 → 加到 `core/config.py` 的 `Settings` 类
- 模型名称 / 功能开关 / 运营参数 → 加到 `scripts/seed/seed_module_settings.py` 并通过 Web UI 管理

**新增飞书应用**：
1. 在 `FeishuSettings` 中添加新的子模型
2. 如果新模块需要独立应用，包含 `credentials: FeishuAppCredentials` 字段
3. 如果使用平台应用凭证，只需添加表格配置字段
4. 在 `.env`、`.env.dev.example`、`.env.example` 中添加对应的环境变量

**禁止**：
- 在模块代码中使用 `os.getenv()` 读取运行时配置
- 将 API key 等凭证明文存入数据库
- 在 `core/config.py` 中存放模型名称等频繁变更的配置

---

## 文件存储

使用 `app/core/storage.py`（MinIO/S3 兼容），每个模块拥有独立 bucket（`{prefix}-{module}`）：

```python
from app.core.storage import upload_object, get_object, delete_object, is_enabled

# 上传
await upload_object("equipment", "inspection/abc.jpg", data, len(data), "image/jpeg")

# 下载
result = await get_object("equipment", "inspection/abc.jpg")  # (bytes, content_type) | None

# 删除
await delete_object("equipment", "inspection/abc.jpg")
```

所有文件访问通过后端代理，浏览器不直连 MinIO。

---

## OCR 服务

应用启动时自动初始化 OCR 服务（PaddleOCR），所有模块共享同一实例。

### 基本用法

```python
from app.shared.ocr_service import get_ocr_service

ocr = get_ocr_service()

# 简单文本提取（PP-OCR，速度快）
text = ocr.extract_text(image_path)

# 带位置信息的文本提取
blocks = ocr.extract_with_positions(image_path)  # [{text, bbox, confidence}, ...]

# 结构化文档分析（PP-StructureV3，支持表格、公式、版面分析）
markdown = ocr.extract_markdown(pdf_path)
structure = ocr.extract_structure(image_path)  # {markdown, json, layout, tables}

# 混合接口（自动选择引擎）
result = ocr.extract(image_path, engine=None, output_format="text")
# engine: "pp_ocr" | "pp_structurev3" | None (自动检测：PDF 用 structure，图片用 ocr)
# output_format: "text" | "markdown" | "json" | "positions" | "structure"
```

**禁止**：
- 在模块中直接 import `paddleocr` 或自行初始化 OCR 引擎
- 在测试中初始化真实 OCR 服务（必须 mock `get_ocr_service`）

---

## 数据库迁移操作

### 迁移规范

**初始基线例外**：`0001_baseline_full_schema` 迁移允许跨所有 schema，因为它建立了完整的数据库基线。这是唯一允许跨模块的迁移。

**单模块原则**：基线之后的每个迁移文件只能修改一个模块的 schema。这样多人并行开发时合并冲突最小。

**例外**：跨模块外键、`platform`/`core`/`shared` 级变更可以跨 schema，但必须由架构负责人审批，并在 migration 注释中说明原因。

**示例**：
- `abc123_safety_add_hazard_table.py`
- `def456_equipment_add_inspection_route.py`

### 处理多模块变更

如果 `alembic revision --autogenerate` 生成了多个模块的变更：

1. 删除该迁移文件
2. 使用 `--include-object` 过滤，或手动编辑移除其他模块的变更

### CREATE SCHEMA

Alembic 配置了自动钩子，会为新的 schema 自动生成 `CREATE SCHEMA IF NOT EXISTS`。无需手动添加。

### 检查命令

```bash
# 检查迁移文件的 scope
python scripts/check_migration_scope.py alembic/versions/abc123_safety_add_table.py
```

CI 会自动检查（`scripts/check_migration_scope.py`），违反会导致 PR 无法合并。

### Orphan Table 处理规则

数据库中存在但当前代码没有 model 的表，不得自动删除。

**处理步骤**：
1. 查询 row count 和表大小
2. 检查是否仍有代码引用
3. 确认业务负责人是否需要保留
4. 完成备份
5. 明确批准后，才允许创建 DROP migration

---

## 错误处理策略

| 场景 | 策略 |
|------|------|
| LLM 调用 | 最多 3 次重试，指数退避（1s, 2s, 4s） |
| 外部 API（飞书、能耗平台等） | 最多 3 次重试，指数退避 |
| 数据库操作 | 不重试，依赖连接池（`pool_pre_ping=True`） |
| LLM 不可用 | 返回默认值 + 提示"AI 分析暂时不可用，请人工审核" |
| 飞书 API 不可用 | 记录到待发送队列，后台重试 |
| 外部数据源不可用 | 显示"数据暂时不可用"，不阻塞其他功能 |
| 缓存失效 | 回源查询，不返回错误 |

所有重试操作必须是幂等的（POST 请求用唯一键防止重复）。

---

## 相关文档

- [架构规范](architecture.md)
- [模块结构示例](../examples/module-structure.md)
- [常用命令](../examples/commands.md)
- [能源月度交叉表字段映射对照表](energy-bitable-field-mapping.md)
- [能源车间实体统一与总览分布拆分 · 变更说明](energy-workshop-unification.md)
