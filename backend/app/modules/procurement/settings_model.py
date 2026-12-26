"""Procurement module settings table (`procurement.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class ProcurementModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the procurement module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "procurement", "comment": "Procurement module runtime settings"}


register_module_settings_model("procurement", ProcurementModuleSetting)
