# ADR-0011：多供应商模型目录与业务功能显式选型

- **状态**：已接受（Accepted）
- **日期**：2026-12-26
- **关联议题**：#239

## 背景

此前 `core.llm_configs` 使用 `is_active` 布尔列维护“同类型仅一条激活配置”的互斥模式，带来明显局限：

- 不同业务模块对能力、成本与合规要求差异极大（例如法规文档翻译、视觉巡检识图、偏差报告撰写、PPT 讲稿改写需要不同供应商与不同模型），单一全局激活配置无法同时满足；
- 各业务模块为绕过单活限制，陆续在自己的代码或临时表（`hr.system_settings`、`quality.sop_ai_config`、`core.module_settings` 散落键）中私自硬编码模型名、甚至绕过 `llm_client` 直接调用外部 HTTP 接口，破坏统一审计与治理；
- 调用点随意传入硬编码 `temperature` 参数，导致管理界面展示的 `temperature` 并非实际生效值。

## 决策

1. **废除 `is_active` 全局单活语义**：通过迁移 `0282_core_llm_drop_is_active` 删除 `core.llm_configs.is_active` 列，保留 `available_models`（JSON 列表）作为该供应商对外开放的可选模型清单；`model_name` 改为可空仅兼容延后处置的 `agent` 存量个人 Key。
2. **安全探测仅针对已保存配置**：移除 `POST /api/v1/llm/configs/test`，提供 `POST /api/v1/llm/configs/{config_id}/probe-models`，后端按库中已加密保存的地址与密钥调用 `/models` 探测可用模型，不在请求体接收裸 Key 探测，规避 SSRF 与密钥中转风险。
3. **业务功能显式选型（`llm_choice`）**：每个业务模块的 AI 功能（或功能组）在各自 `{schema}.module_settings` 中声明 `value_type="llm_choice"` 配置项，值为 JSON `{"config_id": "<uuid>", "model_name": "<name>"}`；运行时统一通过 `resolve_feature_llm()` 解析并校验 `config_id` 存在且 `model_name ∈ available_models`，再显式传给 `llm_client`。
4. **移除调用点 `temperature` 覆写**：`LLMClient` 全部调用方法移除 `temperature` 参数，统一使用所选 `core.llm_configs` 记录中的 `temperature` 与 `timeout_seconds`。
5. **删除前影响面预警**：提供 `GET /api/v1/llm/configs/{config_id}/references`，聚合扫描全部 13 个业务模块设置表及 `agent` 项目引用（经 `agent.public_api`），前端删除配置前强制展示受影响功能清单；配置被删或模型被移出清单后，对应功能设置立即标红为 `model_status="unavailable"`。

## 否决的备选方案

- **保留“全局默认配置”作为未配置功能的隐式兜底**：会导致管理员误以为某模块在用指定模型，实则悄悄走了全局默认；显式未配置直接提示去配置更透明可控。

## 影响与约束

- 模块设置页只能通过只读目录端点 `GET /api/v1/{module}/settings/llm-catalog` 拉取 `id / config_name / config_type / available_models`，永不向业务模块暴露供应商 URL 与 API Key（含掩码）。
- `agent` 模块的个人私有 Key 能力暂保持兼容（不在本次范围内下线），其内部三级解析链调整为 `project → global → feature(SCRIPT_AI_CONFIG)`，同样彻底移除 `active` 与 `env` 回退。
