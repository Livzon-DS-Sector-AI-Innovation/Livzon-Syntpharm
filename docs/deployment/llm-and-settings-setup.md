# LLM 配置与三层设置部署指南

本文档面向部署、运维与平台/模块管理员，说明全新部署及从旧版本升级时的配置初始化步骤（对应决策见 [ADR-0010](../adr/0010-llm-config-db-only.md)、[ADR-0011](../adr/0011-multi-llm-explicit-feature-choice.md)、[ADR-0012](../adr/0012-settings-ownership-boundary.md)）。

## 1. 三层配置总览

| 层级 | 存放位置 | 负责角色 | 管理方式 |
|---|---|---|---|
| **部署启动配置** | `.env` | 运维工程师 | 修改后需重启容器 |
| **平台级配置** | `core.llm_configs` / `core.platform_settings` | 平台管理员（`platform:llm-config:manage` / `platform:config:manage`） | 「系统管理 → 系统配置」，保存后热生效 |
| **业务模块配置** | 各模块 `{schema}.module_settings`（13 张表） | 对应模块负责人 / 模块代表（`{module}:setting:update`） | 各模块「模块配置 → 运行配置」，保存后热生效 |

> **核心原则**：所有 LLM API Key 与模型选择均存储在数据库，不再读取 `.env` 中的任何 LLM 环境变量，也不存在全局默认激活模型。

## 2. 准备 `.env`（最小必填项）

从对应环境模板复制 `.env`（`.env.example` / `.env.dev.example` / `.env.uat.example`），仅需填写以下启动必需项：

1. **基础设施**：`DATABASE_URL`、`POSTGRES_*`、`REDIS_URL`、`MINIO_*`、`FRONTEND_URL`、`CORS_ORIGINS`
2. **安全密钥**：
   - `JWT_SECRET_KEY`：随机强密钥（至少 32 字符）
   - `ENCRYPTION_KEY`：**必填**，用于加密数据库中的 LLM API Key 与业务飞书密钥。生成方式：
     ```bash
     python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
     ```
     > **警告**：`ENCRYPTION_KEY` 必须妥善离线备份，严禁提交到 Git。一旦更换密钥，既有已加密的 LLM API Key 与业务密钥将无法解密（界面会标记 `****(密钥异常)`），需重新录入。
3. **登录用平台飞书凭证**（仅登录与卡片回调使用）：
   - `FEISHU__PLATFORM__APP_ID`、`FEISHU__PLATFORM__APP_SECRET`
   - `FEISHU__PLATFORM__SCOPES`、`FEISHU__PLATFORM__WS_ENABLED`、`LIVZON_FEISHU_CARD_CALLBACK_WS_ENABLED`

以下变量**已从 `.env` 彻底移除**（无需也不应再配置）：
- 全部 LLM 变量：`LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`、`LLM_TEMPERATURE`、`LLM_TIMEOUT_SECONDS`、`AI_VISION_*`、`DOUBAO_*`
- 全部业务飞书凭证与多维表 ID：`FEISHU__HR__*`、`FEISHU__TRAINING__*`、`FEISHU__SAFETY__*`、`FEISHU__EQUIPMENT__*`、`FEISHU__ENERGY__*`、`FEISHU__PRODUCT__*`、`FEISHU__VEHICLE__*`
- 已迁入 `core.platform_settings` 的运行参数：`LOGIN_MAX_FAILURES`、`LOGIN_LOCKOUT_SECONDS`、`JWT_EXPIRE_SECONDS`、`AUDIT_RETENTION_DAYS`、`AUDIT_CLEANUP_ENABLED`、`ACCESS_EVENT_RETENTION_DAYS`、`ACCESS_EVENT_TRACKING_ENABLED`、`MAX_UPLOAD_SIZE_MB`、`FEISHU_SYNC_ROOT_DEPT_ID`、`FEISHU_SYNC_MEMBER_DEPT_ID`

## 3. 存量环境升级步骤

### 步骤一：执行数据库迁移

```bash
docker compose exec backend uv run alembic upgrade head
```

迁移 `0282`–`0296` 会自动完成：
- 移除 `core.llm_configs.is_active` 并回填历史 `available_models`；
- 为 13 个业务模块创建 `{schema}.module_settings`，迁移原 `core.module_settings`、`quality.sop_ai_config`、`hr.system_settings`、`equipment.maintenance_config` 中的历史数据；
- 将 `core.module_settings` 更名为 `core.platform_settings` 并补种平台级运行参数默认值。

### 步骤二：一次性导入旧 `.env` 中的非 AI 运行参数与业务飞书凭证（幂等）

先做 `--dry-run` 预检，确认映射无误后执行写入：

```bash
# 仅预览，不写库
docker compose exec backend uv run python scripts/migration/import_env_to_settings.py \
  --env-file /path/to/old.env --dry-run

# 实际导入（仅回填空值，不覆盖已人工修改的项；密钥自动 Fernet 加密）
docker compose exec backend uv run python scripts/migration/import_env_to_settings.py \
  --env-file /path/to/old.env
```

> 该脚本**故意不导入任何 LLM 环境变量**，LLM 供应商必须通过系统配置页显式录入。

### 步骤三：在系统配置页录入 LLM 供应商目录

1. 使用平台管理员账号登录，进入 **系统管理 → 系统配置 → LLM 模型配置**；
2. 点击 **新建配置**，分别录入文本模型（`text`）和视觉模型（`vision`）供应商名称、API Base URL、API Key、Temperature 与超时；
3. 可手动填写 `可用模型清单`，或先保存后再点击行内 **探测模型** 自动拉取并勾选向业务模块开放的模型。

### 步骤四：在各业务模块配置页显式选择功能模型

由对应模块的 **模块负责人** 或 **模块代表** 进入 `/{module}/settings` → **运行配置** → **AI 模型选择**，为本模块的每个 AI 功能项选择供应商与模型，保存后立即生效。

### 步骤五：清理 `.env` 中的废弃变量

确认系统运行正常后，参照 `.env.example` 删除旧 `.env` 中已废弃的 LLM、业务飞书及运行参数键，避免运维误判。

## 4. 常见问题排查

| 现象 | 原因 | 处置方式 |
|---|---|---|
| 调用 AI 功能返回 HTTP 400：`该功能尚未配置模型...` | 对应业务模块尚未在「模块配置」中为该功能选择模型 | 由模块负责人/代表前往 `/{module}/settings` → 运行配置选择可用模型 |
| 调用 AI 功能返回 HTTP 400：`所选模型不可用...` | 原 LLM 供应商已被删除，或所选模型被移出 `available_models` | 前往 `/{module}/settings` → 运行配置重新选择标红的功能模型 |
| LLM 配置列表某行显示 `****(密钥异常)` | `ENCRYPTION_KEY` 变更或库中密文损坏 | 检查部署环境变量 `ENCRYPTION_KEY`，或在编辑弹窗重新输入该供应商 API Key |
| 修改设备/安全飞书凭证后未收消息 | 确认 `EQUIPMENT_FEISHU_WS_ENABLED` 等开关为启用且 App ID/Secret 有效 | 保存凭证会自动触发 WS 热重连，查看后端日志确认重连成功 |
