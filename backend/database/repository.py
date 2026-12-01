"""Repository operations for conversations, memories, tasks, and tool_logs."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import desc, select

from .connection import DatabaseManager, db_manager
from .models import Conversation, Memory, Task, ToolLog

logger = logging.getLogger("deby.repository")


class DebyRepository:
    """Provides safe CRUD/UPSERT access to D.E.B.Y. PostgreSQL tables."""

    def __init__(self, manager: DatabaseManager = db_manager) -> None:
        self._db = manager

    # ------------------------------------------------------------------
    # Conversations
    # ------------------------------------------------------------------
    def add_message(self, role: str, content: str) -> dict[str, Any] | None:
        """Persist a chat message. Returns serialized record or None if DB offline."""
        try:
            with self._db.session_scope() as session:
                msg = Conversation(role=role, content=content)
                session.add(msg)
                session.flush()
                return {
                    "id": msg.id,
                    "role": msg.role,
                    "content": msg.content,
                    "created_at": msg.created_at.isoformat(),
                }
        except Exception as exc:
            logger.warning("Não foi possível salvar mensagem no DB: %s", exc)
            return None

    def get_recent_messages(self, limit: int = 16) -> list[dict[str, Any]]:
        """Fetch recent conversation messages ordered oldest-to-newest."""
        try:
            with self._db.session_scope() as session:
                rows = (
                    session.execute(
                        select(Conversation)
                        .order_by(desc(Conversation.id))
                        .limit(limit)
                    )
                    .scalars()
                    .all()
                )
                return [
                    {
                        "id": r.id,
                        "role": r.role,
                        "content": r.content,
                        "created_at": r.created_at.isoformat(),
                    }
                    for r in reversed(rows)
                ]
        except Exception as exc:
            logger.warning("Não foi possível ler histórico do DB: %s", exc)
            return []

    # ------------------------------------------------------------------
    # Memories (UPSERT)
    # ------------------------------------------------------------------
    def upsert_memory(self, fact_key: str, fact_value: str) -> dict[str, Any]:
        """Insert or update a persistent factual memory by fact_key."""
        normalized_key = fact_key.strip().lower().replace(" ", "_")[:120]
        now = datetime.now(timezone.utc)
        with self._db.session_scope() as session:
            existing = session.execute(
                select(Memory).where(Memory.fact_key == normalized_key)
            ).scalar_one_or_none()

            if existing:
                existing.fact_value = fact_value.strip()
                existing.updated_at = now
                record = existing
                action = "updated"
            else:
                record = Memory(
                    fact_key=normalized_key,
                    fact_value=fact_value.strip(),
                    updated_at=now,
                )
                session.add(record)
                action = "created"

            session.flush()
            return {
                "id": record.id,
                "fact_key": record.fact_key,
                "fact_value": record.fact_value,
                "updated_at": record.updated_at.isoformat(),
                "action": action,
            }

    def list_memories(self, limit: int = 30) -> list[dict[str, Any]]:
        """List stored memories ordered by most recently updated."""
        try:
            with self._db.session_scope() as session:
                rows = (
                    session.execute(
                        select(Memory).order_by(desc(Memory.updated_at)).limit(limit)
                    )
                    .scalars()
                    .all()
                )
                return [
                    {
                        "id": r.id,
                        "fact_key": r.fact_key,
                        "fact_value": r.fact_value,
                        "updated_at": r.updated_at.isoformat(),
                    }
                    for r in rows
                ]
        except Exception as exc:
            logger.warning("Não foi possível ler memórias do DB: %s", exc)
            return []

    # ------------------------------------------------------------------
    # Tasks & Notes
    # ------------------------------------------------------------------
    def create_task(self, title: str) -> dict[str, Any]:
        """Create a new pending task/note."""
        with self._db.session_scope() as session:
            task = Task(title=title.strip()[:255], status="pending")
            session.add(task)
            session.flush()
            return self._serialize_task(task)

    def list_tasks(self, status: str | None = None, limit: int = 30) -> list[dict[str, Any]]:
        """List tasks optionally filtered by status ('pending' or 'completed')."""
        try:
            with self._db.session_scope() as session:
                stmt = select(Task).order_by(desc(Task.created_at)).limit(limit)
                if status in {"pending", "completed"}:
                    stmt = (
                        select(Task)
                        .where(Task.status == status)
                        .order_by(desc(Task.created_at))
                        .limit(limit)
                    )
                rows = session.execute(stmt).scalars().all()
                return [self._serialize_task(r) for r in rows]
        except Exception as exc:
            logger.warning("Não foi possível listar tarefas do DB: %s", exc)
            return []

    def complete_task(self, identifier: str) -> dict[str, Any] | None:
        """Complete a task by numeric ID or substring title match."""
        clean = identifier.strip()
        now = datetime.now(timezone.utc)
        with self._db.session_scope() as session:
            task: Task | None = None
            if clean.isdigit():
                task = session.execute(
                    select(Task).where(Task.id == int(clean))
                ).scalar_one_or_none()
            if task is None and clean:
                task = (
                    session.execute(
                        select(Task)
                        .where(Task.status == "pending")
                        .where(Task.title.ilike(f"%{clean}%"))
                        .order_by(desc(Task.created_at))
                    )
                    .scalars()
                    .first()
                )
            if task is None:
                return None
            task.status = "completed"
            task.completed_at = now
            session.flush()
            return self._serialize_task(task)

    def delete_task(self, task_id: int) -> bool:
        """Delete a task by numeric ID."""
        with self._db.session_scope() as session:
            task = session.execute(
                select(Task).where(Task.id == task_id)
            ).scalar_one_or_none()
            if task is None:
                return False
            session.delete(task)
            return True

    @staticmethod
    def _serialize_task(task: Task) -> dict[str, Any]:
        return {
            "id": task.id,
            "title": task.title,
            "status": task.status,
            "created_at": task.created_at.isoformat(),
            "completed_at": task.completed_at.isoformat() if task.completed_at else None,
        }

    # ------------------------------------------------------------------
    # Tool Logs
    # ------------------------------------------------------------------
    def add_tool_log(
        self, tool_name: str, arguments: dict[str, Any], result_summary: str
    ) -> dict[str, Any] | None:
        """Record an autonomous tool execution in PostgreSQL."""
        try:
            with self._db.session_scope() as session:
                log = ToolLog(
                    tool_name=tool_name[:100],
                    arguments_json=json.dumps(arguments, ensure_ascii=False),
                    result_summary=result_summary[:1000],
                )
                session.add(log)
                session.flush()
                return {
                    "id": log.id,
                    "tool_name": log.tool_name,
                    "arguments_json": log.arguments_json,
                    "result_summary": log.result_summary,
                    "created_at": log.created_at.isoformat(),
                }
        except Exception as exc:
            logger.warning("Não foi possível registrar tool_log no DB: %s", exc)
            return None

    def list_tool_logs(self, limit: int = 15) -> list[dict[str, Any]]:
        """Fetch recent tool execution logs."""
        try:
            with self._db.session_scope() as session:
                rows = (
                    session.execute(
                        select(ToolLog).order_by(desc(ToolLog.id)).limit(limit)
                    )
                    .scalars()
                    .all()
                )
                return [
                    {
                        "id": r.id,
                        "tool_name": r.tool_name,
                        "arguments_json": r.arguments_json,
                        "result_summary": r.result_summary,
                        "created_at": r.created_at.isoformat(),
                    }
                    for r in rows
                ]
        except Exception as exc:
            logger.warning("Não foi possível ler tool_logs do DB: %s", exc)
            return []
