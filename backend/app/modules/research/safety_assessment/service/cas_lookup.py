"""化学品 CAS 号查询（PubChem），给物料补 CAS 用。

对应原 safety-assessment 系统的 `cas_lookup.py`。流程：

    物质名称 →（中文先翻英文）→ PubChem 查 CID → 查同义词 → 正则抠 CAS + 校验位

三条与原系统一致的约束：

1. **出口白名单**：只允许访问 PubChem 官方两个域名，其余一律拒绝；
2. **外发需显式许可**：配了 HTTP_PROXY/HTTPS_PROXY，或显式打开
   `RESEARCH_CAS_LOOKUP_ALLOW_DIRECT`，否则直接降级为「未找到」，不会偷偷连公网；
3. **节流**：PubChem 是公共免费接口（官方建议 ≤5 请求/秒），这里每次请求间隔
   `THROTTLE_SECONDS`，同名/同 SMILES 结果进进程内缓存，不重复外发。

与原系统的差异：同步 `requests` 换成异步 `httpx`；批量补全放到异步任务里跑。
"""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from typing import Any
from urllib.parse import quote, urlparse

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.llm import llm_client
from app.core.llm.exceptions import LLMError
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.models import SaReaction
from app.modules.research.safety_assessment.service import llm_config

logger = logging.getLogger(__name__)

#: 允许外发的域名（与域名绑定的 https，杜绝 http 与任意跳板）
ALLOWED_EGRESS_HOSTS = frozenset({"pubchem.ncbi.nlm.nih.gov", "eutils.ncbi.nlm.nih.gov"})

PUBCHEM_BASE_URL = "https://pubchem.ncbi.nlm.nih.gov/rest/pug"

#: 单次请求超时（秒）
REQUEST_TIMEOUT = 10.0
#: 两次外发之间的间隔（秒），避免触发 PubChem 速率限制
THROTTLE_SECONDS = 0.25

#: CAS 号格式：2~7 位 + 2 位 + 1 位校验位
_CAS_PATTERN = re.compile(r"^(\d{2,7})-(\d{2})-(\d)$")
_CHINESE_PATTERN = re.compile(r"[\u4e00-\u9fff]")

#: 常见溶剂/试剂的固定译名，命中就不必调用 LLM
COMMON_ZH_TO_EN: dict[str, str] = {
    "甲醇": "methanol",
    "乙醇": "ethanol",
    "异丙醇": "isopropanol",
    "正丁醇": "1-butanol",
    "水": "water",
    "丙酮": "acetone",
    "丁酮": "2-butanone",
    "乙酸乙酯": "ethyl acetate",
    "乙酸": "acetic acid",
    "醋酸": "acetic acid",
    "二氯甲烷": "dichloromethane",
    "三氯甲烷": "chloroform",
    "氯仿": "chloroform",
    "四氢呋喃": "tetrahydrofuran",
    "甲苯": "toluene",
    "苯": "benzene",
    "二甲苯": "xylene",
    "正己烷": "hexane",
    "庚烷": "heptane",
    "乙腈": "acetonitrile",
    "乙醚": "diethyl ether",
    "吡啶": "pyridine",
    "三乙胺": "triethylamine",
    "二异丙基乙胺": "diisopropylethylamine",
    "盐酸": "hydrochloric acid",
    "硫酸": "sulfuric acid",
    "硝酸": "nitric acid",
    "磷酸": "phosphoric acid",
    "氢氧化钠": "sodium hydroxide",
    "氢氧化钾": "potassium hydroxide",
    "碳酸钠": "sodium carbonate",
    "碳酸氢钠": "sodium bicarbonate",
    "氯化钠": "sodium chloride",
    "氨水": "ammonia",
    "双氧水": "hydrogen peroxide",
    "过氧化氢": "hydrogen peroxide",
}

#: 进程内缓存：name → 结果（含 None，表示查过但没找到）
_cache_by_name: dict[str, dict[str, Any] | None] = {}
#: SMILES → 结果
_cache_by_smiles: dict[str, dict[str, Any] | None] = {}


