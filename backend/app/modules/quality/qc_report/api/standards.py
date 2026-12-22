"""品种下的质量标准维护接口。

标准是 CQA 隔离的边界：每个标准各自维护「哪些项目纳入 CQA」，
CPV 侧按品种绑定的标准读取，因此 ChP 与 USP 可以有完全不同的考察项。
"""

from __future__ import annotations

import json
import re
import uuid

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import RequiredUser
from app.core.exceptions import AppException
from app.modules.quality.qc_report.schemas import (
    QcItemAliasApiResponse,
    QcItemAliasCreate,
    QcItemAliasListApiResponse,
    QcItemAliasResponse,
    QcStandardApiResponse,
    QcStandardBundlePreviewApiResponse,
    QcStandardCqaItemsUpdate,
    QcStandardCreate,
    QcStandardDeleteImpactApiResponse,
    QcStandardImportApiResponse,
    QcStandardImportResponse,
    QcStandardListApiResponse,
    QcStandardPreviewApiResponse,
    QcStandardPreviewItem,
    QcStandardPreviewResponse,
    QcStandardUpdate,
)
from app.modules.quality.qc_report.service import standard_manage as service
from app.platform.permission.deps import PermissionContext, require_permission


def _parse_ignored_columns(raw: str | None) -> list[str] | None:
    """解析要忽略的结果表列（JSON 数组，元素为列字母）。"""
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AppException(status_code=400, message="忽略列格式不正确") from exc
    if not isinstance(parsed, list):
        raise AppException(status_code=400, message="忽略列格式不正确")
    return [str(item) for item in parsed]


def _parse_manual_limits(raw: str | None) -> dict[str, dict[str, str]] | None:
    """解析手填的三层考核标准：{列字母: {legal_text, internal_text, sigma_text}}。"""
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AppException(status_code=400, message="手填标准格式不正确") from exc
    if not isinstance(parsed, dict):
        raise AppException(status_code=400, message="手填标准格式不正确")
    result: dict[str, dict[str, str]] = {}
    for letter, layers in parsed.items():
        if not isinstance(layers, dict):
            raise AppException(status_code=400, message="手填标准格式不正确")
        result[str(letter)] = {str(key): str(value) for key, value in layers.items() if value is not None}
    return result


_COLUMN_LETTER_RE = re.compile(r"^[A-Za-z]{1,2}$")


def _parse_mappings(raw: str | None) -> dict[str, list[str]] | None:
    """解析人工确认的对应关系，统一成「标准表项目名 → 结果表列字母列表」。

    兼容三种入参（一个标准项允许指多个列）：

    - {"A": "可见异物", "B": "可见异物"}  列 → 项目（前端新格式，同名聚合）
    - {"可见异物": ["A", "B"]}           项目 → 列列表（已归一）
    - {"鉴别（1）": "红外光谱"}           项目 → 单列（旧格式）

    判定依据：value 全部形如列字母时按「列 → 项目」处理，否则按「项目 → 列」。
    形态混杂时直接 400，不静默丢弃。
    """
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AppException(status_code=400, message="对应关系格式不正确") from exc
    if not isinstance(parsed, dict) or not parsed:
        raise AppException(status_code=400, message="对应关系格式不正确")

    def _as_letters(value: object) -> list[str] | None:
        if isinstance(value, str):
            return [value] if value else None
        if isinstance(value, list) and all(isinstance(item, str) for item in value):
            letters = [item for item in value if item]
            return letters or None
        return None

    # 新格式：key 是列字母，value 是项目名（项目名可重复）
    if all(_COLUMN_LETTER_RE.match(str(key)) and isinstance(value, str) and value for key, value in parsed.items()):
        grouped: dict[str, list[str]] = {}
        for letter, name in parsed.items():
            grouped.setdefault(str(name), []).append(str(letter))
        return grouped

    # 旧格式或已归一格式：key 是项目名，value 是列字母或列字母列表
    normalized: dict[str, list[str]] = {}
    for name, value in parsed.items():
        letters = _as_letters(value)
        if letters is None:
            raise AppException(status_code=400, message="对应关系格式不正确")
        normalized.setdefault(str(name), []).extend(letters)
    return normalized


def _parse_resolutions(raw: str | None) -> dict[str, str] | None:
    """解析冲突裁定 JSON；格式非法直接报 400，不静默忽略。"""
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AppException(status_code=400, message="冲突裁定格式不正确") from exc
    if not isinstance(parsed, dict):
        raise AppException(status_code=400, message="冲突裁定格式不正确")
    return {str(key): str(value) for key, value in parsed.items()}


router = APIRouter()


@router.get(
    "/products/{product_id}/standards",
    summary="品种下的质量标准清单",
    response_model=QcStandardListApiResponse,
)
async def list_standards_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:read")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardListApiResponse:
    return QcStandardListApiResponse(data=await service.list_standards(db, product_id))


