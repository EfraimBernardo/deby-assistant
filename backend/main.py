"""FastAPI + WebSocket backend hub for D.E.B.Y. (Deby)."""

from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.websockets import WebSocketState
from pydantic import BaseModel, Field

from ai import AIProvider, AIProviderError, build_system_prompt, create_ai_provider
from config import Settings, get_settings
from database import DebyRepository, db_manager
from tools import ToolExecutionRecord, ToolRegistry, get_system_status
from voice import TTSService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("deby.main")


class ChatRequest(BaseModel):
    """Payload for REST chat fallback endpoint."""

    text: str = Field(..., min_length=1, max_length=4000)
    tts_enabled: bool = False


class CreateTaskRequest(BaseModel):
    """Payload for creating a task via REST."""

    title: str = Field(..., min_length=1, max_length=255)


class DebyRuntime:
    """Holds shared application services initialized at startup."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.repo = DebyRepository(db_manager)
        self.tool_registry = ToolRegistry(self.repo)
        self.ai_provider: AIProvider = create_ai_provider(settings)
        self.tts = TTSService(settings)


runtime: DebyRuntime | None = None


def get_runtime() -> DebyRuntime:
    """Return initialized runtime or construct lazily (useful in tests)."""
    global runtime
    if runtime is None:
        runtime = DebyRuntime(get_settings())
    return runtime


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize PostgreSQL schema and runtime services on server boot."""
    global runtime
    settings = get_settings()
    db_status = db_manager.init_db()
    if not db_status.connected:
        logger.warning("Iniciando em modo degradado sem PostgreSQL: %s", db_status.error)
    runtime = DebyRuntime(settings)
    yield


