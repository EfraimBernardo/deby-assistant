"""Decoupled Ollama AI provider for offline local inference."""

from __future__ import annotations

import asyncio
import inspect
import json
import logging
from typing import Any

import httpx

from config import Settings
from tools.registry import ToolRegistry
from .base import AIProvider, AIProviderError, AIResponse, ToolCallback

logger = logging.getLogger("deby.ai.ollama")

_MAX_TOOL_ROUNDS = 6


class OllamaProvider(AIProvider):
    """Implements AIProvider backed by a local Ollama HTTP server."""

    provider_name = "ollama"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def check_configuration(self) -> tuple[bool, str | None]:
        if not self._settings.ollama_base_url.strip():
            return False, "OLLAMA_BASE_URL não configurado."
        return True, None

    async def generate_reply(
        self,
        user_message: str,
        system_prompt: str,
        history: list[dict[str, Any]],
        tool_registry: ToolRegistry,
        on_tool_executed: ToolCallback | None = None,
    ) -> AIResponse:
        messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        for item in history:
            role = "assistant" if item.get("role") == "assistant" else "user"
            content = str(item.get("content") or "").strip()
            if content:
                messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": user_message})

        tools_payload = tool_registry.to_openai_tools()
        tools_used: list[dict[str, Any]] = []
        endpoint = f"{self._settings.ollama_base_url.rstrip('/')}/api/chat"
        use_tools = True

        async with httpx.AsyncClient(timeout=90.0) as client:
            for _ in range(_MAX_TOOL_ROUNDS):
                payload: dict[str, Any] = {
                    "model": self._settings.ollama_model,
                    "messages": messages,
                    "stream": False,
                }
                if use_tools:
                    payload["tools"] = tools_payload

                try:
                    resp = await client.post(endpoint, json=payload)
                    if resp.status_code == 400 and use_tools and "tool" in resp.text.lower():
                        use_tools = False
                        payload.pop("tools", None)
                        resp = await client.post(endpoint, json=payload)
                    resp.raise_for_status()
                except httpx.ConnectError as exc:
                    raise AIProviderError(
                        f"Não foi possível conectar ao Ollama em {self._settings.ollama_base_url}. "
                        "Verifique se o serviço 'ollama serve' está rodando."
                    ) from exc
                except httpx.HTTPError as exc:
                    raise AIProviderError(f"Erro na requisição ao Ollama: {exc}") from exc

                data = resp.json()
                message = data.get("message") or {}
                tool_calls = message.get("tool_calls") or []

                if not tool_calls:
                    reply_text = str(message.get("content") or "").strip()
                    if not reply_text:
                        reply_text = "Pronto. Como posso prosseguir?"
                    return AIResponse(
                        text=reply_text,
                        provider=self.provider_name,
                        model=self._settings.ollama_model,
                        tools_used=tools_used,
                    )

                messages.append(message)
                for call in tool_calls:
                    fn = call.get("function") or {}
                    tool_name = str(fn.get("name") or "")
                    raw_args = fn.get("arguments") or {}
                    if isinstance(raw_args, str):
                        try:
                            raw_args = json.loads(raw_args)
                        except json.JSONDecodeError:
                            raw_args = {}

                    record = await asyncio.to_thread(
                        tool_registry.execute, tool_name, dict(raw_args)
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

                    messages.append(
                        {
                            "role": "tool",
                            "content": record.result_text,
                        }
                    )

        raise AIProviderError("Limite de execuções de ferramentas atingido no Ollama.")
