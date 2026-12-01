"""Automated tests for D.E.B.Y. backend endpoints, tools, DB repository, and WebSocket."""

from __future__ import annotations

import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from ai.base import AIProvider, AIResponse
from config import Settings
from database.connection import DatabaseManager
from database.repository import DebyRepository
import main as app_main
from tools.registry import ToolRegistry


def _build_test_runtime(tmp_db_path: Path) -> app_main.DebyRuntime:
    db_url = f"sqlite:///{tmp_db_path}"
    test_db = DatabaseManager(database_url=db_url)
    test_db.init_db()

    settings = Settings(
        ai_provider="gemini",
        gemini_api_key="test-key",
        database_url=db_url,
    )
    rt = app_main.DebyRuntime(settings)
    rt.repo = DebyRepository(test_db)
    rt.tool_registry = ToolRegistry(rt.repo)

    class MockAIProvider(AIProvider):
        provider_name = "mock-gemini"

        def check_configuration(self):
            return True, None

        async def generate_reply(
            self, user_message, system_prompt, history, tool_registry, on_tool_executed=None
        ):
            rec = tool_registry.execute("get_system_status", {})
            if on_tool_executed:
                res = on_tool_executed(rec)
                if hasattr(res, "__await__"):
                    await res
            return AIResponse(
                text=f"Recebi seu comando: {user_message}",
                provider=self.provider_name,
                model="mock-2.5-flash",
                tools_used=[{"tool_name": rec.tool_name}],
            )

    rt.ai_provider = MockAIProvider()
    app_main.db_manager = test_db
    app_main.runtime = rt
    return rt


def test_health_telemetry_tasks_and_chat_flow() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "deby_test.db"
        _build_test_runtime(db_file)

        client = TestClient(app_main.app)

        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["database"]["connected"] is True

        telemetry = client.get("/api/telemetry")
        assert telemetry.status_code == 200
        sys_data = telemetry.json()["system"]
        assert "cpu_percent" in sys_data
        assert "ram_percent" in sys_data

        created = client.post("/api/tasks", json={"title": "Testar HUD da Deby"})
        assert created.status_code == 200
        task_id = created.json()["task"]["id"]

        tasks = client.get("/api/tasks").json()["tasks"]
        assert any(t["id"] == task_id for t in tasks)

        completed = client.patch(f"/api/tasks/{task_id}/complete")
        assert completed.status_code == 200
        assert completed.json()["task"]["status"] == "completed"

        chat = client.post("/api/chat", json={"text": "Status do sistema", "tts_enabled": False})
        assert chat.status_code == 200
        assert "Recebi seu comando" in chat.json()["message"]["content"]

        history = client.get("/api/history").json()["messages"]
        assert len(history) >= 2


def test_tools_memory_upsert_and_websocket() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "deby_ws.db"
        rt = _build_test_runtime(db_file)

        mem1 = rt.tool_registry.execute(
            "remember_fact", {"key": "criador", "value": "Efraim"}
        )
        assert "salva" in mem1.result_text
        mem2 = rt.tool_registry.execute(
            "remember_fact", {"key": "criador", "value": "Engenheiro Efraim"}
        )
        assert "atualizada" in mem2.result_text

        task_res = rt.tool_registry.execute(
            "manage_notes_or_tasks", {"action": "add", "content": "Calibrar microfone"}
        )
        assert "registrada" in task_res.result_text

        client = TestClient(app_main.app)

        with client.websocket_connect("/ws") as ws:
            init_evt = ws.receive_json()
            assert init_evt["type"] == "init_state"

            ws.send_json({"type": "ping"})
            assert ws.receive_json()["type"] == "pong"

            ws.send_json({"type": "user_message", "text": "Olá Deby", "tts_enabled": False})
            events = []
            for _ in range(5):
                evt = ws.receive_json()
                events.append(evt["type"])
                if evt["type"] == "telemetry_update":
                    break
            assert "assistant_state" in events
            assert "tool_executed" in events
            assert "assistant_message" in events
