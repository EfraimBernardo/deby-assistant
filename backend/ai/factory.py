"""Factory for creating the configured AI provider (Gemini or Ollama)."""

from __future__ import annotations

from config import Settings
from .base import AIProvider
from .gemini_provider import GeminiProvider
from .ollama_provider import OllamaProvider


def create_ai_provider(settings: Settings) -> AIProvider:
    """Instantiate the AI provider matching AI_PROVIDER environment variable."""
    provider = settings.ai_provider.strip().lower()
    if provider == "ollama":
        return OllamaProvider(settings)
    return GeminiProvider(settings)
