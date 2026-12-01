"""Gemini AI provider using official google-genai SDK with Function Calling."""

from __future__ import annotations

import asyncio
import inspect
import logging
from typing import Any

from google import genai
from google.genai import types

from config import Settings
from tools.registry import ToolRegistry
from .base import AIProvider, AIProviderError, AIResponse, ToolCallback

logger = logging.getLogger("deby.ai.gemini")

_MAX_TOOL_ROUNDS = 6
_FALLBACK_FLASH_MODELS = (
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.7-flash",
    "gemini-3.5-flash",
)


class GeminiProvider(AIProvider):
    """Implements AIProvider backed by Google Gemini (with automatic flash fallback)."""

    provider_name = "gemini"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: genai.Client | None = None
        self._active_model: str = settings.gemini_model

    @property
    def active_model(self) -> str:
        """Return the active Gemini model name."""
        return self._active_model

    def check_configuration(self) -> tuple[bool, str | None]:
        if not self._settings.has_valid_gemini_key:
            return (
                False,
                "GEMINI_API_KEY não configurada ou usando valor padrão. "
                "Defina uma chave válida no arquivo .env ou alterne para AI_PROVIDER=ollama.",
            )
        return True, None

    def _get_client(self) -> genai.Client:
        ok, err = self.check_configuration()
        if not ok:
            raise AIProviderError(err or "Chave Gemini inválida.")
        if self._client is None:
            self._client = genai.Client(
                api_key=self._settings.gemini_api_key.strip(),
                http_options=types.HttpOptions(
                    timeout=12000,
                    retry_options=types.HttpRetryOptions(attempts=1),
                ),
            )
        return self._client

    @staticmethod
    def _build_tools(tool_registry: ToolRegistry) -> list[types.Tool]:
        declarations: list[types.FunctionDeclaration] = []
        for tool in tool_registry.definitions:
            declarations.append(
                types.FunctionDeclaration(
                    name=tool.name,
                    description=tool.description,
                    parameters_json_schema=tool.parameters,
                )
            )
        return [types.Tool(function_declarations=declarations)]

    @staticmethod
    def _build_contents(
        history: list[dict[str, Any]], user_message: str
    ) -> list[types.Content]:
        contents: list[types.Content] = []
        for item in history:
            role = "model" if item.get("role") == "assistant" else "user"
            text = str(item.get("content") or "").strip()
            if text:
                contents.append(
                    types.Content(role=role, parts=[types.Part.from_text(text=text)])
                )
        contents.append(
            types.Content(role="user", parts=[types.Part.from_text(text=user_message)])
        )
        return contents

    async def generate_reply(
        self,
        user_message: str,
        system_prompt: str,
        history: list[dict[str, Any]],
        tool_registry: ToolRegistry,
        on_tool_executed: ToolCallback | None = None,
    ) -> AIResponse:
        client = self._get_client()
        contents = self._build_contents(history, user_message)
        config = types.GenerateContentConfig(
            system_instruction=system_prompt,
            tools=self._build_tools(tool_registry),
            temperature=0.7,
        )

        tools_used: list[dict[str, Any]] = []
        used_model = self._active_model

        for _ in range(_MAX_TOOL_ROUNDS):
            response, used_model = await self._generate_with_fallback(client, contents, config)

            function_calls = getattr(response, "function_calls", None) or []
            if not function_calls:
                reply_text = (getattr(response, "text", None) or "").strip()
                if not reply_text:
                    reply_text = "Concluído, senhor. Há mais alguma coisa em que possa ajudar?"
                return AIResponse(
                    text=reply_text,
                    provider=self.provider_name,
                    model=used_model,
                    tools_used=tools_used,
                )

            if response.candidates and response.candidates[0].content:
                contents.append(response.candidates[0].content)

            function_response_parts: list[types.Part] = []
            for call in function_calls:
                tool_name = call.name
                tool_args = dict(call.args or {})
                record = await asyncio.to_thread(
                    tool_registry.execute, tool_name, tool_args
                )
                tools_used.append(
                    {
                        "tool_name": record.tool_name,
                        "arguments": record.arguments,
                        "result_summary": record.result_text,
                    }
                )
                if on_tool_executed is not None:
                    maybe_coro = on_tool_executed(record)
                    if inspect.isawaitable(maybe_coro):
                        await maybe_coro

                function_response_parts.append(
                    types.Part.from_function_response(
                        name=tool_name,
                        response={"result": record.result_text},
                    )
                )

            contents.append(types.Content(role="user", parts=function_response_parts))

        raise AIProviderError(
            "Limite de chamadas encadeadas de ferramentas excedido no Gemini."
        )

    async def _generate_with_fallback(
        self,
        client: genai.Client,
        contents: list[types.Content],
        config: types.GenerateContentConfig,
    ) -> tuple[Any, str]:
        """Call generate_content and auto-fallback on 404 NOT_FOUND or 503 UNAVAILABLE."""
        candidates = [self._active_model]
        for fallback in _FALLBACK_FLASH_MODELS:
            if fallback not in candidates:
                candidates.append(fallback)

        last_exc: Exception | None = None
        for idx, model_name in enumerate(candidates):
            try:
                response = await asyncio.to_thread(
                    client.models.generate_content,
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                return response, model_name
            except Exception as exc:
                last_exc = exc
                err_str = str(exc)
                err_lower = err_str.lower()
                is_fallback_err = any(
                    token in err_lower
                    for token in (
                        "404",
                        "not_found",
                        "503",
                        "unavailable",
                        "504",
                        "deadline_exceeded",
                        "429",
                        "resource_exhausted",
                        "timed out",
                        "timeout",
                    )
                )
                if is_fallback_err and idx < len(candidates) - 1:
                    logger.warning(
                        "Modelo Gemini '%s' indisponível (%s); alternando para '%s'...",
                        model_name,
                        err_str.splitlines()[0][:80],
                        candidates[idx + 1],
                    )
                    self._active_model = candidates[idx + 1]
                    continue
                logger.warning("Erro ao chamar Gemini API: %s", exc)
                raise AIProviderError(f"Falha na API Gemini: {exc}") from exc

        raise AIProviderError(f"Falha na API Gemini: {last_exc}")
