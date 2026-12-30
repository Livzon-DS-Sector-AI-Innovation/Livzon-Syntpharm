"""Warehouse module settings table (`warehouse.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class WarehouseModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the warehouse module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "warehouse", "comment": "Warehouse module runtime settings"}


register_module_settings_model("warehouse", WarehouseModuleSetting)
