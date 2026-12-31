"""Production module settings table (`production.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class ProductionModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the production module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "production", "comment": "Production module runtime settings"}


register_module_settings_model("production", ProductionModuleSetting)
