from pydantic import BaseModel

from app.shared.schemas import DataResponse


class BusinessModuleItem(BaseModel):
    code: str
    name: str
    path: str
    db_schema: str
    owner_hint: str
    description: str


class BusinessModuleListResponse(DataResponse[list[BusinessModuleItem]]):
    pass