def is_valid_cas(value: str) -> bool:
    """按 CAS 校验位规则验证（同义词表里混着大量非 CAS 字符串）。"""
    matched = _CAS_PATTERN.match(value.strip())
    if matched is None:
        return False
    body = f"{matched.group(1)}{matched.group(2)}"
    checksum = sum(int(digit) * (index + 1) for index, digit in enumerate(reversed(body)))
    return checksum % 10 == int(matched.group(3))


def extract_cas(values: list[str]) -> str | None:
    """从同义词列表里挑第一个校验通过的 CAS 号。"""
    for value in values:
        if isinstance(value, str) and is_valid_cas(value):
            return value.strip()
    return None


def contains_chinese(text: str) -> bool:
    return bool(_CHINESE_PATTERN.search(text))


def _proxy_url() -> str:
    settings = get_settings()
    return settings.HTTPS_PROXY or settings.HTTP_PROXY or ""


def egress_mode() -> str:
    """proxy / direct / blocked —— 与原有实现保持同一套语义。"""
    if _proxy_url():
        return "proxy"
    if get_settings().RESEARCH_CAS_LOOKUP_ALLOW_DIRECT:
        return "direct"
    return "blocked"


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=REQUEST_TIMEOUT, proxy=_proxy_url() or None)


async def _fetch(url: str, purpose: str, identifier: str) -> httpx.Response | None:
    """带白名单与外发许可的 GET；任何不满足条件的情况都返回 None（降级为未找到）。"""
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_EGRESS_HOSTS:
        logger.warning(
            "cas egress refused: not allowlisted",
            extra={"biz_module": "research", "target": parsed.hostname},
        )
        return None

    mode = egress_mode()
    if mode == "blocked":
        logger.info(
            "cas egress blocked: 未配置代理且 RESEARCH_CAS_LOOKUP_ALLOW_DIRECT 未开启",
            extra={"biz_module": "research", "target": parsed.hostname},
        )
        return None

    logger.info(
        "cas egress sent",
        extra={
            "biz_module": "research",
            "purpose": purpose,
            "host": parsed.hostname,
            "mode": mode,
            "identifier": identifier[:100],
        },
    )
    try:
        async with _client() as client:
            return await client.get(url)
    except httpx.HTTPError as error:
        logger.warning(
            "cas egress failed",
            extra={"biz_module": "research", "purpose": purpose, "reason": str(error)[:200]},
        )
        return None


async def _translate_to_english(name: str) -> str | None:
    """字典里没有的中文名交给 LLM 翻译；失败就当没翻译（不要阻断查询）。"""
    try:
        choice = await llm_config.resolve_llm()
        reply = await llm_client.chat(
            [
                {
                    "role": "system",
                    "content": "你是化学命名助手。把用户给的化学品中文名翻译成 PubChem 能识别的英文通用名，"
                    "只输出英文名本身，不要解释、不要引号。",
                },
                {"role": "user", "content": name},
            ],
            response_format=None,
            max_tokens=50,
            config_id=choice.config_id,
            model_name=choice.model_name,
            feature_name=choice.feature_name,
        )
    except LLMError as error:
        logger.warning(
            "cas name translate failed",
            extra={"biz_module": "research", "reason": str(error)[:200]},
        )
        return None

    text = reply.strip().strip('"“”')
    if not text or contains_chinese(text) or len(text) > 100:
        return None
    return text


def _base_name(name: str) -> str:
    """去掉名称后缀的补充说明，例如「乙醇（无水）」→「乙醇」。"""
    return re.split(r"[（(]", name, maxsplit=1)[0].strip()


async def _cid_by_name(name: str) -> int | None:
    url = f"{PUBCHEM_BASE_URL}/compound/name/{quote(name, safe='')}/cids/JSON"
    response = await _fetch(url, "name-cids", name)
    if response is None or response.status_code != 200:
        return None
    try:
        cids = response.json().get("IdentifierList", {}).get("CID") or []
    except ValueError:
        return None
    return int(cids[0]) if cids else None


