"""Seed initial module runtime settings into the database.

两部分职责：

1. ``DEFAULT_SETTINGS`` —— 首次部署时插入缺省配置行（只补缺，不覆盖已有值）；
2. ``SETTING_METADATA`` + ``backfill_metadata()`` —— 幂等回填展示元数据
   （中文名 / 功能域分组 / 是否密钥类 / 取值提示），只 UPDATE 已存在的行，
   不插行、不动 ``value`` 与 ``description``。

元数据放在数据库而不是前端映射表：新增配置项时在同一个地方维护，
界面缺元数据时回退显示 key 并归入「其他」，不会出现第二份业务字典。
"""

import asyncio
import os
import sys

# Add project root (backend/) to path：本文件位于 backend/scripts/seed/ 下，需上溯三层
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

# Import models to ensure tables are registered
from sqlalchemy import select

from app.core.database import async_session_factory
from app.platform.identity.models import User  # noqa: F401

DEFAULT_SETTINGS = [
    # Identity / 平台账号：飞书首登自动建号时的本地用户名前缀
    # 最终用户名 = 前缀 + 6 位自增号（identity.user_username_seq），如 YTH000001
    (
        "identity",
        "USERNAME_PREFIX",
        "YTH",
        "string",
        "默认本地用户名前缀（飞书首登自动建号）",
    ),
    (
        "identity",
        "H5_LOGIN_ENABLED",
        "true",
        "bool",
        "飞书客户端内网页应用免登（H5 JSSDK）开关，关闭后前端退回 OAuth 授权跳转",
    ),
    # Safety module
    (
        "safety",
        "SAFETY_AI_TEXT_MODEL",
        "deepseek-v4-flash",
        "string",
        "AI model for text analysis",
    ),
    (
        "safety",
        "SAFETY_AI_VISION_MODEL",
        "qwen-vl-max",
        "string",
        "AI model for image analysis",
    ),
    (
        "safety",
        "SAFETY_FEISHU_BITABLE_APP_TOKEN",
        "",
        "string",
        "Feishu bitable app token for safety module",
    ),
    (
        "safety",
        "SAFETY_FEISHU_BITABLE_HAZARD_TABLE_ID",
        "",
        "string",
        "Feishu bitable hazard table ID",
    ),
    # Equipment module
    (
        "equipment",
        "EQUIPMENT_FEISHU_WS_ENABLED",
        "false",
        "bool",
        "Enable Feishu WebSocket for equipment module",
    ),
    (
        "equipment",
        "MAINTENANCE_PLAN_AUTO_ENABLED",
        "true",
        "bool",
        "Auto-generate maintenance plans",
    ),
    # Energy module
    (
        "energy",
        "ENERGY_AUTO_COLLECT_ENABLED",
        "false",
        "bool",
        "Enable automatic energy data collection",
    ),
    (
        "energy",
        "ENERGY_BITABLE_AUTO_SYNC_ENABLED",
        "false",
        "bool",
        "Enable daily Feishu bitable monthly sync",
    ),
    (
        "energy",
        "ENERGY_BITABLE_SYNC_HOUR",
        "17",
        "int",
        "Hour (0-23, CST) of daily Feishu bitable sync",
    ),
    # HR module
    ("hr", "FEISHU_BOT_NAME", "", "string", "Feishu bot name for HR module"),
    ("hr", "AI_MODEL", "kimi-k2.5", "string", "AI model for HR analysis"),
    (
        "hr",
        "AI_SYSTEM_PROMPT",
        "你是「小H」，原料药工厂人事管理助手。只基于查询结果回答人事问题，禁止编造。回答极其简洁，只陈述事实，不分析、不解释、不推理。",
        "string",
        "System prompt for HR AI assistant",
    ),
    ("hr", "offboarding.enabled", "true", "bool", "是否开启离职流程模块"),
    ("hr", "offboarding.approval_code", "", "string", "飞书离职审批定义 approval_code"),
    ("hr", "offboarding.feishu_apply_url", "", "string", "飞书离职申请发起链接"),
    ("hr", "offboarding.node_mapping", "{}", "json", "飞书审批节点名称映射 JSON"),
    ("hr", "offboarding.node_sla_hours", "24", "int", "审批及清退节点超时小时数"),
    ("hr", "offboarding.stuck_threshold_workdays", "2", "int", "卡点判定工作日阈值"),
    ("hr", "offboarding.sync_interval_minutes", "5", "int", "离职审批增量同步间隔（分钟）"),
    (
        "hr",
        "offboarding.account_systems",
        '["门禁","飞书","企业微信","ERP"]',
        "json",
        "网络管理员清退需停用的账号系统清单",
    ),
    (
        "hr",
        "offboarding.require_all_accounts_disabled_before_sign",
        "true",
        "bool",
        "网络管理员签字前是否强制校验所有账号已停用或备注豁免",
    ),
    ("hr", "offboarding.clearance_default_owners", "{}", "json", "10 步清退默认责任人映射 JSON"),
    ("hr", "offboarding.after_action_owners", "{}", "json", "离职后 4 项待办默认责任人映射 JSON"),
    (
        "hr",
        "offboarding.certificate_template",
        "offboarding_certificate.docx",
        "string",
        "离职证明 Word 模板文件名",
    ),
    (
        "hr",
        "offboarding.alert_target_fallback_open_id",
        "",
        "string",
        "催办兜底接收人飞书 open_id",
    ),
    # Regulatory tracker module
    (
        "regulatory_tracker",
        "DAILY_SYNC_CRON",
        "0 2 * * *",
        "string",
        "Cron schedule for daily regulatory sync",
    ),
    (
        "regulatory_tracker",
        "CRAWLER_HEADLESS",
        "true",
        "bool",
        "Run crawler in headless mode",
    ),
    (
        "regulatory_tracker",
        "CRAWLER_BROWSERS_PATH",
        "",
        "string",
        "Playwright browsers path (empty = default)",
    ),
    (
        "regulatory_tracker",
        "CDE_GUIDELINE_URL",
        "https://www.cde.org.cn/zdyz/listpage/9cd8db3b7530c6fa0c86485e563f93c7",
        "string",
        "CDE guideline URL to track",
    ),
    # Agent module / 智能体 - PPT 配音视频
    (
        "agent",
        "AGENT_PPT_VIDEO_DEFAULT_LANGUAGE",
        "zh",
        "string",
        "PPT 配音默认旁白语言（zh/en）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_DEFAULT_VOICE_ZH",
        "zf_001",
        "string",
        "中文默认音色 voice_id",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_DEFAULT_VOICE_EN",
        "af_bella",
        "string",
        "英文默认音色 voice_id",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_DEFAULT_SPEED",
        "1.0",
        "string",
        "默认语速（0.5~2.0）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HEAD_PADDING_MS",
        "300",
        "int",
        "每页旁白前留白毫秒（呼吸间隙）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_TAIL_PADDING_MS",
        "300",
        "int",
        "每页旁白后留白毫秒（呼吸间隙）；与页内分级停顿量级协调，避免翻页突然停一下",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_MAX_SLIDES",
        "60",
        "int",
        "单个项目允许的最大页数",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_JOB_TIMEOUT_SECONDS",
        "1800",
        "int",
        "单次渲染任务硬超时秒数",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_TTS_ENGINE",
        "kokoro",
        "string",
        "TTS 引擎（kokoro/melo）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_FFMPEG_THREADS",
        "2",
        "int",
        "ffmpeg 编码线程数（避免与 API 抢 CPU）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_RENDER_DPI",
        "150",
        "int",
        "PDF 转图片的 DPI（影响清晰度与耗时，与 agent/config.py DEFAULTS 保持一致）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_MAX_ATTEMPTS",
        "3",
        "int",
        "渲染任务最大尝试次数",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SCRIPT_AI_ENABLED",
        "true",
        "bool",
        "上传 PPT 后是否自动生成逐页讲稿初稿",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SCRIPT_AI_BATCH_SIZE",
        "1",
        "int",
        "AI 讲稿生成每批页数（一次 LLM 调用）；1 页/批覆盖最全，调大会压缩长页",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SCRIPT_AI_TIMEOUT_SECONDS",
        "90",
        "int",
        "AI 讲稿单批调用硬超时秒数",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SCRIPT_AI_MAX_PAGE_TEXT_CHARS",
        "4000",
        "int",
        "喂给模型的单页文字截断长度；太短会让长页后半部分完全没进 prompt",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SCRIPT_GUIDE_MAX_CHARS",
        "2000",
        "int",
        "讲稿风格指南注入 prompt 的最大字数（超出截断）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_ENABLED",
        "true",
        "bool",
        "是否开启页内视觉引导（讲到哪、画面就亮到哪）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_STYLE",
        "text_recolor",
        "string",
        "视觉引导样式（text_recolor 仅文字变色、不画框/dim_outline/dim/outline）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_COLOR",
        "#FF3B30",
        "string",
        "高亮主色 #RRGGBB（文字染色、描边、图片淡色底共用）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_DIM_ALPHA",
        "150",
        "int",
        "非命中区域压暗透明度 0~255（text_recolor 档不压暗）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_OUTLINE_PX",
        "4",
        "int",
        "命中区域描边粗细 0~12 像素，0 表示不描边",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_FILL_ALPHA",
        "28",
        "int",
        "图片/图表命中时的淡色底透明度 0~255（这类元素不做染色）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_RECOLOR_STRENGTH",
        "100",
        "int",
        "文字染色强度 0~100（0 只描边，100 文字完全变主色）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_MAX_STEPS",
        "6",
        "int",
        "单页最多高亮段数（也是单页最多帧数，1~12）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_AUDIO_MAX_SEGMENTS",
        "12",
        "int",
        "单页最多旁白段数（1~20）：比画面帧数多，避免合并后两句连读变快",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SEGMENT_TTS_ENABLED",
        "true",
        "bool",
        "旁白是否逐段合成（关闭后退回整页合成长音频）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SEGMENT_PAUSE_MS",
        "180",
        "int",
        "逐段旁白之间的默认停顿毫秒（未识别标点时用，0~1000）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SEGMENT_PAUSE_COMMA_MS",
        "120",
        "int",
        "逗号/顿号/冒号后的停顿毫秒（0~1000）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SEGMENT_PAUSE_PERIOD_MS",
        "300",
        "int",
        "句号/问号/叹号/分号后的停顿毫秒（0~2000）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_SILENCE_TRIM_MS",
        "60",
        "int",
        "每段合成音频首尾保留的静音毫秒（0~500）；其余静音裁掉，段间停顿改由标点决定",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_MIN_DWELL_MS",
        "700",
        "int",
        "单段高亮最短停留毫秒，过短会并入相邻段（0~5000）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_HIGHLIGHT_TEXT_MATCH_COVERAGE",
        "0.6",
        "string",
        "讲稿未绑定元素时，文字重合度达到多少才高亮（0.2~1.0）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_COVERAGE_ELEMENT_THRESHOLD",
        "0.6",
        "string",
        "覆盖度自检：单个页面元素判为「已讲到」的字面重合率门槛（0.2~1.0）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_COVERAGE_MIN_SCORE",
        "0.75",
        "string",
        "覆盖度自检：页级达标阈值，低于它标记「可能漏讲」（0.1~1.0）",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_PRONUNCIATION_DICT",
        "",
        "string",
        '模块级发音词典 JSON（{"原文": "合成替代文本"}），项目级词条优先；只影响语音合成',
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_PAGE_CONCURRENCY",
        "2",
        "int",
        "渲染时同时处理的页数（1~3）；上调提速但会占用更多 CPU",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_TTS_CONCURRENCY",
        "2",
        "int",
        "同一页内并发合成的旁白段数（1~4）；失败会自动回退整页合成",
    ),
    (
        "agent",
        "AGENT_PPT_VIDEO_PDF_SPLIT_BATCH",
        "8",
        "int",
        "页图拆图每批页数（1~32）；越大进程越少、内存占用越高",
    ),
    # 仓储管理 - 原料入库厂内批号规则
    (
        "warehouse",
        "WAREHOUSE_BATCH_NO_SEQ_SCOPE",
        "daily",
        "string",
        "厂内批号流水重置周期：daily 按日重置，yearly 按年重置",
    ),
    (
        "warehouse",
        "WAREHOUSE_BATCH_NO_YEAR_DIGITS",
        "2",
        "int",
        "厂内批号年份位数：2（26，与飞书历史批号一致）或 4（2026）",
    ),
    (
        "warehouse",
        "WAREHOUSE_BATCH_NO_SEQ_WIDTH",
        "3",
        "int",
        "厂内批号流水位数（1~6），不足补零",
    ),
    # 仓储管理 - 物料档案单据/图片 OCR 上传限制
    (
        "warehouse",
        "WAREHOUSE_REPORT_MAX_MB",
        "20",
        "int",
        "单据 OCR 上传大小上限（MB）",
    ),
    (
        "warehouse",
        "WAREHOUSE_REPORT_ALLOWED_MIME",
        "application/pdf,image/jpeg,image/png,image/webp",
        "string",
        "单据 OCR 允许的文件类型（逗号分隔的 MIME）",
    ),
    # 仓储管理 - 内网 Excel 请验表
    (
        "warehouse",
        "WAREHOUSE_EXCEL_BACKEND",
        "local",
        "string",
        "请验表存储后端：local（本地挂载）/smb（直连共享盘）",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_PATH",
        "",
        "string",
        "请验表完整路径（本地绝对路径或 SMB UNC 路径），留空表示未配置",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_SHEET",
        "请验表",
        "string",
        "请验表工作表名称",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_HEADER_ROW",
        "1",
        "int",
        "请验表表头所在行",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_ROW_START",
        "2",
        "int",
        "请验表数据起始行",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_COLUMN_MAPPING",
        '{"material_name":"B","supplier_batch_no":"C","quantity":"D","unit":"E",'
        '"supplier_name":"F","spec":"G","inbound_date":"H"}',
        "string",
        "业务字段到列字母的映射（JSON）",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_PROTECTED_COLUMNS",
        "[]",
        "string",
        "禁止写入的列字母（JSON 数组）",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_BACKUP_DIR",
        "",
        "string",
        "写前备份目录，留空则使用系统临时目录",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_ROW_KEY_COLUMN",
        "",
        "string",
        "行唯一键所在列字母（用于幂等定位已有行）",
    ),
    (
        "warehouse",
        "WAREHOUSE_EXCEL_SYNC_MODE",
        "platform",
        "string",
        "Excel→飞书同步模式：platform（智合承接）/external（外部工具，仅监控）",
    ),
    # 仓储管理 - 入库多维表
    (
        "warehouse",
        "WAREHOUSE_INBOUND_APP_TOKEN",
        "",
        "string",
        "原料入库飞书多维表 App Token",
    ),
    (
        "warehouse",
        "WAREHOUSE_INBOUND_TABLE_ID",
        "",
        "string",
        "原料入库飞书多维表 Table ID",
    ),
    (
        "warehouse",
        "WAREHOUSE_INBOUND_FIELD_MAPPING",
        '{"internal_batch_no":"批号","material_name":"物料名称","material_code":"物料代码","spec":"规格",'
        '"supplier_name":"供应商","producer_name":"生产商","supplier_batch_no":"供应商批号",'
        '"quantity":"数量（kg)","batch_balance":"批结存量","unit":"单位","warehouse_location":"库位",'
        '"material_attribute":"物态",'
        '"belongs_to":"所属","quality_status":"状态","inbound_date":"入库日期",'
        '"production_date":"生产日期","expiry_date":"有效期至","retest_date":"复验期至",'
        '"operator_name":"操作人","workshop_code":"车间","vehicle_no":"车牌号","tank_no":"罐号",'
        '"gross_weight":"毛重","tare_weight":"皮重","net_weight":"净重"}',
        "string",
        "业务字段到飞书字段名的映射（JSON）",
    ),
    (
        "warehouse",
        "WAREHOUSE_INBOUND_QUANTITY_UNIT",
        "kg",
        "string",
        "多维表没有单位列时的默认数量单位",
    ),
    (
        "warehouse",
        "WAREHOUSE_INBOUND_WORKSHOP_MAPPING",
        "{}",
        "string",
        "物料名称到车间编码的映射（JSON），用于车间范围过滤",
    ),
    # 仓储管理 - 槽车溶剂多维表（第二数据源，整表写入槽车溶剂台账）
    (
        "warehouse",
        "WAREHOUSE_TANKER_TABLE_ID",
        "",
        "string",
        "槽车溶剂飞书多维表 Table ID（留空则不同步槽车溶剂表）",
    ),
    (
        "warehouse",
        "WAREHOUSE_TANKER_APP_TOKEN",
        "",
        "string",
        "槽车溶剂飞书多维表 App Token（留空复用入库表 App Token）",
    ),
    (
        "warehouse",
        "WAREHOUSE_TANKER_FIELD_MAPPING",
        '{"internal_batch_no":"批号","material_name":"物料名称","supplier_batch_no":"供应商批号",'
        '"spec":"规格","quantity":"数量（kg)","supplier_name":"供应商","producer_name":"生产商",'
        '"inbound_date":"入库日期","production_date":"生产日期","expiry_date":"有效期至",'
        '"retest_date":"复验期至","operator_name":"操作人"}',
        "string",
        "槽车溶剂表业务字段到飞书字段名的映射（JSON）",
    ),
    # 质量管理 - QC 设备台账校准提醒配置
    ("quality", "QC_EQUIPMENT_EXT_REMIND_DAYS", "30", "int", "QC设备非实物送外（现场外校）提前提醒天数"),
    ("quality", "QC_EQUIPMENT_EXT_PHYSICAL_REMIND_DAYS", "60", "int", "QC设备实物需送外校准提前提醒天数"),
    ("quality", "QC_EQUIPMENT_INT_REMIND_DAYS", "30", "int", "QC设备内部校准提前提醒天数"),
    ("quality", "QC_EQUIPMENT_REMINDER_ENABLED", "true", "bool", "QC设备校准到期自动推送总开关"),
    ("quality", "QC_EQUIPMENT_DAILY_REMIND_TIME", "09:00", "string", "QC设备每日定时扫描推送时间（Asia/Shanghai）"),
    ("quality", "QC_EQUIPMENT_OVERDUE_REPEAT_FREQ", "weekly_mon", "string", "QC设备超期未闭环再次自动催办频次"),
    (
        "quality",
        "QC_EQUIPMENT_CYCLE_DEVIATION_WARN_DAYS",
        "15",
        "int",
        "QC设备下次校准日期与周期推算偏差提示阈值（天）",
    ),
    # Platform-level AI settings
    (
        "core",
        "AI_VISION_MODEL",
        "gpt-4o",
        "string",
        "Default model for vision tasks",
    ),
    (
        "core",
        "LLM_MODEL",
        "deepseek-chat",
        "string",
        "Default model for LLM text tasks",
    ),
    # 注册申报 - 文档翻译（与 app/core/seed.py 的启动自举保持同一份清单）
    ("docx_translator", "DOCX_TRANSLATOR_MAX_FILE_MB", "50", "int", "文档翻译单文件大小上限(MB)"),
    ("docx_translator", "DOCX_TRANSLATOR_MAX_FILES", "10", "int", "文档翻译单次任务文件数上限"),
    ("docx_translator", "DOCX_TRANSLATOR_DEFAULT_BATCH_SIZE", "30", "int", "文档翻译每批段落数默认值"),
    ("docx_translator", "DOCX_TRANSLATOR_MIN_SUCCESS_RATE", "90", "int", "文档翻译成功率告警阈值(%)"),
    ("docx_translator", "DOCX_TRANSLATOR_RETENTION_DAYS", "30", "int", "文档翻译结果保留天数（<=0 不自动清理）"),
    (
        "docx_translator",
        "DOCX_TRANSLATOR_FILE_TIMEOUT_MINUTES",
        "30",
        "int",
        "单文件翻译超时时间（分钟，<=0 关闭）",
    ),
    # ── 研发 · 反应安全评估（需求 #255 决策 32：模型名称走运行时配置） ──
    (
        "research",
        "SA_LLM_CONFIG_ID",
        "",
        "string",
        "反应安全评估使用的 LLM 配置（配置名称或 id；留空=全局默认活跃配置）",
    ),
    # 环保管理模块
    (
        "environment",
        "ENV_CARBON_REMINDER_ENABLED",
        "true",
        "bool",
        "是否启用活性炭换炭到期飞书提醒",
    ),
    (
        "environment",
        "ENV_CARBON_REMINDER_HOUR",
        "9",
        "int",
        "活性炭换炭提醒每日扫描小时（0-23，Asia/Shanghai）",
    ),
    (
        "environment",
        "ENV_WASTE_SYNC_ENABLED",
        "false",
        "bool",
        "是否启用危废群消息与多维表格定时补偿对账",
    ),
    (
        "environment",
        "ENV_REPORT_MAX_MB",
        "30",
        "int",
        "环保检测报告单文件上传大小上限（MB）",
    ),
]

