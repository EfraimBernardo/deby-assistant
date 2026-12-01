"""Neural Text-to-Speech service powered by edge-tts (pt-BR-FranciscaNeural)."""

from __future__ import annotations

import base64
import logging
import re
from dataclasses import dataclass

import edge_tts

from config import Settings

logger = logging.getLogger("deby.voice")

_MARKDOWN_CLEAN_RE = re.compile(r"[`*_#>~]+")
_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")


@dataclass
class TTSResult:
    """Contains base64 MP3 audio or an error description."""

    audio_base64: str | None
    mime_type: str = "audio/mpeg"
    error: str | None = None


class TTSService:
    """Synthesizes Deby's warm, articulate Brazilian Portuguese voice asynchronously."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @staticmethod
    def clean_for_speech(text: str) -> str:
        """Strip markdown formatting so spoken output sounds natural."""
        cleaned = _LINK_RE.sub(r"\1", text)
        cleaned = _MARKDOWN_CLEAN_RE.sub("", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        return cleaned

    async def synthesize_base64(self, text: str) -> TTSResult:
        """Generate MP3 audio bytes in memory and return base64 payload."""
        spoken_text = self.clean_for_speech(text)
        if not spoken_text:
            return TTSResult(audio_base64=None)

        try:
            communicate = edge_tts.Communicate(
                text=spoken_text,
                voice=self._settings.voice_name,
                rate=self._settings.voice_rate,
                pitch=self._settings.voice_pitch,
            )
            chunks: list[bytes] = []
            async for chunk in communicate.stream():
                if chunk.get("type") == "audio" and chunk.get("data"):
                    chunks.append(chunk["data"])

            if not chunks:
                return TTSResult(
                    audio_base64=None,
                    error="Serviço de voz retornou áudio vazio.",
                )

            encoded = base64.b64encode(b"".join(chunks)).decode("ascii")
            return TTSResult(audio_base64=encoded)
        except Exception as exc:
            logger.warning("Falha ao sintetizar voz edge-tts: %s", exc)
            return TTSResult(
                audio_base64=None,
                error=f"Síntese de voz indisponível no momento: {exc}",
            )
