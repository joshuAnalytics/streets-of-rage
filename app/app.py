"""FastAPI entrypoint for the Streets of Rage mobility dashboard.

Serves:
  /api/*    -- JSON data endpoints
  /assets/* -- Built React assets
  /         -- React SPA index.html
"""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from server.routes import router as api_router

app = FastAPI(title="Streets of Rage — Mobility Data Analysis")
app.include_router(api_router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


DIST = Path(__file__).resolve().parent / "frontend" / "dist"

if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/")
    def index():
        return FileResponse(DIST / "index.html")

    @app.get("/{full_path:path}")
    def spa(full_path: str):
        # Anything not /api or /assets falls through to the SPA.
        target = DIST / full_path
        if target.is_file():
            return FileResponse(target)
        return FileResponse(DIST / "index.html")
else:
    @app.get("/")
    def index_missing():
        return JSONResponse(
            {"error": "frontend not built", "hint": "run `npm run build` in frontend/"},
            status_code=503,
        )