#: 展示元数据：(module, key) -> (中文名, 功能域分组, 是否密钥类, 取值提示)
#:
#: 分组名保持少而稳定（AI 模型 / 飞书集成 / 功能开关 / 调度任务 / 外部数据源 /
#: 文档生成 / 报告生成 / 通知与提醒 / 账号与身份），避免每个键自造一组。
SETTING_METADATA: dict[tuple[str, str], tuple[str, str, bool, str | None]] = {
    # ── 账号与身份 ──
    ("identity", "USERNAME_PREFIX"): (
        "本地用户名前缀",
        "账号与身份",
        False,
        "字母前缀，最终用户名 = 前缀 + 6 位自增号，如 YTH000001",
    ),
    ("identity", "AUTO_DISABLE_RESIGNED"): (
        "离职自动停用账号",
        "账号与身份",
        False,
        "启用后飞书同步发现离职即停用账号",
    ),
    ("identity", "H5_LOGIN_ENABLED"): (
        "飞书网页应用免登",
        "账号与身份",
        False,
        "开启后飞书客户端内打开系统自动免登；关闭后前端退回 OAuth 授权跳转",
    ),
    # ── 安全管理 ──
    ("safety", "SAFETY_AI_TEXT_MODEL"): ("隐患文本分析模型", "AI 模型", False, "模型名或 LLM 配置名"),
    ("safety", "SAFETY_AI_VISION_MODEL"): ("隐患图片识别模型", "AI 模型", False, "需支持视觉输入的模型"),
    ("safety", "SAFETY_FEISHU_BITABLE_APP_TOKEN"): (
        "飞书多维表格 App Token",
        "飞书集成",
        True,
        "飞书多维表格 URL 中 base/ 之后的那段",
    ),
    ("safety", "SAFETY_FEISHU_BITABLE_HAZARD_TABLE_ID"): (
        "隐患台账表 ID",
        "飞书集成",
        False,
        "多维表格 URL 中 table= 之后的 table_id",
    ),
    # ── 设备管理 ──
    ("equipment", "EQUIPMENT_FEISHU_WS_ENABLED"): (
        "飞书长连接",
        "功能开关",
        False,
        "启用后设备模块通过长连接接收飞书事件",
    ),
    ("equipment", "MAINTENANCE_PLAN_AUTO_ENABLED"): (
        "自动生成维护计划",
        "功能开关",
        False,
        "按设备维保周期自动生成计划",
    ),
    # ── 能源管理 ──
    ("energy", "ENERGY_AUTO_COLLECT_ENABLED"): (
        "自动采集能耗数据",
        "功能开关",
        False,
        "启用后按计划从能耗平台拉取",
    ),
    ("energy", "ENERGY_BITABLE_AUTO_SYNC_ENABLED"): (
        "多维表格自动同步",
        "功能开关",
        False,
        "每日把能耗数据同步到飞书多维表格",
    ),
    ("energy", "ENERGY_BITABLE_SYNC_HOUR"): ("同步执行小时", "调度任务", False, "0–23 的整数（北京时间）"),
    # ── 人事管理 ──
    ("hr", "FEISHU_BOT_NAME"): ("人事助手 Bot 名称", "飞书集成", False, "展示在飞书会话与卡片上的名称"),
    ("hr", "AI_MODEL"): ("人事助手模型", "AI 模型", False, "模型名或 LLM 配置名"),
    ("hr", "AI_SYSTEM_PROMPT"): ("人事助手 System Prompt", "AI 模型", False, "整段覆盖，留空使用内置提示词"),
    ("hr", "offboarding.enabled"): ("启用离职流程", "离职流程", False, "true/false；关闭后离职流程接口返回 503"),
    ("hr", "offboarding.approval_code"): ("离职审批定义 Code", "离职流程", False, "飞书审批后台的 approval_code"),
    ("hr", "offboarding.feishu_apply_url"): ("飞书离职发起链接", "离职流程", False, "员工自助页跳转飞书申请的 URL"),
    (
        "hr",
        "offboarding.node_mapping",
    ): ("审批节点映射", "离职流程", False, "JSON 对象：{飞书节点名: 标准节点码}"),
    ("hr", "offboarding.node_sla_hours"): ("节点超时时长(小时)", "离职流程", False, "默认 24 小时"),
    ("hr", "offboarding.stuck_threshold_workdays"): ("卡点阈值(工作日)", "离职流程", False, "默认 2 个工作日"),
    ("hr", "offboarding.sync_interval_minutes"): ("同步间隔(分钟)", "离职流程", False, "定时增量拉取间隔，默认 5"),
    (
        "hr",
        "offboarding.account_systems",
    ): ("账号停用系统清单", "离职流程", False, 'JSON 数组，如 ["门禁","飞书","企业微信","ERP"]'),
    (
        "hr",
        "offboarding.require_all_accounts_disabled_before_sign",
    ): ("签字前强校验账号停用", "离职流程", False, "true/false；未停用且无豁免备注时阻断签字"),
    (
        "hr",
        "offboarding.clearance_default_owners",
    ): ("清退默认责任人", "离职流程", False, "JSON：{node_code: {open_id, name}}"),
    (
        "hr",
        "offboarding.after_action_owners",
    ): ("离职后待办默认责任人", "离职流程", False, "JSON：{action_type: {open_id, name}}"),
    (
        "hr",
        "offboarding.certificate_template",
    ): ("离职证明模板文件名", "离职流程", False, "位于 templates/offboarding/ 下"),
    (
        "hr",
        "offboarding.alert_target_fallback_open_id",
    ): ("催办兜底接收人", "离职流程", False, "无当前责任人时发送给该飞书 open_id"),
    # ── 法规追踪 ──
    ("regulatory_tracker", "DAILY_SYNC_CRON"): ("每日同步 Cron", "调度任务", False, "cron 表达式，如 0 2 * * *"),
    ("regulatory_tracker", "CRAWLER_HEADLESS"): ("采集器无头模式", "功能开关", False, "服务器上应保持启用"),
    ("regulatory_tracker", "NMPA_CRAWLER_HEADLESS"): ("NMPA 采集无头模式", "功能开关", False, "服务器上应保持启用"),
    ("regulatory_tracker", "NMPA_API_DISCOVERY_MODE"): (
        "NMPA 接口发现方式",
        "外部数据源",
        False,
        "auto / browser 等，留空用默认",
    ),
    ("regulatory_tracker", "CRAWLER_BROWSERS_PATH"): (
        "浏览器内核路径",
        "外部数据源",
        False,
        "Playwright 浏览器目录；留空用默认路径",
    ),
    ("regulatory_tracker", "CDE_GUIDELINE_URL"): ("CDE 指导原则列表页", "外部数据源", False, "需完整 http(s) 地址"),
    # ── 平台默认模型 ──
    ("core", "AI_VISION_MODEL"): ("默认视觉模型", "AI 模型", False, "未单独指定视觉模型时的兜底"),
    ("core", "LLM_MODEL"): ("默认文本模型", "AI 模型", False, "未单独指定文本模型时的兜底"),
    # ── 系统运维 ──
    ("system", "DISABLED_API_ROUTES"): (
        "已禁用的接口路由",
        "功能开关",
        False,
        "JSON 数组，元素为 {method, route, reason}",
    ),
    # ── 质量 · 偏差台账通知 ──
    ("quality-deviation", "NOTIFY"): (
        "偏差通知开关与接收群",
        "通知与提醒",
        False,
        "JSON：enabled / chat_id / events（flow、ai_done、overdue、weekly、gmp_group）",
    ),
    # ── 研发 · 反应安全评估 ──
    ("research", "SA_LLM_CONFIG_ID"): (
        "模型配置",
        "反应安全评估",
        False,
        "填 LLM 配置名称（系统配置 → AI 模型里的名称）或 id；留空用全局默认活跃配置。"
        "影响物质命名翻译、工艺描述提取、SDS 解析、放热报告解析与报告正文起草。",
    ),
    # ── 质量 · QC 设备台账校准提醒 ──
    ("quality", "QC_EQUIPMENT_EXT_REMIND_DAYS"): (
        "QC设备非实物送外提前提醒天数",
        "通知与提醒",
        False,
        "可选 7 / 15 / 30 / 60 / 90",
    ),
    ("quality", "QC_EQUIPMENT_EXT_PHYSICAL_REMIND_DAYS"): (
        "QC设备实物送外提前提醒天数",
        "通知与提醒",
        False,
        "可选 7 / 15 / 30 / 60 / 90",
    ),
    ("quality", "QC_EQUIPMENT_INT_REMIND_DAYS"): (
        "QC设备内部校准提前提醒天数",
        "通知与提醒",
        False,
        "可选 7 / 15 / 30 / 60 / 90",
    ),
    ("quality", "QC_EQUIPMENT_REMINDER_ENABLED"): (
        "QC设备校准自动提醒开关",
        "通知与提醒",
        False,
        "true / false",
    ),
    ("quality", "QC_EQUIPMENT_DAILY_REMIND_TIME"): (
        "QC设备每日提醒时间",
        "通知与提醒",
        False,
        "HH:MM，如 09:00（Asia/Shanghai）",
    ),
    ("quality", "QC_EQUIPMENT_OVERDUE_REPEAT_FREQ"): (
        "QC设备超期再催频次",
        "通知与提醒",
        False,
        "daily / every_3_days / weekly_mon",
    ),
    ("quality", "QC_EQUIPMENT_CYCLE_DEVIATION_WARN_DAYS"): (
        "QC设备周期偏差提示阈值(天)",
        "通知与提醒",
        False,
        "≥1 的整数，默认 15",
    ),
    # ── 研发 · 文档生成 ──
    ("research", "DOC_GEN_EXTRACT_MODEL"): ("抽取主模型", "文档生成", False, "跑量用的快模型"),
    ("research", "DOC_GEN_FALLBACK_MODEL"): ("抽取兜底模型", "文档生成", False, "主模型重试仍失败后切换"),
    ("research", "DOC_GEN_FACT_EXTRACT_BATCH_SIZE"): ("事实抽取批大小", "文档生成", False, "每批切片数，≥1 的整数"),
    ("research", "DOC_GEN_FACT_EXTRACT_CONCURRENCY"): ("事实抽取并发", "文档生成", False, "并发批次数，≥1 的整数"),
    ("research", "DOC_GEN_KB_SURVEY_CONCURRENCY"): ("知识库摸底并发", "文档生成", False, "并发文档数，≥1 的整数"),
    ("research", "DOC_GEN_LLM_CALL_TIMEOUT_SECONDS"): ("模型调用超时", "文档生成", False, "秒；超时按降级处理"),
    ("research", "DOC_GEN_KB_BACKGROUND_ENRICH_ENABLED"): (
        "知识库后台富化",
        "文档生成",
        False,
        "空闲时补齐切片索引与事实",
    ),
    ("research", "DOC_GEN_KB_BACKGROUND_ENRICH_INTERVAL_SECONDS"): (
        "后台富化休眠间隔",
        "文档生成",
        False,
        "秒；无活可干时休眠多久",
    ),
    ("research", "DOC_GEN_KB_BACKGROUND_ENRICH_MAX_CHUNKS"): (
        "后台富化单轮切片数",
        "文档生成",
        False,
        "≥1 的整数",
    ),
    # ── 研发 · 报告生成 ──
    ("research", "REPORT_GEN_MODEL"): ("报告生成主模型", "报告生成", False, "配置名或模型名，留空用全局默认"),
    ("research", "REPORT_GEN_FALLBACK_MODEL"): ("报告生成兜底模型", "报告生成", False, "留空不切换"),
    ("research", "REPORT_GEN_STRUCTURE_MODEL"): ("母本结构识别模型", "报告生成", False, "留空复用主模型"),
    ("research", "REPORT_GEN_TOOL_MODE"): ("工具协议模式", "报告生成", False, "auto / tools / json"),
    ("research", "REPORT_GEN_DISABLED_TOOLS"): ("停用的工具", "报告生成", False, "逗号分隔，留空=全启用"),
    ("research", "REPORT_GEN_MAX_ROUNDS"): ("最大轮次", "报告生成", False, "≥1 的整数"),
    ("research", "REPORT_GEN_MAX_STEPS"): ("最大步骤数", "报告生成", False, "≥1 的整数"),
    ("research", "REPORT_GEN_KB_TOP_K"): ("知识库检索条数", "报告生成", False, "≥1 的整数"),
    ("research", "REPORT_GEN_LLM_TIMEOUT_SECONDS"): ("单次调用超时", "报告生成", False, "秒"),
    ("research", "REPORT_GEN_TOOL_TIMEOUT_SECONDS"): ("单工具执行超时", "报告生成", False, "秒"),
    ("research", "REPORT_GEN_JOB_TIMEOUT_SECONDS"): ("任务总超时", "报告生成", False, "秒；建议 600–3600"),
    ("research", "REPORT_GEN_EXAMPLES_ENABLED"): (
        "注入人工修正示例",
        "报告生成",
        False,
        "把人工改过的槽位当 few-shot 示例",
    ),
    ("research", "REPORT_GEN_EXAMPLES_LIMIT"): ("示例条数上限", "报告生成", False, "≥1 的整数"),
    ("research", "REPORT_GEN_AGENT_PROMPT"): (
        "正文生成 Prompt",
        "报告生成",
        False,
        "留空用内置；支持 $drug_name 等变量",
    ),
    ("research", "REPORT_GEN_STRUCTURE_PROMPT"): (
        "结构识别 Prompt",
        "报告生成",
        False,
        "留空用内置；支持 $template_name 等变量",
    ),
    # ── PPT 视频讲稿 ──
    ("agent", "AGENT_PPT_VIDEO_SCRIPT_AI_CONFIG_ID"): (
        "讲稿默认模型配置",
        "视频讲稿",
        False,
        "LLM 配置 id；留空用全局默认",
    ),
    ("agent", "AGENT_PPT_VIDEO_SCRIPT_AI_MODEL"): ("讲稿默认模型名", "视频讲稿", False, "模型名，留空用全局默认"),
    ("agent", "AGENT_PPT_VIDEO_SCRIPT_AI_GUIDE"): (
        "讲稿提示词指南",
        "视频讲稿",
        False,
        "整段覆盖，留空使用内置",
    ),
    # ── 仓储入库 ──
    ("warehouse", "WAREHOUSE_BATCH_NO_SEQ_SCOPE"): (
        "厂内批号流水周期",
        "功能开关",
        False,
        "daily 按日重置（20261207001）/ yearly 按年重置（2026001）",
    ),
    ("warehouse", "WAREHOUSE_BATCH_NO_YEAR_DIGITS"): (
        "厂内批号年份位数",
        "功能开关",
        False,
        "4 或 2；修改后只影响新生成的批号",
    ),
    ("warehouse", "WAREHOUSE_BATCH_NO_SEQ_WIDTH"): (
        "厂内批号流水位数",
        "功能开关",
        False,
        "1~6，默认 3；超出位数时按实际位数输出",
    ),
    ("warehouse", "WAREHOUSE_REPORT_MAX_MB"): (
        "单据 OCR 大小上限",
        "上传限制",
        False,
        "单位 MB，默认 20",
    ),
    ("warehouse", "WAREHOUSE_REPORT_ALLOWED_MIME"): (
        "单据 OCR 允许类型",
        "上传限制",
        False,
        "逗号分隔 MIME，默认 PDF/JPG/PNG/WEBP",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_BACKEND"): (
        "请验表存储后端",
        "文件路径",
        False,
        "local 本地挂载；smb 直连共享盘（需运行环境支持）",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_PATH"): (
        "请验表路径",
        "文件路径",
        False,
        "请验表完整路径，未配置时同步接口会明确报错",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_SHEET"): (
        "请验表工作表名",
        "文件路径",
        False,
        "默认「请验表」，不存在时回落活动工作表",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_HEADER_ROW"): (
        "请验表表头行",
        "文件路径",
        False,
        "表头所在行号，默认 1",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_ROW_START"): (
        "请验表数据起始行",
        "文件路径",
        False,
        "数据起始行号，默认 2",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_COLUMN_MAPPING"): (
        "请验表列映射",
        "文件路径",
        False,
        "业务字段到列字母的 JSON，仅写映射列，其余列不动",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_PROTECTED_COLUMNS"): (
        "请验表受保护列",
        "文件路径",
        False,
        "JSON 数组，列出的列拒绝写入",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_BACKUP_DIR"): (
        "请验表备份目录",
        "文件路径",
        False,
        "写前备份位置，留空用系统临时目录",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_ROW_KEY_COLUMN"): (
        "请验表行键列",
        "文件路径",
        False,
        "行唯一键所在列字母，用于定位已有行避免重复写",
    ),
    ("warehouse", "WAREHOUSE_EXCEL_SYNC_MODE"): (
        "Excel→飞书同步模式",
        "同步设置",
        False,
        "platform 由智合写飞书；external 仅监控不写入",
    ),
    ("warehouse", "WAREHOUSE_INBOUND_APP_TOKEN"): (
        "入库多维表 App Token",
        "同步设置",
        False,
        "原料入库飞书多维表 App Token",
    ),
    ("warehouse", "WAREHOUSE_INBOUND_TABLE_ID"): (
        "入库多维表 Table ID",
        "同步设置",
        False,
        "原料入库飞书多维表 Table ID",
    ),
    ("warehouse", "WAREHOUSE_INBOUND_FIELD_MAPPING"): (
        "入库字段映射",
        "同步设置",
        False,
        "业务字段到飞书字段名的 JSON 映射",
    ),
    ("warehouse", "WAREHOUSE_INBOUND_WORKSHOP_MAPPING"): (
        "物料车间映射",
        "同步设置",
        False,
        "物料名称到车间编码的 JSON，用于车间只读范围过滤",
    ),
    ("warehouse", "WAREHOUSE_TANKER_TABLE_ID"): (
        "槽车溶剂多维表 Table ID",
        "同步设置",
        False,
        "槽车溶剂飞书多维表 Table ID，留空则不同步该表",
    ),
    ("warehouse", "WAREHOUSE_TANKER_APP_TOKEN"): (
        "槽车溶剂多维表 App Token",
        "同步设置",
        False,
        "槽车溶剂飞书多维表 App Token，留空复用入库表",
    ),
    ("warehouse", "WAREHOUSE_TANKER_FIELD_MAPPING"): (
        "槽车溶剂字段映射",
        "同步设置",
        False,
        "槽车溶剂表业务字段到飞书字段名的 JSON 映射",
    ),
    # ── 环保管理 ──
    ("environment", "ENV_CARBON_REMINDER_ENABLED"): (
        "活性炭到期提醒开关",
        "通知与提醒",
        False,
        "开启后每日自动扫描并在到期前 30 天、15 天各提醒一次负责人",
    ),
    ("environment", "ENV_CARBON_REMINDER_HOUR"): (
        "活性炭提醒扫描小时",
        "调度任务",
        False,
        "0-23 整数（北京时间），默认 9 点",
    ),
    ("environment", "ENV_WASTE_SYNC_ENABLED"): (
        "危废同步对账开关",
        "飞书集成",
        False,
        "开启后每 10 分钟补偿拉取群消息并与危废多维表格对账",
    ),
    ("environment", "ENV_REPORT_MAX_MB"): (
        "检测报告上传上限（MB）",
        "功能开关",
        False,
        "单份 PDF 检测报告允许上传的最大体积（MB），默认 30",
    ),
}

