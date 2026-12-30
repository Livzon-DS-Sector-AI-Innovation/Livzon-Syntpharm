"""一次性幂等回填脚本：将升级前旧 `.env` 中的非 AI 配置无损导入数据库设置表。

用途：
    在升级部署执行 `alembic upgrade head` 后、切流量前运行，把原存于 `.env` 的
    非登录飞书机器人凭证（自动加密并防重加密）、Bitable 表 ID/app token、HR 审批回调密钥、
    平台运行时参数与能耗同步小时导入各自 `{module}.module_settings` / `core.platform_settings`，
    保障升级后非 AI 业务零中断。

用法：
    uv run python scripts/migration/import_env_to_settings.py --env-file ../.env --dry-run
    uv run python scripts/migration/import_env_to_settings.py --env-file ../.env
"""

from __future__ import annotations

import argparse
import asyncio
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy import select

from app.core.config_model import PlatformSetting
from app.core.database import async_session_factory
from app.shared.module_settings.base import ensure_module_settings_loaded, get_module_settings_model
from app.shared.module_settings.service import ensure_encrypted_secret


@dataclass(frozen=True)
class EnvMapping:
    env_key: str
    target_scope: str  # "platform" or business module_code
    domain_or_key: str  # for platform: domain; for module: setting key
    platform_key: str = ""  # only used when target_scope == "platform"
    is_secret: bool = False


