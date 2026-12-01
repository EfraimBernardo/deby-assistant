"""Native local system tools for D.E.B.Y."""

from .registry import ToolExecutionRecord, ToolRegistry
from .system_tools import (
    control_media_or_volume,
    get_system_status,
    manage_notes_or_tasks,
    open_application,
    remember_fact,
    search_web,
)

__all__ = [
    "ToolExecutionRecord",
    "ToolRegistry",
    "get_system_status",
    "open_application",
    "search_web",
    "manage_notes_or_tasks",
    "remember_fact",
    "control_media_or_volume",
]