async def _cid_by_smiles(smiles: str) -> int | None:
    url = f"{PUBCHEM_BASE_URL}/compound/smiles/{quote(smiles, safe='')}/cids/JSON"
    response = await _fetch(url, "smiles-cids", smiles)
    if response is None or response.status_code != 200:
        return None
    try:
        cids = response.json().get("IdentifierList", {}).get("CID") or []
    except ValueError:
        return None
    return int(cids[0]) if cids else None


async def _synonyms(cid: int) -> list[str]:
    url = f"{PUBCHEM_BASE_URL}/compound/cid/{cid}/synonyms/JSON"
    response = await _fetch(url, "cid-synonyms", str(cid))
    if response is None or response.status_code != 200:
        return []
    try:
        info = response.json().get("InformationList", {}).get("Information") or []
    except ValueError:
        return []
    if not info:
        return []
    return [str(item) for item in (info[0].get("Synonym") or [])]


async def _properties(cid: int) -> dict[str, Any]:
    fields = "IsomericSMILES,MolecularFormula,MolecularWeight,IUPACName"
    url = f"{PUBCHEM_BASE_URL}/compound/cid/{cid}/property/{fields}/JSON"
    response = await _fetch(url, "cid-properties", str(cid))
    if response is None or response.status_code != 200:
        return {}
    try:
        props = (response.json().get("PropertyTable", {}).get("Properties") or [{}])[0]
    except ValueError:
        return {}
    return props if isinstance(props, dict) else {}


def _to_result(name: str, cid: int, cas: str, props: dict[str, Any]) -> dict[str, Any]:
    weight = props.get("MolecularWeight")
    return {
        "cas_number": cas,
        "name": name,
        "name_en": props.get("IUPACName") or None,
        "cid": str(cid),
        "smiles": props.get("SMILES") or props.get("IsomericSMILES") or None,
        "molecular_formula": props.get("MolecularFormula") or None,
        "molecular_weight": float(weight) if weight not in (None, "") else None,
    }


async def lookup_by_name(name: str) -> dict[str, Any] | None:
    """按名称查 CAS；结果（含未找到）写入进程内缓存。"""
    key = name.strip().lower()
    if not key:
        return None
    if key in _cache_by_name:
        return _cache_by_name[key]

    candidates = [name.strip()]
    base = _base_name(name)
    if base and base != name.strip():
        candidates.append(base)

    # 中文名追加英文候选：先查固定词典，没有再问 LLM
    for candidate in list(candidates):
        if contains_chinese(candidate):
            translated = COMMON_ZH_TO_EN.get(candidate) or await _translate_to_english(candidate)
            if translated:
                candidates.append(translated)

    result: dict[str, Any] | None = None
    for candidate in candidates:
        cid = await _cid_by_name(candidate)
        await asyncio.sleep(THROTTLE_SECONDS)
        if cid is None:
            continue

        synonyms = await _synonyms(cid)
        await asyncio.sleep(THROTTLE_SECONDS)
        cas = extract_cas(synonyms)
        if cas is None:
            continue

        props = await _properties(cid)
        await asyncio.sleep(THROTTLE_SECONDS)
        result = _to_result(name, cid, cas, props)
        break

    _cache_by_name[key] = result
    return result


async def lookup_by_cas(cas: str) -> dict[str, Any] | None:
    """按 CAS 查物质的 SMILES 与 IUPAC 名称。

    用途：物料早就有 CAS（历史数据），但当时没存结构式——补结构式时不用再猜名字。
    """
    key = (cas or "").strip().upper()
    if not is_valid_cas(key):
        return None
    cache_key = f"cas:{key}"
    if cache_key in _cache_by_name:
        return _cache_by_name[cache_key]

    result: dict[str, Any] | None = None
    cid = await _cid_by_name(key)
    await asyncio.sleep(THROTTLE_SECONDS)
    if cid is not None:
        props = await _properties(cid)
        await asyncio.sleep(THROTTLE_SECONDS)
        result = _to_result(key, cid, key, props)

    _cache_by_name[cache_key] = result
    return result