app = FastAPI(
    title="D.E.B.Y. Core API",
    description="Núcleo autônomo e HUD WebSocket da assistente pessoal D.E.B.Y.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def build_health_payload(rt: DebyRuntime) -> dict[str, Any]:
    """Assemble live health status across PostgreSQL, AI provider, and voice."""
    db_status = db_manager.check_health()
    ai_ok, ai_err = rt.ai_provider.check_configuration()
    active_model = (
        rt.settings.ollama_model
        if rt.ai_provider.provider_name == "ollama"
        else getattr(rt.ai_provider, "active_model", rt.settings.gemini_model)
    )
    overall = "ok" if (db_status.connected and ai_ok) else "degraded"
    return {
        "status": overall,
        "ai_provider": rt.ai_provider.provider_name,
        "ai_model": active_model,
        "ai_ready": ai_ok,
        "ai_error": ai_err,
        "voice_name": rt.settings.voice_name,
        "database": {
            "connected": db_status.connected,
            "error": db_status.error,
            "driver": db_status.driver,
        },
    }


def build_telemetry_payload(rt: DebyRuntime) -> dict[str, Any]:
    """Collect real-time system metrics, active tasks, recent tool_logs, and health."""
    return {
        "system": get_system_status(),
        "tasks": rt.repo.list_tasks(limit=25),
        "tool_logs": rt.repo.list_tool_logs(limit=15),
        "health": build_health_payload(rt),
    }


async def process_user_prompt(
    rt: DebyRuntime,
    user_text: str,
    tts_enabled: bool,
    on_tool_executed: Any | None = None,
) -> dict[str, Any]:
    """Run the full Deby cognitive pipeline: DB context -> AI + Tools -> DB save -> TTS."""
    clean_text = user_text.strip()
    if not clean_text:
        raise ValueError("Mensagem vazia.")

    history = rt.repo.get_recent_messages(limit=14)
    memories = rt.repo.list_memories(limit=30)
    pending_tasks = rt.repo.list_tasks(status="pending", limit=15)

    rt.repo.add_message("user", clean_text)
    system_prompt = build_system_prompt(memories=memories, pending_tasks=pending_tasks)

    ai_reply = await rt.ai_provider.generate_reply(
        user_message=clean_text,
        system_prompt=system_prompt,
        history=history,
        tool_registry=rt.tool_registry,
        on_tool_executed=on_tool_executed,
    )

    saved_msg = rt.repo.add_message("assistant", ai_reply.text) or {
        "id": None,
        "role": "assistant",
        "content": ai_reply.text,
        "created_at": None,
    }

    audio_payload: dict[str, Any] | None = None
    if tts_enabled:
        tts_res = await rt.tts.synthesize_base64(ai_reply.text)
        audio_payload = {
            "audio_base64": tts_res.audio_base64,
            "mime_type": tts_res.mime_type,
            "error": tts_res.error,
        }

    return {
        "message": saved_msg,
        "provider": ai_reply.provider,
        "model": ai_reply.model,
        "tools_used": ai_reply.tools_used,
        "audio": audio_payload,
    }


# ----------------------------------------------------------------------
# REST Endpoints
# ----------------------------------------------------------------------
@app.get("/api/health")
async def api_health() -> dict[str, Any]:
    """Return non-failing system health diagnostics."""
    return build_health_payload(get_runtime())


@app.get("/api/telemetry")
async def api_telemetry() -> dict[str, Any]:
    """Return system metrics, tasks, tool logs, and health."""
    return await asyncio.to_thread(build_telemetry_payload, get_runtime())


@app.get("/api/history")
async def api_history(limit: int = 30) -> dict[str, Any]:
    """Return recent persisted conversation messages."""
    rt = get_runtime()
    return {"messages": rt.repo.get_recent_messages(limit=min(max(limit, 1), 100))}


@app.get("/api/memories")
async def api_memories() -> dict[str, Any]:
    """Return persistent memories stored in PostgreSQL."""
    rt = get_runtime()
    return {"memories": rt.repo.list_memories(limit=50)}


@app.get("/api/tasks")
async def api_list_tasks() -> dict[str, Any]:
    """Return tasks stored in PostgreSQL."""
    rt = get_runtime()
    return {"tasks": rt.repo.list_tasks(limit=50)}


@app.post("/api/tasks")
async def api_create_task(body: CreateTaskRequest) -> dict[str, Any]:
    """Create a task directly from the HUD."""
    rt = get_runtime()
    try:
        task = rt.repo.create_task(body.title)
        return {"task": task}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.patch("/api/tasks/{task_id}/complete")
async def api_complete_task(task_id: int) -> dict[str, Any]:
    """Mark a task as completed."""
    rt = get_runtime()
    try:
        task = rt.repo.complete_task(str(task_id))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if task is None:
        raise HTTPException(status_code=404, detail="Tarefa não encontrada.")
    return {"task": task}


@app.delete("/api/tasks/{task_id}")
async def api_delete_task(task_id: int) -> dict[str, Any]:
    """Delete a task by ID."""
    rt = get_runtime()
    try:
        deleted = rt.repo.delete_task(task_id)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="Tarefa não encontrada.")
    return {"deleted": True, "id": task_id}


@app.post("/api/chat")
async def api_chat(body: ChatRequest) -> dict[str, Any]:
    """REST endpoint for text interactions."""
    rt = get_runtime()
    try:
        return await process_user_prompt(
            rt=rt,
            user_text=body.text,
            tts_enabled=body.tts_enabled,
        )
    except AIProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ----------------------------------------------------------------------
