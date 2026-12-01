"""Abstract AI provider contract for D.E.B.Y."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from tools.registry import ToolExecutionRecord, ToolRegistry

ToolCallback = Callable[[ToolExecutionRecord], Awaitable[None] | None]


class AIProviderError(RuntimeError):
    """Raised when the configured AI provider cannot complete a request."""


@dataclass
class AIResponse:
    """Structured response returned by an AI provider."""

    text: str
    provider: str
    model: str
    tools_used: list[dict[str, Any]] = field(default_factory=list)


class AIProvider(ABC):
    """Base interface allowing seamless switching between Gemini and Ollama."""

    provider_name: str = "unknown"

    @abstractmethod
    async def generate_reply(
        self,
        user_message: str,
        system_prompt: str,
        history: list[dict[str, Any]],
        tool_registry: ToolRegistry,
        on_tool_executed: ToolCallback | None = None,
    ) -> AIResponse:
        """Process a user prompt with conversation history and tool calling."""

    @abstractmethod
    def check_configuration(self) -> tuple[bool, str | None]:
        """Return (is_ready, error_message) without making expensive calls."""
