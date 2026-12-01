"""Database connection manager with graceful error reporting and auto-schema init."""

from __future__ import annotations

import logging
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Iterator

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from config import get_settings
from .models import Base

logger = logging.getLogger("deby.database")


@dataclass
class DatabaseStatus:
    """Represents live health state of the database connection."""

    connected: bool
    error: str | None = None
    driver: str = "postgresql"


class DatabaseManager:
    """Manages SQLAlchemy engine, sessions, and automatic schema initialization."""

    def __init__(self, database_url: str | None = None) -> None:
        self._database_url = database_url
        self._engine: Engine | None = None
        self._session_factory: sessionmaker[Session] | None = None
        self._status = DatabaseStatus(connected=False, error="Não inicializado")

    @property
    def status(self) -> DatabaseStatus:
        """Return latest known connection status."""
        return self._status

    def _build_engine(self) -> Engine:
        url = self._database_url or get_settings().normalized_database_url
        is_sqlite = url.startswith("sqlite")
        connect_args = {"check_same_thread": False} if is_sqlite else {"connect_timeout": 4}
        self._status.driver = "sqlite" if is_sqlite else "postgresql"
        return create_engine(
            url,
            pool_pre_ping=True,
            future=True,
            connect_args=connect_args,
        )

    def init_db(self) -> DatabaseStatus:
        """Connect to the database and create tables/indexes automatically."""
        try:
            if self._engine is None:
                self._engine = self._build_engine()
                self._session_factory = sessionmaker(
                    bind=self._engine, autoflush=False, autocommit=False, future=True
                )

            with self._engine.connect() as conn:
                conn.execute(text("SELECT 1"))

            Base.metadata.create_all(bind=self._engine)
            self._status = DatabaseStatus(
                connected=True, error=None, driver=self._status.driver
            )
            logger.info("PostgreSQL conectado e tabelas verificadas com sucesso.")
        except SQLAlchemyError as exc:
            msg = self._format_error(exc)
            self._status = DatabaseStatus(
                connected=False, error=msg, driver=self._status.driver
            )
            logger.warning("Falha ao conectar ao banco de dados: %s", msg)
        except Exception as exc:  # pragma: no cover - unexpected driver errors
            msg = str(exc)
            self._status = DatabaseStatus(
                connected=False, error=msg, driver=self._status.driver
            )
            logger.warning("Erro inesperado no banco de dados: %s", msg)
        return self._status

    def check_health(self) -> DatabaseStatus:
        """Verify live connection; attempts re-init if previously disconnected."""
        if not self._status.connected or self._engine is None:
            return self.init_db()
        try:
            with self._engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            self._status = DatabaseStatus(
                connected=True, error=None, driver=self._status.driver
            )
        except SQLAlchemyError as exc:
            self._status = DatabaseStatus(
                connected=False,
                error=self._format_error(exc),
                driver=self._status.driver,
            )
        return self._status

    @contextmanager
    def session_scope(self) -> Iterator[Session]:
        """Yield a transactional SQLAlchemy session, raising RuntimeError if offline."""
        if not self._status.connected or self._session_factory is None:
            status = self.init_db()
            if not status.connected or self._session_factory is None:
                raise RuntimeError(status.error or "Banco de dados indisponível")

        session = self._session_factory()
        try:
            yield session
            session.commit()
        except Exception:
            session.rollback()
            raise
        finally:
            session.close()

    @staticmethod
    def _format_error(exc: SQLAlchemyError) -> str:
        raw = str(exc.__cause__ or exc).strip().splitlines()[0]
        return f"PostgreSQL indisponível: {raw}"


db_manager = DatabaseManager()


def get_db_session() -> DatabaseManager:
    """FastAPI dependency helper returning the singleton DatabaseManager."""
    return db_manager
