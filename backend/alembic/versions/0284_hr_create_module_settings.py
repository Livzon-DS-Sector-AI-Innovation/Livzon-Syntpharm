"""create hr.module_settings, migrate core/hr.system_settings rows and drop dead vehicle keys

1. 创建 hr.module_settings；
2. 幂等拷贝 core.module_settings 中 module='hr' 的行（排除旧 AI_MODEL，由功能选择键取代）；
3. 迁入 hr.system_settings 中的 HR/training 机器人凭证（检测 fernet:v1: 防双重加密，空值跳过加密保 CI 安全）；
   旧 AI_MODEL 若能匹配 core.llm_configs 系统目录模型清单则携带生成 AI_EXAM_AI_CONFIG，否则留空；
   丢弃已下线的 vehicle 凭证键与重复的 platform 凭证键后 DROP hr.system_settings；
4. 种 HR AI 功能组、Bitable、飞书审批回调与培训机器人设置键。

Revision ID: 0284_hr_create_module_settings
Revises: 0283_quality_create_module_settings
Create Date: 2026-12-26
"""

from collections.abc import Sequence
import json
import os
import uuid

import sqlalchemy as sa
from cryptography.fernet import Fernet

from alembic import op

revision: str = "0284_hr_create_module_settings"
down_revision: str | None = "0283_quality_create_module_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_ENCRYPTED_PREFIX = "fernet:v1:"

# (key, label, value_type, group_name, is_secret, value_hint, description)
_HR_SEEDS: tuple[tuple[str, str, str, str, bool, str | None, str], ...] = (
    ("AI_EXAM_AI_CONFIG", "AI 试题生成模型", "llm_choice", "AI 模型选择", False, "text", "HR AI 试题生成所选文本模型配置"),
    (
        "TURNOVER_ANALYSIS_AI_CONFIG",
        "离职分析模型",
        "llm_choice",
        "AI 模型选择",
        False,
        "text",
        "HR 人员离职率分析所选文本模型配置",
    ),
    ("FEISHU_HR_APP_ID", "HR 飞书机器人 App ID", "string", "飞书配置", False, None, "HR 组织同步/机器人独立应用 App ID"),
    (
        "FEISHU_HR_APP_SECRET",
        "HR 飞书机器人 App Secret",
        "string",
        "飞书配置",
        True,
        None,
        "HR 组织同步/机器人独立应用 App Secret（加密存储）",
    ),
    (
        "FEISHU_TRAINING_APP_ID",
        "培训飞书机器人 App ID",
        "string",
        "飞书配置",
        False,
        None,
        "HR 培训业务飞书机器人 App ID",
    ),
    (
        "FEISHU_TRAINING_APP_SECRET",
        "培训飞书机器人 App Secret",
        "string",
        "飞书配置",
        True,
        None,
        "HR 培训业务飞书机器人 App Secret（加密存储）",
    ),
    (
        "FEISHU_APPROVAL_ENCRYPT_KEY",
        "飞书审批回调 Encrypt Key",
        "string",
        "飞书配置",
        True,
        None,
        "HR 飞书审批完成事件回调加密密钥（加密存储）",
    ),
    (
        "FEISHU_APPROVAL_VERIFICATION_TOKEN",
        "飞书审批回调 Verification Token",
        "string",
        "飞书配置",
        True,
        None,
        "HR 飞书审批完成事件回调校验 Token（加密存储）",
    ),
    ("FEISHU_BITABLE_APP_TOKEN", "HR 多维表格 App Token", "string", "飞书多维表格", True, None, "HR 员工/部门/审批多维表格 App Token"),
    ("FEISHU_BITABLE_EMPLOYEE_TABLE_ID", "员工台账表 ID", "string", "飞书多维表格", False, None, "HR 员工多维表格 Table ID"),
    ("FEISHU_BITABLE_DEPARTMENT_TABLE_ID", "部门台账表 ID", "string", "飞书多维表格", False, None, "HR 部门多维表格 Table ID"),
    ("FEISHU_BITABLE_OFFBOARDING_TABLE_ID", "离职台账表 ID", "string", "飞书多维表格", False, None, "HR 离职多维表格 Table ID"),
    ("FEISHU_BITABLE_APPROVAL_TABLE_ID", "审批记录表 ID", "string", "飞书多维表格", False, None, "HR 审批记录多维表格 Table ID"),
    ("FEISHU_BITABLE_CANDIDATE_APP_TOKEN", "候选人多维表格 App Token", "string", "飞书多维表格", True, None, "招聘候选人多维表格 App Token"),
    ("FEISHU_BITABLE_CANDIDATE_TABLE_ID", "候选人台账表 ID", "string", "飞书多维表格", False, None, "招聘候选人多维表格 Table ID"),
    (
        "FEISHU_TRAINING_NOTIFICATION_APP_TOKEN",
        "培训通知多维表格 App Token",
        "string",
        "飞书多维表格",
        True,
        None,
        "培训通知多维表格 App Token",
    ),
    (
        "FEISHU_TRAINING_NOTIFICATION_TABLE_ID",
        "培训通知表 ID",
        "string",
        "飞书多维表格",
        False,
        None,
        "培训通知多维表格 Table ID",
    ),
    (
        "FEISHU_TRAINING_MATERIAL_BOM_APP_TOKEN",
        "培训物料 BOM 多维表格 App Token",
        "string",
        "飞书多维表格",
        True,
        None,
        "培训物料 BOM 多维表格 App Token",
    ),
    (
        "FEISHU_TRAINING_MATERIAL_BOM_TABLE_ID",
        "培训物料 BOM 表 ID",
        "string",
        "飞书多维表格",
        False,
        None,
        "培训物料 BOM 多维表格 Table ID",
    ),
)