async def lookup_by_smiles(smiles: str) -> dict[str, Any] | None:
    """按 SMILES 查 CAS（结构文件解析出的物质更准，优先用它）。"""
    key = smiles.strip()
    if not key:
        return None
    if key in _cache_by_smiles:
        return _cache_by_smiles[key]

    cid = await _cid_by_smiles(key)
    await asyncio.sleep(THROTTLE_SECONDS)
    result: dict[str, Any] | None = None
    if cid is not None:
        synonyms = await _synonyms(cid)
        await asyncio.sleep(THROTTLE_SECONDS)
        cas = extract_cas(synonyms)
        if cas is not None:
            props = await _properties(cid)
            await asyncio.sleep(THROTTLE_SECONDS)
            result = _to_result(key, cid, cas, props)

    _cache_by_smiles[key] = result
    return result


def cache_stats() -> dict[str, int]:
    return {"name": len(_cache_by_name), "smiles": len(_cache_by_smiles)}


def clear_cache() -> None:
    _cache_by_name.clear()
    _cache_by_smiles.clear()


async def fill_missing_cas(db: AsyncSession, reaction: SaReaction, user_id: str | None = None) -> dict[str, Any]:
    """给该反应里没有 CAS 的物料补号；查不到的保持空白，不写假数据。"""
    materials = await repo.list_materials(db, reaction.id)

    def needs_work(row: Any) -> bool:
        """缺 CAS，或虽有 CAS 但缺结构式/IUPAC —— 两者都值得再查一次。"""
        if not (row.name or "").strip() and not (row.cas_number or "").strip():
            return False
        if not (row.cas_number or "").strip():
            return True
        return not (row.smiles or "").strip() or not (row.iupac_name or "").strip()

    targets = [row for row in materials if needs_work(row)]

    found = 0
    not_found = 0
    failed = 0
    for row in targets:
        try:
            # 有 CAS 的按 CAS 查（最准）；没有 CAS 但有 SMILES 的按结构查（次准，
            # 内部代号 C5H11N 这类名称查不到，结构一定查得到）；都没有才退回按名称。
            if (row.cas_number or "").strip() and (not (row.smiles or "").strip() or not (row.iupac_name or "")):
                info = await lookup_by_cas(row.cas_number or "")
            elif (row.smiles or "").strip():
                info = await lookup_by_smiles(row.smiles or "")
            else:
                info = await lookup_by_name(row.name)
            if info and (info.get("cas_number") or info.get("smiles")):
                if not (row.cas_number or "").strip() and info.get("cas_number"):
                    row.cas_number = info["cas_number"]
                if not row.molecular_formula and info.get("molecular_formula"):
                    row.molecular_formula = info["molecular_formula"]
                if row.molecular_weight is None and info.get("molecular_weight") is not None:
                    row.molecular_weight = info["molecular_weight"]
                if not row.smiles and info.get("smiles"):
                    row.smiles = str(info["smiles"])[:1000]
                if not row.iupac_name and info.get("name_en"):
                    row.iupac_name = str(info["name_en"])[:500]
                row.updated_by = uuid.UUID(user_id) if user_id else None
                found += 1
            else:
                not_found += 1
        except Exception:  # noqa: BLE001 - 单条物料失败不能中断整个后台任务
            failed += 1
            logger.exception(
                "cas lookup row failed",
                extra={
                    "biz_module": "research",
                    "reaction_id": str(reaction.id),
                    "material_id": str(getattr(row, "id", "")),
                    "material_name": getattr(row, "name", None),
                },
            )
            continue

    await db.flush()
    logger.info(
        "cas lookup finished",
        extra={
            "biz_module": "research",
            "reaction_id": str(reaction.id),
            "candidates": len(targets),
            "found": found,
            "not_found": not_found,
            "failed": failed,
            "egress_mode": egress_mode(),
        },
    )
    # 顺手把「K2CO3」这类分子式名换成中文（PubChem 只给英文 IUPAC，中文名靠法规清单+内置字典）
    from app.modules.research.safety_assessment.service import name_zh

    translated = await name_zh.backfill_names(db, reaction.id, user_id)

    return {
        "reaction_id": str(reaction.id),
        "candidates": len(targets),
        "found": found,
        "not_found": not_found,
        "renamed": translated["renamed"],
        "egress_mode": egress_mode(),
    }
