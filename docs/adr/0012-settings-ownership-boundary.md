# ADR-0012：三层配置归属边界与业务模块独立设置表

- **状态**：已接受（Accepted）
- **日期**：2026-12-26
- **关联议题**：#239

## 背景

重构前配置存储呈现高度碎片化与归属错位：

- 13 个业务模块的运行时参数与平台级运行参数混存在 `core.module_settings` 单表，权限仅由平台级 `platform:module-setting:*` 控制，无法按「受托管理」（ADR-0008）隔离各模块负责人/代表的操作边界；
- 部分模块另起炉灶建了 KV 副表（`quality.sop_ai_config`、`hr.system_settings`、`equipment.maintenance_config`），导致同模块配置分散在多张表、多套界面，且残留已下线 `vehicle` 死键；
- 大量非登录类飞书机器人凭证、多维表 Token/Table ID 以及登录锁定/审计保留/JWT 有效期等运行参数仍写死在 `.env`，调整参数必须重启容器。

## 决策

确立清晰的三层配置归属边界：

1. **部署启动层（`.env` + `app/core/config.py`）**：
   - 仅保留进程启动必需的基础设施配置（PostgreSQL、Redis、MinIO、JWT 密钥、`ENCRYPTION_KEY`、CORS、外部服务地址）、**登录用平台飞书凭证**（`FEISHU__PLATFORM__APP_ID/APP_SECRET/SCOPES/WS_ENABLED`、`LIVZON_FEISHU_CARD_CALLBACK_WS_ENABLED`）及少量进程级只读标识（`MCP_AGENT_API_KEYS`、`AGENT_TTS_ASSETS_REQUIRED`）。
2. **平台运行配置层（`core.platform_settings` + `/api/v1/platform-settings`）**：
   - 将原 `core.module_settings` 迁出全部业务模块行后同表更名为 `core.platform_settings`（迁移 `0296`），承载跨模块平台运行参数（登录失败锁定阈值/时长、JWT 有效期、操作审计/访问事件保留天数与采集开关、全局上传大小上限、平台飞书通讯录同步根部门、菜单配置），全部热读生效，由 `platform:config:read/manage` 管控。
   - 全局模型目录独立存放于 `core.llm_configs`（`/api/v1/llm/configs`），由 `platform:llm-config:read/manage` 管控。
3. **业务模块运行配置层（13 张 `{schema}.module_settings` + `/api/v1/{module}/settings*`）**：
   - **机制共享、数据归属各自模块**：公共抽象、校验、加密、路由工厂与读取器位于 `app/shared/module_settings/`，每个业务模块在其自有 schema 下拥有独立 `module_settings` 表（共 13 张，启动时经 `assert_all_module_settings_registered()` 校验与 `BUSINESS_MODULES` 一一对齐）。
   - **权限归属受托管理**：为每个模块新增 `{module}:setting:read` 与 `{module}:setting:update`，仅默认授予本模块的 `{module}:owner` 与 `{module}:delegate`（归入 `ADMIN_ENTRY_CODES`，岗位角色不可勾选），天然杜绝跨模块越权修改。
   - **密钥加密与 WS 热重连**：所有非登录类飞书机器人凭证（HR/培训/安全/设备/生产）与多维表 Token 加密落库（Fernet `fernet:v1:`），API 仅回显掩码；安全与设备飞书凭证变更时通过 settings change hook 自动触发 WebSocket 热重连。
   - **旧 KV 副表清理**：`quality.sop_ai_config`、`hr.system_settings`、`equipment.maintenance_config` 数据迁入各自 `{schema}.module_settings` 后删除旧表；`qms.qms_ai_config` 按 Orphan-Table 规则暂不动，待完成生产/UAT 行数核查与备份审批后再单独处理；既有结构化业务配置表（如 `warehouse.feishu_configs`、`production.product_sync_configs`、`identity.feishu_configs` 及提醒/设备规则表）保持结构不变，在对应设置页以页签集中呈现。

## 否决的备选方案

- **继续把业务模块设置堆在 `core.module_settings` 单表**：违背 PostgreSQL schema 模块隔离原则，也无法清晰表达表级数据所有权与独立单模块迁移演进。
- **为 13 个模块各自复制一套 settings CRUD 代码**：造成严重代码重复与校验/加密/掩码行为漂移；采用 `app/shared/module_settings/` 共享机制 + 每模块独立表兼得低维护成本与强边界隔离。

## 影响与约束

- 全站 13 个业务模块均提供 `/{module}/settings` 页面（含 `agent`），并在页签中展示「权限管理」与「运行配置」（含 AI 模型选择与模块参数）。
- 存量环境升级可通过幂等脚本 `backend/scripts/migration/import_env_to_settings.py` 将原 `.env` 中的非 AI 运行参数与业务飞书凭证一次性导入数据库。
