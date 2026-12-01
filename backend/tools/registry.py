"""Tool schema definitions, execution dispatcher, and PostgreSQL audit logger."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Callable

from database.repository import DebyRepository
from .system_tools import (
    control_media_or_volume,
    get_system_status,
    manage_notes_or_tasks,
    open_application,
    remember_fact,
    search_web,
    serialize_tool_result,
)

logger = logging.getLogger("deby.tools.registry")


@dataclass(frozen=True)
class ToolDefinition:
    """Provider-agnostic metadata and parameter schema for a Deby tool."""

    name: str
    description: str
    parameters: dict[str, Any]
    handler: Callable[..., Any]


@dataclass
class ToolExecutionRecord:
    """Represents a completed tool execution for telemetry & LLM feedback."""

    tool_name: str
    arguments: dict[str, Any]
    result_text: str
    log_entry: dict[str, Any] | None


class ToolRegistry:
    """Central registry for all tools exposed to Gemini and Ollama providers."""

    def __init__(self, repository: DebyRepository | None = None) -> None:
        self._repo = repository or DebyRepository()
        self._definitions: dict[str, ToolDefinition] = {
            "get_system_status": ToolDefinition(
                name="get_system_status",
                description=(
                    "Retorna uso atual de CPU, memória RAM, bateria e espaço em disco do computador."
                ),
                parameters={
                    "type": "object",
                    "properties": {},
                    "required": [],
                },
                handler=lambda: get_system_status(),
            ),
            "open_application": ToolDefinition(
                name="open_application",
                description=(
                    "Abre aplicativos locais comuns como VS Code, navegador, terminal, "
                    "explorador de arquivos ou calculadora."
                ),
                parameters={
                    "type": "object",
                    "properties": {
                        "app_name": {
                            "type": "string",
                            "description": "Nome do aplicativo a abrir (ex: 'vscode', 'navegador', 'terminal', 'arquivos', 'calculadora').",
                        }
                    },
                    "required": ["app_name"],
                },
                handler=lambda app_name="": open_application(app_name=app_name),
            ),
            "search_web": ToolDefinition(
                name="search_web",
                description=(
                    "Faz uma pesquisa rápida na internet via DuckDuckGo e retorna resumo objetivo."
                ),
                parameters={
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "Termo ou pergunta a pesquisar na web.",
                        }
                    },
                    "required": ["query"],
                },
                handler=lambda query="": search_web(query=query),
            ),
            "manage_notes_or_tasks": ToolDefinition(
                name="manage_notes_or_tasks",
                description=(
                    "Gerencia tarefas e notas rápidas no PostgreSQL: adicionar ('add'), "
                    "listar pendentes ('list') ou concluir ('complete')."
                ),
                parameters={
                    "type": "object",
                    "properties": {
                        "action": {
                            "type": "string",
                            "description": "Ação desejada: 'add', 'list' ou 'complete'.",
                        },
                        "content": {
                            "type": "string",
                            "description": "Título da nova tarefa (para 'add') ou ID/trecho do título (para 'complete').",
                        },
                    },
                    "required": ["action"],
                },
                handler=lambda action="list", content="": manage_notes_or_tasks(
                    action=action, content=content, repository=self._repo
                ),
            ),
            "remember_fact": ToolDefinition(
                name="remember_fact",
                description=(
                    "Salva ou atualiza (UPSERT) uma informação ou preferência importante "
                    "do usuário na memória persistente do PostgreSQL."
                ),
                parameters={
                    "type": "object",
                    "properties": {
                        "key": {
                            "type": "string",
                            "description": "Identificador curto da memória (ex: 'nome_usuario', 'projeto_atual', 'cafe_favorito').",
                        },
                        "value": {
                            "type": "string",
                            "description": "Valor ou fato a memorizar.",
                        },
                    },
                    "required": ["key", "value"],
                },
                handler=lambda key="", value="": remember_fact(
                    key=key, value=value, repository=self._repo
                ),
            ),
            "control_media_or_volume": ToolDefinition(
                name="control_media_or_volume",
                description=(
                    "Controla o volume do sistema (aumentar, diminuir, mutar, desmutar) "
                    "ou reprodução de mídia (play_pause, next, previous)."
                ),
                parameters={
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "Comando de controle: 'aumentar', 'diminuir', 'mutar', 'desmutar', 'play_pause', 'next' ou 'previous'.",
                        }
                    },
                    "required": ["command"],
                },
                handler=lambda command="": control_media_or_volume(command=command),
            ),
        }

    @property
    def definitions(self) -> list[ToolDefinition]:
        """Return all registered tool definitions."""
        return list(self._definitions.values())

    def to_openai_tools(self) -> list[dict[str, Any]]:
        """Return tool definitions in OpenAI/Ollama JSON schema format."""
        return [
            {
                "type": "function",
                "function": {
                    "name": d.name,
                    "description": d.description,
                    "parameters": d.parameters,
                },
            }
            for d in self._definitions.values()
        ]

    def execute(self, name: str, arguments: dict[str, Any] | None = None) -> ToolExecutionRecord:
        """Execute a named tool safely and persist an audit record in tool_logs."""
        args = arguments or {}
        tool = self._definitions.get(name)
        if tool is None:
            result_text = f"Ferramenta '{name}' não registrada."
            log_entry = self._repo.add_tool_log(name, args, result_text)
            return ToolExecutionRecord(
                tool_name=name,
                arguments=args,
                result_text=result_text,
                log_entry=log_entry,
            )

        try:
            raw_result = tool.handler(**args)
            result_text = serialize_tool_result(raw_result)
        except TypeError as exc:
            result_text = f"Argumentos inválidos para '{name}': {exc}"
        except Exception as exc:
            logger.exception("Erro executando ferramenta %s", name)
            result_text = f"Erro interno ao executar '{name}': {exc}"

        log_entry = self._repo.add_tool_log(name, args, result_text)
        return ToolExecutionRecord(
            tool_name=name,
            arguments=args,
            result_text=result_text,
            log_entry=log_entry,
        )
