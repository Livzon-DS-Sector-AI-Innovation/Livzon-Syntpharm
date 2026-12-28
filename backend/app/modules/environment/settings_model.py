"""Environment module settings table (`environment.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class EnvironmentModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the environment module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "environment", "comment": "Environment module runtime settings"}


register_module_settings_model("environment", EnvironmentModuleSetting)
