"""Quality module settings table (`quality.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class QualityModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the quality module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "quality", "comment": "Quality module runtime settings"}


register_module_settings_model("quality", QualityModuleSetting)
