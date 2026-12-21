"""PostgreSQL connection and query helpers."""

import os
from contextlib import contextmanager
from typing import Any, Iterator

import psycopg
from psycopg.rows import dict_row


def get_database_url() -> str:
    """Read DATABASE_URL from environment variables."""
    database_url = os.getenv("DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("DATABASE_URL environment variable is not set.")
    return database_url


@contextmanager
def get_connection() -> Iterator[psycopg.Connection]:
    """Open a short-lived PostgreSQL connection (pooler-safe)."""
    conn = psycopg.connect(
        get_database_url(),
        row_factory=dict_row,
        prepare_threshold=None,
    )
    try:
        yield conn
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def fetch_all(query: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Run a parameterized SELECT query and return all rows as dicts."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(query, params)
            return list(cur.fetchall())


def fetch_one(query: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> dict[str, Any] | None:
    """Run a parameterized SELECT query and return the first row, or None."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(query, params)
            row = cur.fetchone()
            return dict(row) if row is not None else None


def execute_returning_one(
    query: str,
    params: tuple[Any, ...] | dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Run a parameterized INSERT/UPDATE/DELETE with RETURNING and commit."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(query, params)
            row = cur.fetchone()
        conn.commit()
        return dict(row) if row is not None else None


def execute(query: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> int:
    """Run a parameterized write query, commit, and return affected row count."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(query, params)
            row_count = cur.rowcount
        conn.commit()
        return row_count


def check_db_connection() -> tuple[bool, str]:
    """Safely check PostgreSQL connectivity without exposing credentials."""
    if not os.getenv("DATABASE_URL", "").strip():
        return False, "not_configured"
    try:
        row = fetch_one("SELECT 1 AS ok")
        if row and row.get("ok") == 1:
            return True, "connected"
        return False, "unexpected_response"
    except psycopg.Error:
        return False, "unreachable"