_HR_LEGACY_KEY_MAP: dict[str, tuple[str, bool]] = {
    "FEISHU__HR__CREDENTIALS__APP_ID": ("FEISHU_HR_APP_ID", False),
    "FEISHU__HR__CREDENTIALS__APP_SECRET": ("FEISHU_HR_APP_SECRET", True),
    "FEISHU__TRAINING__CREDENTIALS__APP_ID": ("FEISHU_TRAINING_APP_ID", False),
    "FEISHU__TRAINING__CREDENTIALS__APP_SECRET": ("FEISHU_TRAINING_APP_SECRET", True),
    "FEISHU_TRAINING_APP_ID": ("FEISHU_TRAINING_APP_ID", False),
    "FEISHU_TRAINING_APP_SECRET": ("FEISHU_TRAINING_APP_SECRET", True),
}


def _ensure_encrypted(value: str) -> str:
    """防双重加密，空值直接返回空串以保障无 ENCRYPTION_KEY 的 CI 环境通过。"""
    if not value:
        return ""
    if value.startswith(_ENCRYPTED_PREFIX):
        return value
    raw_key = os.getenv("ENCRYPTION_KEY", "").strip()
    if not raw_key:
        return value
    fernet = Fernet(raw_key.encode())
    return f"{_ENCRYPTED_PREFIX}{fernet.encrypt(value.encode()).decode()}"


def _match_central_model(conn: sa.Connection, model_name: str) -> str:
    """若旧 AI_MODEL 能匹配 core.llm_configs 中某条系统 text 配置的模型清单，则返回 llm_choice JSON。"""
    target = model_name.strip()
    if not target:
        return ""
    rows = conn.execute(
        sa.text(
            """
            SELECT id::text, available_models, model_name
            FROM core.llm_configs
            WHERE visibility = 'system' AND config_type = 'text' AND is_deleted = false
            ORDER BY created_at ASC
            """
        )
    ).all()
    for cfg_id, avail, legacy_model in rows:
        models: list[str] = []
        if isinstance(avail, list):
            models = [str(m).strip() for m in avail if str(m).strip()]
        elif isinstance(avail, str) and avail.strip():
            try:
                parsed = json.loads(avail)
                if isinstance(parsed, list):
                    models = [str(m).strip() for m in parsed if str(m).strip()]
            except ValueError:
                pass
        elif legacy_model:
            models = [str(legacy_model).strip()]
        if target in models:
            return json.dumps({"config_id": cfg_id, "model_name": target}, ensure_ascii=False)
    return ""


