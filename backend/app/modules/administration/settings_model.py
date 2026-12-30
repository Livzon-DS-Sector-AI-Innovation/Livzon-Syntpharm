"""Administration module settings table (`administration.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class AdministrationModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the administration module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "administration", "comment": "Administration module runtime settings"}


register_module_settings_model("administration", AdministrationModuleSetting)