#: 键名后缀启发式：未登记元数据时，按后缀把明显的凭证类配置标为密钥
_SECRET_TOKENS = ("TOKEN", "SECRET", "PASSWORD", "API_KEY", "APP_KEY", "PRIVATE_KEY")


def _guess_secret(key: str) -> bool:
    upper = key.upper()
    return any(token in upper for token in _SECRET_TOKENS)


_PLATFORM_DOMAINS = frozenset({"identity", "audit", "system", "menu", "permission"})
_OBSOLETE_KEYS = frozenset(
    {
        ("safety", "SAFETY_AI_TEXT_MODEL"),
        ("safety", "SAFETY_AI_VISION_MODEL"),
        ("core", "LLM_MODEL"),
        ("core", "AI_VISION_MODEL"),
        ("hr", "AI_MODEL"),
    }
)
_MODULE_TARGET_MAP = {
    "regulatory_tracker": "registration",
    "docx_translator": "registration",
    "dossier_writer": "registration",
    "quality-deviation": "quality",
}


async def seed_settings():
    """Seed default settings into `core.platform_settings` or each `{module}.module_settings`."""
    from app.core.config_model import PlatformSetting
    from app.shared.module_settings.base import ensure_module_settings_loaded, get_module_settings_model

    ensure_module_settings_loaded()
    async with async_session_factory() as session:
        platform_rows = await session.execute(select(PlatformSetting.module, PlatformSetting.key))
        existing_platform = {(row.module, row.key) for row in platform_rows.fetchall()}

        existing_by_mod: dict[str, set[str]] = {}
        added = 0
        skipped = 0

        for module, key, value, value_type, description in DEFAULT_SETTINGS:
            if (module, key) in _OBSOLETE_KEYS:
                skipped += 1
                continue
            meta = SETTING_METADATA.get((module, key))
            if module in _PLATFORM_DOMAINS:
                if (module, key) in existing_platform:
                    skipped += 1
                    continue
                session.add(
                    PlatformSetting(
                        module=module,
                        key=key,
                        value=value,
                        value_type=value_type,
                        description=description,
                        label=meta[0] if meta else None,
                        group_name=meta[1] if meta else None,
                        is_secret=meta[2] if meta else _guess_secret(key),
                        value_hint=meta[3] if meta else None,
                    )
                )
                existing_platform.add((module, key))
                added += 1
                continue

            target_mod = _MODULE_TARGET_MAP.get(module, module)
            model_cls = get_module_settings_model(target_mod)
            if target_mod not in existing_by_mod:
                mod_rows = await session.execute(select(model_cls.key))
                existing_by_mod[target_mod] = {row[0] for row in mod_rows.fetchall()}

            target_key = "DEVIATION_NOTIFY" if (module == "quality-deviation" and key == "NOTIFY") else key
            if target_key in existing_by_mod[target_mod]:
                skipped += 1
                continue
            session.add(
                model_cls(
                    key=target_key,
                    value=value,
                    value_type=value_type,
                    description=description,
                    label=meta[0] if meta else None,
                    group_name=meta[1] if meta else None,
                    is_secret=meta[2] if meta else _guess_secret(target_key),
                    value_hint=meta[3] if meta else None,
                )
            )
            existing_by_mod[target_mod].add(target_key)
            added += 1

        await session.commit()

        print(f"✓ Seeded {added} new settings, skipped {skipped} existing settings")


