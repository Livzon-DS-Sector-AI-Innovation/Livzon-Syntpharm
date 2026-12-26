"""HR module settings table (`hr.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class HrModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the HR module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "hr", "comment": "HR module runtime settings"}


register_module_settings_model("hr", HrModuleSetting)
