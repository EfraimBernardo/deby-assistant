"""Decoupled AI brain package supporting Gemini and Ollama."""

from .base import AIProvider, AIProviderError, AIResponse
from .factory import create_ai_provider
from .prompts import build_system_prompt

__all__ = [
    "AIProvider",
    "AIProviderError",
    "AIResponse",
    "create_ai_provider",
    "build_system_prompt",
]
