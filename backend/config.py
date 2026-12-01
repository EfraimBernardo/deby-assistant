"""Centralized configuration for D.E.B.Y. loaded from environment / .env."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BACKEND_ROOT = Path(__file__).resolve().parent


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env files."""

    ai_provider: str = "gemini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"

    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.1"

    voice_name: str = "pt-BR-FranciscaNeural"
    voice_rate: str = "+4%"
    voice_pitch: str = "+2Hz"

    database_url: str = "postgresql://usuario:senha@localhost:5432/deby_db"

    backend_host: str = "0.0.0.0"
    backend_port: int = 8000

    model_config = SettingsConfigDict(
        env_file=(str(PROJECT_ROOT / ".env"), str(BACKEND_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def normalized_database_url(self) -> str:
        """Normalize postgresql:// URLs to use psycopg v3 driver for SQLAlchemy."""
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and "+psycopg" not in url:
            url = "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def has_valid_gemini_key(self) -> bool:
        """Return True when GEMINI_API_KEY looks configured (not empty or placeholder)."""
        key = self.gemini_api_key.strip()
        return bool(key) and key not in {"sua_chave_aqui", "your_api_key_here"}


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
