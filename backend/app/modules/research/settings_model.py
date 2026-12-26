"""Research module settings table (`research.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class ResearchModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the research module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "research", "comment": "Research module runtime settings"}


register_module_settings_model("research", ResearchModuleSetting)