async def backfill_metadata() -> None:
    """幂等回填 `core.platform_settings` 与各 `{module}.module_settings` 的展示元数据。"""
    from app.core.config_model import PlatformSetting
    from app.shared.module_settings.base import get_registered_module_settings_models

    async with async_session_factory() as session:
        updated = 0
        guessed_secret = 0
        scanned = 0

        platform_rows = list(
            (await session.execute(select(PlatformSetting).where(~PlatformSetting.is_deleted))).scalars().all()
        )
        for setting in platform_rows:
            scanned += 1
            meta = SETTING_METADATA.get((setting.module, setting.key))
            if meta is not None:
                label, group_name, is_secret, value_hint = meta
                if (
                    setting.label != label
                    or setting.group_name != group_name
                    or setting.is_secret != is_secret
                    or setting.value_hint != value_hint
                ):
                    setting.label = label
                    setting.group_name = group_name
                    setting.is_secret = is_secret
                    setting.value_hint = value_hint
                    updated += 1
            elif not setting.is_secret and _guess_secret(setting.key):
                setting.is_secret = True
                guessed_secret += 1

        for mod_code, model_cls in get_registered_module_settings_models().items():
            rows = list((await session.execute(select(model_cls).where(~model_cls.is_deleted))).scalars().all())
            for setting in rows:
                scanned += 1
                meta = SETTING_METADATA.get((mod_code, setting.key))
                if meta is not None:
                    label, group_name, is_secret, value_hint = meta
                    if (
                        setting.label != label
                        or setting.group_name != group_name
                        or setting.is_secret != is_secret
                        or setting.value_hint != value_hint
                    ):
                        setting.label = label
                        setting.group_name = group_name
                        setting.is_secret = is_secret
                        setting.value_hint = value_hint
                        updated += 1
                elif not setting.is_secret and _guess_secret(setting.key):
                    setting.is_secret = True
                    guessed_secret += 1

        await session.commit()
        print(
            f"✓ Backfilled metadata for {updated} settings, "
            f"guessed {guessed_secret} secret keys, {scanned} rows scanned"
        )


async def main() -> None:
    await seed_settings()
    await backfill_metadata()


if __name__ == "__main__":
    asyncio.run(main())