def upgrade() -> None:
    op.create_table(
        "module_settings",
        sa.Column("key", sa.String(length=100), nullable=False, comment="Setting key (e.g., PPT_GEN_AI_CONFIG)"),
        sa.Column(
            "value",
            sa.Text(),
            server_default="",
            nullable=False,
            comment="Setting value (string / JSON / encrypted secret)",
        ),
        sa.Column(
            "value_type",
            sa.String(length=20),
            server_default="string",
            nullable=False,
            comment="Type hint: string, int, float, bool, json, llm_choice",
        ),
        sa.Column("description", sa.Text(), nullable=True, comment="Human-readable description for UI display"),
        sa.Column(
            "label",
            sa.String(length=100),
            nullable=True,
            comment="配置项中文名（未回填时界面回退显示 key）",
        ),
        sa.Column(
            "group_name",
            sa.String(length=50),
            nullable=True,
            comment="功能域分组名（如 AI 模型选择 / 飞书配置 / 运行参数）",
        ),
        sa.Column(
            "is_secret",
            sa.Boolean(),
            server_default="false",
            nullable=False,
            comment="是否密钥类配置（加密落库、列表仅返回掩码）",
        ),
        sa.Column(
            "value_hint",
            sa.String(length=200),
            nullable=True,
            comment="取值提示 / 取值范围（对 llm_choice 可存 text 或 vision）",
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default="false", nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        schema="hr",
        comment="HR module runtime settings",
    )
    op.create_index(
        op.f("ix_hr_module_settings_key"),
        "module_settings",
        ["key"],
        unique=True,
        schema="hr",
    )

    # 1. 种全部 HR 标准键（先建好元数据骨架）
    for key, label, vtype, grp, is_sec, hint, desc in _HR_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO hr.module_settings (
                    id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    :id, :key, '', :vtype, :desc, :label, :grp, :is_sec, :hint, false
                )
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(
                id=uuid.uuid4(),
                key=key,
                vtype=vtype,
                desc=desc,
                label=label,
                grp=grp,
                is_sec=is_sec,
                hint=hint,
            )
        )

    # 2. 拷贝 core.module_settings 中 module='hr' 行（排除旧 AI_MODEL）
    op.execute(
        sa.text(
            """
            INSERT INTO hr.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            FROM core.module_settings
            WHERE module = 'hr' AND key <> 'AI_MODEL' AND is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    # 3. 迁入 hr.system_settings（保留 HR/training 凭证，AI_MODEL 若能匹配目录则携带；丢弃死 vehicle 与重复 platform 键）
    conn = op.get_bind()
    legacy_rows = conn.execute(sa.text("SELECT key, value FROM hr.system_settings")).all()
    legacy_kv = {str(k): str(v or "") for k, v in legacy_rows}

    for old_key, (new_key, is_secret) in _HR_LEGACY_KEY_MAP.items():
        raw_val = legacy_kv.get(old_key, "").strip()
        if not raw_val:
            continue
        stored = _ensure_encrypted(raw_val) if is_secret else raw_val
        conn.execute(
            sa.text("UPDATE hr.module_settings SET value = :val WHERE key = :k AND value = ''"),
            {"val": stored, "k": new_key},
        )

    old_ai_model = legacy_kv.get("AI_MODEL", "").strip()
    if old_ai_model:
        matched_json = _match_central_model(conn, old_ai_model)
        if matched_json:
            conn.execute(
                sa.text("UPDATE hr.module_settings SET value = :val WHERE key = 'AI_EXAM_AI_CONFIG'"),
                {"val": matched_json},
            )

    op.drop_table("system_settings", schema="hr")


def downgrade() -> None:
    op.create_table(
        "system_settings",
        sa.Column("key", sa.String(length=128), primary_key=True),
        sa.Column("value", sa.Text(), nullable=False, server_default=""),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema="hr",
    )
    conn = op.get_bind()
    reverse_map = {
        "FEISHU_HR_APP_ID": "FEISHU__HR__CREDENTIALS__APP_ID",
        "FEISHU_HR_APP_SECRET": "FEISHU__HR__CREDENTIALS__APP_SECRET",
        "FEISHU_TRAINING_APP_ID": "FEISHU__TRAINING__CREDENTIALS__APP_ID",
        "FEISHU_TRAINING_APP_SECRET": "FEISHU__TRAINING__CREDENTIALS__APP_SECRET",
    }
    rows = conn.execute(
        sa.text("SELECT key, value FROM hr.module_settings WHERE is_deleted = false")
    ).all()
    for k, v in rows:
        if k in reverse_map and v:
            conn.execute(
                sa.text(
                    "INSERT INTO hr.system_settings (key, value) VALUES (:k, :v) ON CONFLICT (key) DO NOTHING"
                ),
                {"k": reverse_map[k], "v": v},
            )
        elif k == "AI_EXAM_AI_CONFIG" and v:
            try:
                parsed = json.loads(v)
                model = str(parsed.get("model_name") or "").strip() if isinstance(parsed, dict) else ""
            except ValueError:
                model = ""
            if model:
                conn.execute(
                    sa.text(
                        "INSERT INTO hr.system_settings (key, value) VALUES ('AI_MODEL', :v) "
                        "ON CONFLICT (key) DO NOTHING"
                    ),
                    {"v": model},
                )

    op.drop_index(op.f("ix_hr_module_settings_key"), table_name="module_settings", schema="hr")
    op.drop_table("module_settings", schema="hr")
