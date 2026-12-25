from fastapi import APIRouter

from app.core.deps import RequiredUser
from app.core.response import ApiResponse, build_response
from app.platform.system.schemas import BusinessModuleItem, BusinessModuleListResponse
from app.shared.module_registry import BUSINESS_MODULES

router = APIRouter()


@router.get("/modules", summary="业务模块清单", response_model=BusinessModuleListResponse)
async def list_modules(current_user: RequiredUser) -> ApiResponse:
    _ = current_user
    data = [BusinessModuleItem(**module.as_dict()) for module in BUSINESS_MODULES]
    return build_response(data=data)
