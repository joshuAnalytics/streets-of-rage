"""Databricks SQL connection wrapper.

Connects to a SQL warehouse using the Databricks SQL connector. Works both
locally (CLI profile) and inside a Databricks App (auto-injected service
principal credentials).
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from functools import lru_cache

from databricks import sql
from databricks.sdk.core import Config


CATALOG = os.environ.get("SOR_CATALOG", "josh_sandbox_feb_catalog")
SCHEMA = os.environ.get("SOR_SCHEMA", "london_mobility")


def _config() -> Config:
    if os.environ.get("DATABRICKS_APP_NAME"):
        # Auto-injected SP credentials inside a Databricks App.
        return Config()
    profile = os.environ.get("DATABRICKS_CONFIG_PROFILE", "DEFAULT")
    return Config(profile=profile)


@lru_cache(maxsize=1)
def _warehouse_http_path() -> str:
    explicit = os.environ.get("DATABRICKS_WAREHOUSE_HTTP_PATH")
    if explicit:
        return explicit
    wid = os.environ.get("DATABRICKS_WAREHOUSE_ID")
    if not wid:
        raise RuntimeError(
            "DATABRICKS_WAREHOUSE_HTTP_PATH or DATABRICKS_WAREHOUSE_ID must be set"
        )
    return f"/sql/1.0/warehouses/{wid}"


def _server_hostname() -> str:
    cfg = _config()
    host = cfg.host or os.environ.get("DATABRICKS_HOST", "")
    return host.replace("https://", "").replace("http://", "").rstrip("/")


@contextmanager
def connect():
    cfg = _config()
    headers = cfg.authenticate()  # {'Authorization': 'Bearer ...'}
    token = headers["Authorization"].replace("Bearer ", "")
    conn = sql.connect(
        server_hostname=_server_hostname(),
        http_path=_warehouse_http_path(),
        access_token=token,
        catalog=CATALOG,
        schema=SCHEMA,
    )
    try:
        yield conn
    finally:
        conn.close()


def query(stmt: str, params: dict | tuple | None = None) -> list[dict]:
    with connect() as c:
        with c.cursor() as cur:
            if params:
                cur.execute(stmt, params)
            else:
                cur.execute(stmt)
            cols = [d[0] for d in cur.description] if cur.description else []
            return [dict(zip(cols, row)) for row in cur.fetchall()]
