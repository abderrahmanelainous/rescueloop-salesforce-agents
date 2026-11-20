"""Durable run history, event cursors and LangGraph checkpoints."""
import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timezone
from uuid import uuid4

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.types import Command

from .workflow import DECISIONS, StageError, build_graph, existing_agent, initial_state

ACTIVE = ("queued", "running")
TERMINAL = ("completed", "failed")


class RunConflict(RuntimeError):
    pass


def now():
    return datetime.now(timezone.utc).isoformat()


class Runs:
    def __init__(self, directory, verify, agent=existing_agent):
        directory.mkdir(parents=True, exist_ok=True)
        self.database = directory / "runs.sqlite3"
        self.checkpoint = sqlite3.connect(directory / "checkpoints.sqlite3", check_same_thread=False)
        self.graph = build_graph(SqliteSaver(self.checkpoint), verify, agent)
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="rescueloop")
        with closing(self.connect()) as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS runs (
                    id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, submission_key TEXT NOT NULL UNIQUE,
                    status TEXT NOT NULL, created_at TEXT NOT NULL, interrupt_id TEXT
                );
                CREATE UNIQUE INDEX IF NOT EXISTS one_active_run
                    ON runs ((1)) WHERE status IN ('queued', 'running');
                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id),
                    at TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS run_cursor ON events (run_id, id);
            """)
            active = db.execute("SELECT id FROM runs WHERE status IN ('queued', 'running')").fetchall()

        for row in active:
            self.reconcile(row["id"])

    def connect(self):
        db = sqlite3.connect(self.database, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    @staticmethod
    def config(run_id):
        return {"configurable": {"thread_id": run_id}}

    @staticmethod
    def append(db, run_id, kind, payload):
        db.execute("INSERT INTO events(run_id, at, type, payload) VALUES (?, ?, ?, ?)",
                   (run_id, now(), kind, json.dumps(payload, ensure_ascii=False)))

    def event(self, run_id, kind, payload, status=None, interrupt_id=None):
        with closing(self.connect()) as db, db:
            if status:
                db.execute("UPDATE runs SET status=?, interrupt_id=? WHERE id=?",
                           (status, interrupt_id, run_id))
            self.append(db, run_id, kind, payload)

    def list(self):
        with closing(self.connect()) as db:
            return [dict(row) for row in db.execute(
                "SELECT runs.*, (SELECT MAX(id) FROM events WHERE run_id=runs.id) AS last_event_id FROM runs ORDER BY created_at DESC LIMIT 30"
            )]

    def get(self, run_id):
        with closing(self.connect()) as db:
            row = db.execute("SELECT runs.*, (SELECT MAX(id) FROM events WHERE run_id=runs.id) AS last_event_id FROM runs WHERE id=?", (run_id,)).fetchone()
        return dict(row) if row else None

    def events(self, run_id, after):
        with closing(self.connect()) as db:
            rows = db.execute("SELECT id, at, type, payload FROM events WHERE run_id=? AND id>? ORDER BY id LIMIT 100",
                              (run_id, after)).fetchall()
        return [{"id": row["id"], "at": row["at"], "type": row["type"], "data": json.loads(row["payload"])}
                for row in rows]

    def start(self, verify_salesforce):
        run_id = uuid4().hex
        state = initial_state(run_id, verify_salesforce)
        case = state["incident"]
        try:
            with closing(self.connect()) as db, db:
                db.execute("INSERT INTO runs VALUES (?, ?, ?, 'queued', ?, NULL)",
                           (run_id, case["incident_id"], case["customer"]["submission_key"], now()))
                self.append(db, run_id, "run_created", {"incident": case, "verify_salesforce": verify_salesforce})
        except sqlite3.IntegrityError as exc:
            raise RunConflict("An investigation is already executing.") from exc
        self.worker.submit(self.execute, run_id, state)
        return self.get(run_id)

    def resume(self, run_id, interrupt_id, decision):
        if decision not in DECISIONS:
            raise RunConflict("Unsupported review decision.")
        try:
            with closing(self.connect()) as db, db:
                result = db.execute(
                    "UPDATE runs SET status='running', interrupt_id=NULL "
                    "WHERE id=? AND status='awaiting_review' AND interrupt_id=?",
                    (run_id, interrupt_id),
                )
                if result.rowcount != 1:
                    raise RunConflict("This review has already changed. Refresh the investigation.")
                self.append(db, run_id, "review_submitted", {"decision": decision})
        except sqlite3.IntegrityError as exc:
            raise RunConflict("Another investigation is executing. Try again after it reaches review.") from exc
        self.worker.submit(self.execute, run_id, Command(resume={interrupt_id: decision}))
        return self.get(run_id)

    def pause(self, run_id, item):
        self.event(run_id, "review_required", {"interrupt_id": item.id, **item.value},
                   status="awaiting_review", interrupt_id=item.id)

    def finish(self, run_id, values):
        self.event(run_id, "run_completed", {
            "approval_status": values["approval_status"], "compliance_decision": values["decision"],
            "salesforce_write_authorized": False, "salesforce_write_performed": False,
        }, status="completed")

    def reconcile(self, run_id):
        snapshot = self.graph.get_state(self.config(run_id))
        pending = [item for task in snapshot.tasks for item in task.interrupts]
        if pending:
            self.pause(run_id, pending[0])
        elif snapshot.values.get("approval_status") and not snapshot.next:
            self.finish(run_id, snapshot.values)
        else:
            self.event(run_id, "run_failed", {
                "message": "The server stopped before this investigation reached a saved review. Start a new run.",
            }, status="failed")

    def execute(self, run_id, value):
        config = self.config(run_id)
        active_node = None
        try:
            if isinstance(value, dict):
                self.event(run_id, "run_started", {}, status="running")
            checkpoint_interrupt = None
            for chunk in self.graph.stream(value, config, stream_mode=["custom", "updates"],
                                           version="v2", durability="sync"):
                data = chunk["data"]
                if chunk["type"] == "custom":
                    active_node = data["node"]
                    self.event(run_id, "node_started", {"node": active_node})
                    continue
                if "__interrupt__" in data:
                    (checkpoint_interrupt,) = data["__interrupt__"]
                    continue
                for node, update in data.items():
                    if "evidence" in update:
                        output = update["evidence"]
                    elif "reports" in update:
                        output = update["reports"][-1]
                    else:
                        output = {"approval_status": update["approval_status"]}
                    self.event(run_id, "node_completed", {"node": node, "output": output})
            if checkpoint_interrupt:
                self.pause(run_id, checkpoint_interrupt)
            else:
                self.finish(run_id, self.graph.get_state(config).values)
        except StageError as exc:
            self.event(run_id, "run_failed", {"node": exc.node, "message": str(exc)}, status="failed")
        except Exception:
            self.event(run_id, "run_failed", {
                "node": active_node, "message": "The live workflow stopped unexpectedly.",
            }, status="failed")

    def close(self):
        self.worker.shutdown(wait=True)
        self.checkpoint.close()