# Real-time Bidirectional WebSocket
# ----------------------------------------------------------------------
@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """Bidirectional HUD channel for commands, audio TTS, tool logs, and telemetry."""
    await websocket.accept()
    rt = get_runtime()
    send_lock = asyncio.Lock()
    bg_telemetry: asyncio.Task[None] | None = None

    async def safe_send(payload: dict[str, Any]) -> bool:
        if websocket.client_state != WebSocketState.CONNECTED:
            return False
        async with send_lock:
            if websocket.client_state != WebSocketState.CONNECTED:
                return False
            try:
                await websocket.send_text(json.dumps(payload, ensure_ascii=False))
                return True
            except (WebSocketDisconnect, RuntimeError, ConnectionError):
                return False

    async def send_telemetry_snapshot() -> None:
        snapshot = await asyncio.to_thread(build_telemetry_payload, rt)
        await safe_send({"type": "telemetry_update", "data": snapshot})

    async def telemetry_loop() -> None:
        try:
            while websocket.client_state == WebSocketState.CONNECTED:
                await asyncio.sleep(3.0)
                if websocket.client_state != WebSocketState.CONNECTED:
                    break
                await send_telemetry_snapshot()
        except (asyncio.CancelledError, WebSocketDisconnect, RuntimeError):
            return
        except Exception:
            return

    try:
        initial_history = await asyncio.to_thread(rt.repo.get_recent_messages, 30)
        initial_telemetry = await asyncio.to_thread(build_telemetry_payload, rt)
        sent = await safe_send(
            {
                "type": "init_state",
                "history": initial_history,
                "telemetry": initial_telemetry,
            }
        )
        if not sent:
            return

        bg_telemetry = asyncio.create_task(telemetry_loop())

        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await safe_send(
                    {
                        "type": "system_alert",
                        "severity": "warning",
                        "message": "Payload JSON inválido recebido pelo WebSocket.",
                    }
                )
                continue

            msg_type = msg.get("type")
            if msg_type == "ping":
                await safe_send({"type": "pong"})
                continue

            if msg_type == "refresh_telemetry":
                await send_telemetry_snapshot()
                continue

            if msg_type == "user_message":
                user_text = str(msg.get("text") or "").strip()
                tts_enabled = bool(msg.get("tts_enabled", True))
                if not user_text:
                    continue

                await safe_send({"type": "assistant_state", "state": "processing"})

                async def on_tool_executed(record: ToolExecutionRecord) -> None:
                    log_payload = record.log_entry or {
                        "id": None,
                        "tool_name": record.tool_name,
                        "arguments_json": json.dumps(record.arguments, ensure_ascii=False),
                        "result_summary": record.result_text,
                        "created_at": None,
                    }
                    await safe_send({"type": "tool_executed", "log": log_payload})

                try:
                    result = await process_user_prompt(
                        rt=rt,
                        user_text=user_text,
                        tts_enabled=tts_enabled,
                        on_tool_executed=on_tool_executed,
                    )
                    await safe_send(
                        {
                            "type": "assistant_message",
                            "message": result["message"],
                            "provider": result["provider"],
                            "model": result["model"],
                            "tools_used": result["tools_used"],
                        }
                    )
                    audio = result.get("audio")
                    if audio and audio.get("audio_base64"):
                        await safe_send(
                            {
                                "type": "assistant_audio",
                                "audio_base64": audio["audio_base64"],
                                "mime_type": audio["mime_type"],
                            }
                        )
                    else:
                        if audio and audio.get("error"):
                            await safe_send(
                                {
                                    "type": "system_alert",
                                    "severity": "warning",
                                    "message": audio["error"],
                                }
                            )
                        await safe_send({"type": "assistant_state", "state": "standby"})
                    await send_telemetry_snapshot()
                except AIProviderError as exc:
                    await safe_send(
                        {
                            "type": "system_alert",
                            "severity": "error",
                            "message": str(exc),
                        }
                    )
                    await safe_send({"type": "assistant_state", "state": "standby"})
                except Exception as exc:
                    logger.exception("Erro inesperado processando mensagem no WebSocket")
                    await safe_send(
                        {
                            "type": "system_alert",
                            "severity": "error",
                            "message": f"Erro interno ao processar comando: {exc}",
                        }
                    )
                    await safe_send({"type": "assistant_state", "state": "standby"})
    except (WebSocketDisconnect, RuntimeError):
        logger.info("Cliente WebSocket desconectado.")
    except Exception as exc:
        logger.warning("Conexão WebSocket encerrada com erro: %s", exc)
    finally:
        if bg_telemetry is not None:
            bg_telemetry.cancel()
