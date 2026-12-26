"""Equipment module settings table (`equipment.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class EquipmentModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the equipment module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "equipment", "comment": "Equipment module runtime settings"}


register_module_settings_model("equipment", EquipmentModuleSetting)
