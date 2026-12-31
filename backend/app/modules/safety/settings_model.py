"""Safety module settings table (`safety.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class SafetyModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the safety module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "safety", "comment": "Safety module runtime settings"}


register_module_settings_model("safety", SafetyModuleSetting)