MAPPINGS: tuple[EnvMapping, ...] = (
    # Platform runtime settings (core.platform_settings)
    EnvMapping("LOGIN_MAX_FAILURES", "platform", "identity", "LOGIN_MAX_FAILURES"),
    EnvMapping("LOGIN_LOCKOUT_SECONDS", "platform", "identity", "LOGIN_LOCKOUT_SECONDS"),
    EnvMapping("JWT_EXPIRE_SECONDS", "platform", "identity", "JWT_EXPIRE_SECONDS"),
    EnvMapping("FEISHU__PLATFORM__SYNC_ROOT_DEPT_ID", "platform", "identity", "FEISHU_SYNC_ROOT_DEPT_ID"),
    EnvMapping("FEISHU__PLATFORM__SYNC_MEMBER_DEPT_ID", "platform", "identity", "FEISHU_SYNC_MEMBER_DEPT_ID"),
    EnvMapping("FEISHU__PLATFORM__BOT_NAME", "platform", "identity", "FEISHU_BOT_NAME"),
    EnvMapping("AUDIT_RETENTION_DAYS", "platform", "audit", "AUDIT_RETENTION_DAYS"),
    EnvMapping("AUDIT_CLEANUP_ENABLED", "platform", "audit", "AUDIT_CLEANUP_ENABLED"),
    EnvMapping("ACCESS_EVENT_RETENTION_DAYS", "platform", "audit", "ACCESS_EVENT_RETENTION_DAYS"),
    EnvMapping("ACCESS_EVENT_TRACKING_ENABLED", "platform", "audit", "ACCESS_EVENT_TRACKING_ENABLED"),
    EnvMapping("MAX_UPLOAD_SIZE_MB", "platform", "system", "MAX_UPLOAD_SIZE_MB"),
    # HR module settings
    EnvMapping("FEISHU__HR__CREDENTIALS__APP_ID", "hr", "FEISHU_HR_APP_ID"),
    EnvMapping("FEISHU__HR__CREDENTIALS__APP_SECRET", "hr", "FEISHU_HR_APP_SECRET", is_secret=True),
    EnvMapping("FEISHU__TRAINING__CREDENTIALS__APP_ID", "hr", "FEISHU_TRAINING_APP_ID"),
    EnvMapping("FEISHU__TRAINING__CREDENTIALS__APP_SECRET", "hr", "FEISHU_TRAINING_APP_SECRET", is_secret=True),
    EnvMapping("HR_FEISHU_APPROVAL_ENCRYPT_KEY", "hr", "FEISHU_APPROVAL_ENCRYPT_KEY", is_secret=True),
    EnvMapping("HR_FEISHU_APPROVAL_VERIFICATION_TOKEN", "hr", "FEISHU_APPROVAL_VERIFICATION_TOKEN", is_secret=True),
    EnvMapping("FEISHU__HR_BITABLE__APP_TOKEN", "hr", "FEISHU_BITABLE_APP_TOKEN", is_secret=True),
    EnvMapping("FEISHU__HR_BITABLE__EMPLOYEE_TABLE_ID", "hr", "FEISHU_BITABLE_EMPLOYEE_TABLE_ID"),
    EnvMapping("FEISHU__HR_BITABLE__DEPARTMENT_TABLE_ID", "hr", "FEISHU_BITABLE_DEPARTMENT_TABLE_ID"),
    EnvMapping("FEISHU__HR_BITABLE__OFFBOARDING_TABLE_ID", "hr", "FEISHU_BITABLE_OFFBOARDING_TABLE_ID"),
    EnvMapping("FEISHU__HR_BITABLE__APPROVAL_TABLE_ID", "hr", "FEISHU_BITABLE_APPROVAL_TABLE_ID"),
    EnvMapping("FEISHU__HR_BITABLE__CANDIDATE_APP_TOKEN", "hr", "FEISHU_BITABLE_CANDIDATE_APP_TOKEN", is_secret=True),
    EnvMapping("FEISHU__HR_BITABLE__CANDIDATE_TABLE_ID", "hr", "FEISHU_BITABLE_CANDIDATE_TABLE_ID"),
    EnvMapping(
        "FEISHU__TRAINING__BITABLE_TRAINING_NOTIFICATION_APP_TOKEN",
        "hr",
        "FEISHU_TRAINING_NOTIFICATION_APP_TOKEN",
        is_secret=True,
    ),
    EnvMapping(
        "FEISHU__TRAINING__BITABLE_TRAINING_NOTIFICATION_TABLE_ID",
        "hr",
        "FEISHU_TRAINING_NOTIFICATION_TABLE_ID",
    ),
    EnvMapping(
        "FEISHU__TRAINING__BITABLE_MATERIAL_BOM_APP_TOKEN",
        "hr",
        "FEISHU_TRAINING_MATERIAL_BOM_APP_TOKEN",
        is_secret=True,
    ),
    EnvMapping("FEISHU__TRAINING__BITABLE_MATERIAL_BOM_TABLE_ID", "hr", "FEISHU_TRAINING_MATERIAL_BOM_TABLE_ID"),
    # Safety module settings
    EnvMapping("FEISHU__SAFETY__CREDENTIALS__APP_ID", "safety", "FEISHU_SAFETY_APP_ID"),
    EnvMapping("FEISHU__SAFETY__CREDENTIALS__APP_SECRET", "safety", "FEISHU_SAFETY_APP_SECRET", is_secret=True),
    EnvMapping("FEISHU__PLATFORM__SAFETY_CHAT_ID", "safety", "FEISHU_CHAT_ID"),
    EnvMapping("FEISHU__SAFETY__BITABLE_APP_TOKEN", "safety", "SAFETY_FEISHU_BITABLE_APP_TOKEN", is_secret=True),
    EnvMapping("FEISHU__SAFETY__HAZARD_TABLE_ID", "safety", "SAFETY_FEISHU_BITABLE_HAZARD_TABLE_ID"),
    # Equipment module settings
    EnvMapping("FEISHU__EQUIPMENT__CREDENTIALS__APP_ID", "equipment", "FEISHU_EQUIPMENT_APP_ID"),
    EnvMapping(
        "FEISHU__EQUIPMENT__CREDENTIALS__APP_SECRET",
        "equipment",
        "FEISHU_EQUIPMENT_APP_SECRET",
        is_secret=True,
    ),
    EnvMapping("FEISHU__EQUIPMENT__WS_ENABLED", "equipment", "EQUIPMENT_FEISHU_WS_ENABLED"),
    EnvMapping("FEISHU__PLATFORM__EQUIPMENT_DEPT_ID", "equipment", "FEISHU_DEPT_ID"),
    EnvMapping("FEISHU__PLATFORM__EQUIPMENT_CHAT_ID", "equipment", "FEISHU_CHAT_ID"),
    # Energy module settings
    EnvMapping("FEISHU__ENERGY__APP_TOKEN", "energy", "FEISHU_ENERGY_APP_TOKEN", is_secret=True),
    EnvMapping("FEISHU__ENERGY__WORKSHOP_TABLE_ID", "energy", "FEISHU_ENERGY_WORKSHOP_TABLE_ID"),
    EnvMapping("FEISHU__ENERGY__MONTHLY_TABLE_ID", "energy", "FEISHU_ENERGY_MONTHLY_TABLE_ID"),
    EnvMapping("FEISHU__ENERGY__ALERT_APP_TOKEN", "energy", "FEISHU_ENERGY_ALERT_APP_TOKEN", is_secret=True),
    EnvMapping("FEISHU__ENERGY__DAILY_SYNC_HOUR", "energy", "ENERGY_BITABLE_DAILY_SYNC_HOUR"),
    # Production module settings
    EnvMapping("FEISHU__PRODUCT__CREDENTIALS__APP_ID", "production", "FEISHU_PRODUCT_APP_ID"),
    EnvMapping("FEISHU__PRODUCT__CREDENTIALS__APP_SECRET", "production", "FEISHU_PRODUCT_APP_SECRET", is_secret=True),
    EnvMapping("FEISHU__PRODUCT__BITABLE_APP_TOKEN", "production", "FEISHU_PRODUCT_BITABLE_APP_TOKEN", is_secret=True),
    EnvMapping("FEISHU__PRODUCT__BITABLE_TABLE_ID", "production", "FEISHU_PRODUCT_BITABLE_TABLE_ID"),
    EnvMapping(
        "FEISHU__PRODUCT__BITABLE_OUTPUT_APP_TOKEN",
        "production",
        "FEISHU_PRODUCT_OUTPUT_APP_TOKEN",
        is_secret=True,
    ),
    EnvMapping("FEISHU__PRODUCT__BITABLE_OUTPUT_TABLE_ID", "production", "FEISHU_PRODUCT_OUTPUT_TABLE_ID"),
)