@router.post(
    "/products/{product_id}/standards",
    summary="新增品种质量标准（可从既有标准复制）",
    response_model=QcStandardApiResponse,
)
async def create_standard_api(
    payload: QcStandardCreate,
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardApiResponse:
    data = await service.create_standard(db, product_id, payload, current_user.id)
    return QcStandardApiResponse(data=data)


@router.put(
    "/standards/{standard_id}",
    summary="修改质量标准基本信息",
    response_model=QcStandardApiResponse,
)
async def update_standard_api(
    payload: QcStandardUpdate,
    current_user: RequiredUser,
    standard_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardApiResponse:
    data = await service.update_standard(db, standard_id, payload, current_user.id)
    return QcStandardApiResponse(data=data)


@router.post(
    "/products/{product_id}/standards/preview",
    summary="上传标准表预检匹配情况",
    response_model=QcStandardPreviewApiResponse,
)
async def preview_standard_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    file: UploadFile = File(..., description="标准表 docx"),
    code: str = Form(..., description="标准缩写，用于检查是否已存在"),
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardPreviewApiResponse:
    """只解析比对、不落库：先让用户看清会写入多少项、缺哪些，再决定是否创建。"""
    content = await file.read()
    total, matched, unmatched, existing, pairs, ledger_items = await service.preview_standard_docx(
        db, product_id, code, content
    )
    return QcStandardPreviewApiResponse(
        data=QcStandardPreviewResponse(
            total_items=total,
            matched_count=matched,
            unmatched_items=unmatched,
            existing_standard_id=existing.id if existing is not None else None,
            existing_standard_code=existing.code if existing is not None else None,
            pairs=[
                QcStandardPreviewItem(
                    standard_item=name,
                    ledger_item=item.item_name if item is not None else None,
                    ledger_item_id=item.id if item is not None else None,
                )
                for name, item in pairs
            ],
            ledger_items=[item.item_name for item in ledger_items],
        )
    )


@router.post(
    "/products/{product_id}/standards/import/preview",
    summary="新增标准前的成套比对",
    response_model=QcStandardBundlePreviewApiResponse,
)
async def preview_standard_bundle_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    file: UploadFile = File(..., description="标准表 docx"),
    result_file: UploadFile = File(..., description="检验结果表 xlsx"),
    code: str = Form(..., description="标准代码：ChP / USP / EP"),
    resolutions: str | None = Form(default=None, description="冲突裁定 JSON：{列号|层: docx|excel}"),
    mappings: str | None = Form(default=None, description="人工指定的对应 JSON：{标准表项目名: 列字母}"),
    ignored_columns: str | None = Form(default=None, description="不导入的列字母 JSON 数组"),
    manual_limits: str | None = Form(
        default=None, description="手填标准 JSON：{列字母: {legal_text, internal_text, sigma_text}}"
    ),
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:read")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardBundlePreviewApiResponse:
    """先比对再入库：标准表项目 vs 结果表列，缺列或未裁定不允许提交。"""
    docx = await file.read()
    xlsx = await result_file.read()
    if not docx or not xlsx:
        raise AppException(status_code=400, message="标准表与结果表都必须上传且不为空")
    if not (file.filename or "").lower().endswith(".docx"):
        raise AppException(status_code=400, message="标准表请上传 .docx 文件")
    if not (result_file.filename or "").lower().endswith(".xlsx"):
        raise AppException(status_code=400, message="结果表请上传 .xlsx 文件")

    data = await service.preview_standard_bundle(
        db,
        product_id,
        docx_bytes=docx,
        xlsx_bytes=xlsx,
        code=code,
        mappings=_parse_mappings(mappings),
        ignored_columns=_parse_ignored_columns(ignored_columns),
        manual_limits=_parse_manual_limits(manual_limits),
        resolutions=_parse_resolutions(resolutions),
    )
    return QcStandardBundlePreviewApiResponse(data=data)


@router.post(
    "/products/{product_id}/standards/import/bundle",
    summary="成套新增标准（标准表 + 结果表）",
    response_model=QcStandardImportApiResponse,
)
async def import_standard_bundle_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    file: UploadFile = File(..., description="标准表 docx"),
    result_file: UploadFile = File(..., description="检验结果表 xlsx"),
    code: str = Form(..., description="标准代码：ChP / USP / EP"),
    name: str = Form(..., description="标准名称"),
    version: str | None = Form(default=None),
    overwrite: bool = Form(default=False),
    mode: str = Form(default="append"),
    resolutions: str | None = Form(default=None),
    mappings: str | None = Form(default=None, description="人工确认的对应 JSON：{标准表项目名: 列字母}"),
    ignored_columns: str | None = Form(default=None, description="不导入的列字母 JSON 数组"),
    manual_limits: str | None = Form(
        default=None, description="手填标准 JSON：{列字母: {legal_text, internal_text, sigma_text}}"
    ),
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardImportApiResponse:
    """建标准 + 该标准专属项目 + 三层限值 + 批次，单事务完成。"""
    docx = await file.read()
    xlsx = await result_file.read()
    if not docx or not xlsx:
        raise AppException(status_code=400, message="标准表与结果表都必须上传且不为空")

    standard, item_count = await service.import_standard_bundle(
        db,
        product_id,
        docx_bytes=docx,
        xlsx_bytes=xlsx,
        code=code,
        name=name,
        version=version,
        overwrite=overwrite,
        mappings=_parse_mappings(mappings),
        ignored_columns=_parse_ignored_columns(ignored_columns),
        manual_limits=_parse_manual_limits(manual_limits),
        resolutions=_parse_resolutions(resolutions),
        mode=mode,
        user_id=current_user.id,
    )
    response = await service.to_standard_response(db, standard)
    response = QcStandardImportResponse(
        **response.model_dump(),
        matched_count=item_count,
        unmatched_items=[],
    )
    return QcStandardImportApiResponse(data=response)


@router.post(
    "/products/{product_id}/standards/import",
    summary="上传标准表新建质量标准",
    response_model=QcStandardImportApiResponse,
)
async def import_standard_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    file: UploadFile = File(..., description="标准表 docx"),
    code: str = Form(..., description="标准代码：ChP / USP / EP / 企业标准"),
    name: str = Form(..., description="标准名称"),
    version: str | None = Form(default=None),
    overwrite: bool = Form(default=False, description="同缩写已存在时覆盖其限值"),
    manual_mappings: str | None = Form(
        default=None,
        description='手动对应关系 JSON：{"标准表项目名": "台账项目id"}',
    ),
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardImportApiResponse:
    """解析上传的标准表，按项目名匹配台账项目并写入三层限值。"""
    content = await file.read()
    manual: dict[str, str] | None = None
    if manual_mappings:
        try:
            raw_map = json.loads(manual_mappings)
            manual = {str(key): str(value) for key, value in raw_map.items()}
        except (ValueError, TypeError, AttributeError) as exc:
            raise AppException(status_code=400, message="手动对应关系格式不正确") from exc

    standard, matched, unmatched = await service.create_standard_from_docx(
        db,
        product_id,
        code,
        name,
        version,
        content,
        current_user.id,
        overwrite,
        manual,
    )
    return QcStandardImportApiResponse(
        data=QcStandardImportResponse(
            **standard.model_dump(),
            matched_count=matched,
            unmatched_items=unmatched,
        )
    )


@router.put(
    "/standards/{standard_id}/cqa-items",
    summary="设置该标准下纳入 CQA 的检验项目",
    response_model=QcStandardApiResponse,
)
async def update_standard_cqa_items_api(
    payload: QcStandardCqaItemsUpdate,
    current_user: RequiredUser,
    standard_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardApiResponse:
    """一次提交整套勾选：传哪些项目就纳入，未传的置为不纳入。"""
    data = await service.update_cqa_items(db, standard_id, payload.item_ids, current_user.id)
    return QcStandardApiResponse(data=data)


@router.get(
    "/standards/{standard_id}/delete-impact",
    summary="删除标准前的影响面",
    response_model=QcStandardDeleteImpactApiResponse,
)
async def get_standard_delete_impact_api(
    current_user: RequiredUser,
    standard_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:read")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardDeleteImpactApiResponse:
    """删除前先算清楚：几项限值、几项 CQA、几个批次、哪些品种在用、能不能删。"""
    data = await service.get_delete_impact(db, standard_id)
    return QcStandardDeleteImpactApiResponse(data=data)


@router.delete(
    "/standards/{standard_id}",
    summary="删除质量标准",
    response_model=QcStandardApiResponse,
)
async def delete_standard_api(
    current_user: RequiredUser,
    standard_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcStandardApiResponse:
    data = await service.delete_standard(db, standard_id, current_user.id)
    return QcStandardApiResponse(data=data)


@router.get(
    "/products/{product_id}/item-aliases",
    summary="列出项目名对应关系",
    response_model=QcItemAliasListApiResponse,
)
async def list_item_aliases_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:read")),
    db: AsyncSession = Depends(get_db),
) -> QcItemAliasListApiResponse:
    data = await service.list_aliases(db, product_id)
    return QcItemAliasListApiResponse(data=data)


@router.post(
    "/products/{product_id}/item-aliases",
    summary="新增项目名对应关系",
    response_model=QcItemAliasApiResponse,
)
async def create_item_alias_api(
    payload: QcItemAliasCreate,
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcItemAliasApiResponse:
    """手工补一条「标准表写法 → 台账项目」，下次上传标准表自动命中。"""
    data = await service.create_alias(db, product_id, payload.alias_name, payload.target_name, current_user.id)
    return QcItemAliasApiResponse(data=data)


@router.delete(
    "/item-aliases/{alias_id}",
    summary="删除项目名对应关系",
    response_model=QcItemAliasApiResponse,
)
async def delete_item_alias_api(
    current_user: RequiredUser,
    alias_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:update")),
    db: AsyncSession = Depends(get_db),
) -> QcItemAliasApiResponse:
    await service.delete_alias(db, alias_id, current_user.id)
    return QcItemAliasApiResponse(data=QcItemAliasResponse(id=alias_id, alias_name="", target_name=""))
