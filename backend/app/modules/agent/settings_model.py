"""Agent module settings table (`agent.module_settings`)."""

from app.shared.module_settings.base import ModuleSettingBase, register_module_settings_model


class AgentModuleSetting(ModuleSettingBase):
    """Runtime configuration settings owned by the agent module."""

    __tablename__ = "module_settings"
    __table_args__ = {"schema": "agent", "comment": "Agent module runtime settings"}


register_module_settings_model("agent", AgentModuleSetting)