async def import_env(env_file: Path, *, dry_run: bool, overwrite: bool) -> None:
    if not env_file.is_file():
        raise FileNotFoundError(f"找不到环境文件：{env_file}")

    ensure_module_settings_loaded()
    raw_env = {k: (v or "").strip() for k, v in dotenv_values(env_file).items() if k}

    stats: dict[str, dict[str, list[str]]] = defaultdict(lambda: {"written": [], "encrypted": [], "skipped": []})

    async with async_session_factory() as db:
        for mapping in MAPPINGS:
            raw_val = raw_env.get(mapping.env_key, "")
            if not raw_val:
                continue

            if mapping.target_scope == "platform":
                row = (
                    await db.execute(
                        select(PlatformSetting).where(
                            PlatformSetting.module == mapping.domain_or_key,
                            PlatformSetting.key == mapping.platform_key,
                            PlatformSetting.is_deleted.is_(False),
                        )
                    )
                ).scalar_one_or_none()
                label_key = f"{mapping.domain_or_key}/{mapping.platform_key}"
                if row is None:
                    stats["platform"]["skipped"].append(f"{label_key} (行不存在)")
                    continue
                if row.value and not overwrite:
                    stats["platform"]["skipped"].append(label_key)
                    continue
                if not dry_run:
                    row.value = ensure_encrypted_secret(raw_val) if mapping.is_secret else raw_val
                stats["platform"]["encrypted" if mapping.is_secret else "written"].append(label_key)
                continue

            model_cls = get_module_settings_model(mapping.target_scope)
            row_mod = (
                await db.execute(
                    select(model_cls).where(
                        model_cls.key == mapping.domain_or_key,
                        model_cls.is_deleted.is_(False),
                    )
                )
            ).scalar_one_or_none()
            if row_mod is None:
                stats[mapping.target_scope]["skipped"].append(f"{mapping.domain_or_key} (行不存在)")
                continue
            if row_mod.value and not overwrite:
                stats[mapping.target_scope]["skipped"].append(mapping.domain_or_key)
                continue
            if not dry_run:
                row_mod.value = ensure_encrypted_secret(raw_val) if mapping.is_secret else raw_val
            stats[mapping.target_scope]["encrypted" if mapping.is_secret else "written"].append(mapping.domain_or_key)

        if not dry_run:
            await db.commit()

    mode_label = "DRY-RUN（未落库）" if dry_run else "已提交落库"
    print(f"\n=== .env 非 AI 配置回填汇总 [{mode_label}] ===")
    for scope in sorted(stats):
        bucket = stats[scope]
        print(
            f"- {scope}: 写入={len(bucket['written'])}, 加密写入={len(bucket['encrypted'])}, "
            f"跳过={len(bucket['skipped'])}"
        )
        if bucket["written"]:
            print(f"    写入键: {', '.join(bucket['written'])}")
        if bucket["encrypted"]:
            print(f"    加密键: {', '.join(bucket['encrypted'])}")
        if bucket["skipped"]:
            print(f"    跳过键: {', '.join(bucket['skipped'])}")


def main() -> None:
    parser = argparse.ArgumentParser(description="将旧 .env 非 AI 运行时配置幂等导入数据库设置表")
    parser.add_argument("--env-file", type=Path, required=True, help="旧 .env 文件路径")
    parser.add_argument("--dry-run", action="store_true", help="仅预演统计，不写入数据库")
    parser.add_argument("--overwrite", action="store_true", help="覆盖数据库中已有非空值（默认跳过已有值）")
    args = parser.parse_args()
    asyncio.run(import_env(args.env_file, dry_run=args.dry_run, overwrite=args.overwrite))


if __name__ == "__main__":
    main()
