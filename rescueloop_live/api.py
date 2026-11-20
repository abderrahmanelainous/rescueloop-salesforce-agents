"""Loopback FastAPI service for synthetic, read-only investigations."""
import asyncio
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from time import monotonic
from typing import Literal
from urllib.parse import urlsplit

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from .runs import TERMINAL, RunConflict, Runs
from .salesforce import Salesforce, SalesforceError

PROJECT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT / ".env")
FRONTEND = "http://127.0.0.1:5173"
LOCAL_ORIGINS = {FRONTEND, "http://localhost:5173"}
API = "/api/live"
CALLBACK = "/auth/salesforce/callback"


class Start(BaseModel):
    model_config = ConfigDict(extra="forbid")
    verify_salesforce: StrictBool = False


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    interrupt_id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,100}$")
    decision: Literal["APPROVE_REVIEW", "REJECT"]


def create_app(directory=None, salesforce=None, agent=None):
    directory = directory or Path(os.getenv("RESCUELOOP_STATE_DIR", PROJECT / "rescueloop_live" / ".state"))
    sf = salesforce if salesforce is not None else Salesforce()

    @asynccontextmanager
    async def lifespan(app):
        app.state.runs = Runs(directory, sf.verify, **({"agent": agent} if agent else {}))
        try:
            yield
        finally:
            app.state.runs.close()

    app = FastAPI(title="RescueLoop Live", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def local_requests(request: Request, call_next):
        from fastapi.responses import JSONResponse
        host = (request.headers.get("host") or "").split(":")[0]
        if host not in {"127.0.0.1", "localhost", "testserver"}:
            return JSONResponse({"detail": "Use the local RescueLoop address."}, status_code=403)
        if request.method == "POST" and request.headers.get("origin") not in LOCAL_ORIGINS:
            return JSONResponse({"detail": "Start or review investigations from the local workbench."}, status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.get(API + "/status")
    def status():
        return {"mode": "read_only", "groq_configured": bool(os.getenv("GROQ_API_KEY")),
                "salesforce_configured": sf.configured, "salesforce_connected": sf.connected}

    @app.post(API + "/salesforce/connect")
    def connect():
        try:
            return {"url": sf.authorize()}
        except SalesforceError as exc:
            raise HTTPException(503, str(exc)) from None

    @app.get(CALLBACK)
    async def callback(state: str | None = None, code: str | None = None):
        try:
            await sf.exchange(state, code)
            result = "connected"
        except Exception:
            result = "connection-failed"
        return RedirectResponse(FRONTEND + "/?salesforce=" + result + "#live", status_code=303)

    @app.get(API + "/runs")
    def list_runs():
        return app.state.runs.list()

    @app.post(API + "/runs", status_code=202)
    def start(body: Start):
        if not agent and not os.getenv("GROQ_API_KEY"):
            raise HTTPException(503, "The Groq API key is missing from the local backend configuration.")
        if body.verify_salesforce and not sf.connected:
            raise HTTPException(409, "Connect Salesforce before requesting a fresh check.")
        try:
            return app.state.runs.start(body.verify_salesforce)
        except RunConflict as exc:
            raise HTTPException(409, str(exc)) from None

    @app.post(API + "/runs/{run_id}/review", status_code=202)
    def review(run_id: str, body: Review):
        if not app.state.runs.get(run_id):
            raise HTTPException(404, "Investigation not found.")
        try:
            return app.state.runs.resume(run_id, body.interrupt_id, body.decision)
        except RunConflict as exc:
            raise HTTPException(409, str(exc)) from None

    @app.get(API + "/runs/{run_id}/events")
    async def stream(run_id: str, request: Request):
        runs = app.state.runs
        if not runs.get(run_id):
            raise HTTPException(404, "Investigation not found.")
        after = request.headers.get("last-event-id", "0")
        cursor = int(after) if after.isascii() and after.isdigit() and len(after) < 18 else 0

        async def stream_events():
            nonlocal cursor
            heartbeat = monotonic()
            while not await request.is_disconnected():
                batch = runs.events(run_id, cursor)
                for event in batch:
                    cursor = event["id"]
                    yield f"id: {cursor}\ndata: {json.dumps(event)}\n\n"
                    if event["type"] in ("run_completed", "run_failed"):
                        return
                if not batch and runs.get(run_id)["status"] in TERMINAL:
                    # Check again in case a terminal event committed between the two reads.
                    if not runs.events(run_id, cursor):
                        return
                if monotonic() - heartbeat > 12:
                    yield ": heartbeat\n\n"
                    heartbeat = monotonic()
                await asyncio.sleep(0.2)

        return StreamingResponse(stream_events(), media_type="text/event-stream",
                                 headers={"X-Accel-Buffering": "no"})

    return app


if __name__ == "__main__":
    callback = urlsplit(os.getenv("SALESFORCE_REDIRECT_URI", ""))
    if callback.geturl() and (
        callback.scheme != "http" or callback.hostname not in {"localhost", "127.0.0.1"}
        or callback.port != 8000 or callback.path != CALLBACK
    ):
        raise SystemExit("Configure the registered Salesforce callback on loopback port 8000 at " + CALLBACK)
    uvicorn.run(create_app(), host="127.0.0.1", port=8000, access_log=False)
