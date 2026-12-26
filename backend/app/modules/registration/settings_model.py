"""Registration module settings table (`registration.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class RegistrationModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the registration module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "registration", "comment": "Registration module runtime settings"}


register_module_settings_model("registration", RegistrationModuleSetting)
