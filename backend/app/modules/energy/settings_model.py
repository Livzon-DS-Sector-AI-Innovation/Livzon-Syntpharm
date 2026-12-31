"""Energy module settings table (`energy.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class EnergyModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the energy module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "energy", "comment": "Energy module runtime settings"}


register_module_settings_model("energy", EnergyModuleSetting)
