"""RescueLoop AI — guarded finalization of one verified CRM demo repair.

Local development only. OAuth login and review are read-only. A separate
POST with explicit in-browser confirmation performs a single Lead status PATCH.
No customer email is sent by this script; Salesforce automations may still fire.
"""

import base64
import hashlib
import html
import json
import os
import re
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

load_dotenv()
app = FastAPI(title="RescueLoop AI — CRM Repair Finalization")
CLIENT_ID = os.environ["SALESFORCE_CLIENT_ID"]
CLIENT_SECRET = os.environ["SALESFORCE_CLIENT_SECRET"]
AUTH_BASE = os.environ["SALESFORCE_AUTH_BASE_URL"].rstrip("/")
REDIRECT_URI = os.environ["SALESFORCE_REDIRECT_URI"]

INCIDENT_ID = "NX-INC-001"
SUBMISSION_KEY = "NX-OUTAGE-0001"
CAMPAIGN_NAME = "Nexora Assurance - Auto Insurance Demo"
pending = {}
sessions = {}
last_result = {"status": "NOT_STARTED", "salesforce_write_performed": False}


def local_demo_valid():
    try:
        incident = json.loads(Path("demo_incident.json").read_text(encoding="utf-8"))
        review = json.loads(Path("demo_review_v2.json").read_text(encoding="utf-8"))
        repair = json.loads(Path("recovery_execution_result.json").read_text(encoding="utf-8"))
        return all([
            incident.get("synthetic") is True,
            incident.get("incident_id") == INCIDENT_ID,
            incident.get("customer", {}).get("submission_key") == SUBMISSION_KEY,
            incident.get("expected_campaign") == CAMPAIGN_NAME,
            review.get("incident_id") == INCIDENT_ID,
            review.get("new_decision") == "APPROVED_FOR_DEMO_REVIEW",
            review.get("demo_eligibility_confirmed") is True,
            review.get("customer_outreach_allowed") is False,
            repair.get("incident_id") == INCIDENT_ID,
            repair.get("status") == "CREATED_AND_VERIFIED",
            repair.get("new_campaign_member_count") == 1,
            repair.get("salesforce_write_performed") is True,
        ])
    except (OSError, ValueError, KeyError, TypeError):
        return False


def safe_instance(url):
    p = urlparse(url)
    host = (p.hostname or "").lower()
    return (
        p.scheme == "https"
        and (host.endswith(".salesforce.com") or host.endswith(".force.com"))
        and p.username is None and p.password is None and p.port is None
        and p.path in ("", "/") and not p.query and not p.fragment
    )


def valid_id(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9]{15,18}", value) is not None


async def query_records(client, api, headers, soql):
    r = await client.get(f"{api}/query", headers=headers, params={"q": soql})
    r.raise_for_status()
    data = r.json()
    if data.get("done") is not True:
        raise ValueError("Unexpected paginated Salesforce query")
    return data["records"]


async def inspect_live(client, api, headers):
    leads = await query_records(
        client, api, headers,
        "SELECT Id, FirstName, LastName, Recovery_Status__c FROM Lead "
        "WHERE Submission_Key__c = 'NX-OUTAGE-0001' LIMIT 2",
    )
    campaigns = await query_records(
        client, api, headers,
        "SELECT Id, Name FROM Campaign "
        "WHERE Name = 'Nexora Assurance - Auto Insurance Demo' LIMIT 2",
    )
    if len(leads) != 1 or len(campaigns) != 1:
        return {"ready": False, "reason": "MISSING_OR_AMBIGUOUS_LEAD_OR_CAMPAIGN"}
    lead, campaign = leads[0], campaigns[0]
    lid, cid = lead.get("Id"), campaign.get("Id")
    if not valid_id(lid) or not valid_id(cid):
        return {"ready": False, "reason": "INVALID_SALESFORCE_ID"}
    if lead.get("FirstName") != "Amina" or lead.get("LastName") != "Demo":
        return {"ready": False, "reason": "UNEXPECTED_LEAD_NAME"}
    members = await query_records(
        client, api, headers,
        "SELECT Id FROM CampaignMember "
        f"WHERE LeadId = '{lid}' AND CampaignId = '{cid}' LIMIT 2",
    )
    status = lead.get("Recovery_Status__c")
    if status == "Recovered" and len(members) == 1:
        return {"ready": False, "reason": "ALREADY_RECOVERED", "membership_count": 1}
    ready = status == "Investigating" and len(members) == 1
    return {
        "ready": ready,
        "reason": "READY" if ready else "UNEXPECTED_LEAD_STATUS_OR_MEMBERSHIP_COUNT",
        "lead_id": lid,
        "campaign_id": cid,
        "recovery_status": status,
        "membership_count": len(members),
    }


def show(status, **details):
    global last_result
    last_result = {
        "status": status,
        "incident_id": INCIDENT_ID,
        "customer_message_sent_by_script": False,
        "salesforce_write_performed": False,
        **details,
    }
    return RedirectResponse("/finalize/result", status_code=303)


@app.get("/health")
def health():
    return {"server": "online", "mode": "FINAL_CONFIRMATION_REQUIRED"}


@app.get("/auth/salesforce/login")
def login():
    if not local_demo_valid():
        return show("LOCAL_DEMO_CHECK_FAILED")
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(
        hashlib.sha256(verifier.encode("ascii")).digest()
    ).rstrip(b"=").decode("ascii")
    pending[state] = {"verifier": verifier, "created": time.time()}
    query = urlencode({
        "response_type": "code",
        "client_id": CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "scope": "api",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    })
    return RedirectResponse(f"{AUTH_BASE}/services/oauth2/authorize?{query}")


@app.get("/auth/salesforce/callback")
async def callback(request: Request):
    state = request.query_params.get("state")
    code = request.query_params.get("code")
    saved = pending.pop(state, None) if state else None
    if (request.query_params.get("error") or not code or not saved
            or time.time() - saved["created"] > 600):
        return show("OAUTH_AUTHORIZATION_FAILED")
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            token_r = await client.post(
                f"{AUTH_BASE}/services/oauth2/token",
                data={
                    "grant_type": "authorization_code",
                    "client_id": CLIENT_ID,
                    "client_secret": CLIENT_SECRET,
                    "redirect_uri": REDIRECT_URI,
                    "code": code,
                    "code_verifier": saved["verifier"],
                },
            )
            token_r.raise_for_status()
            token = token_r.json()
            instance = token["instance_url"].rstrip("/")
            if not safe_instance(instance):
                return show("INVALID_SALESFORCE_INSTANCE")
            headers = {"Authorization": f"Bearer {token['access_token']}"}
            versions = await client.get(f"{instance}/services/data/", headers=headers)
            versions.raise_for_status()
            version = versions.json()[-1]["version"]
            session_id = secrets.token_urlsafe(32)
            sessions[session_id] = {
                "api": f"{instance}/services/data/v{version}",
                "token": token["access_token"],
                "csrf": secrets.token_urlsafe(32),
                "created": time.time(),
            }
        r = RedirectResponse("/finalize/review", status_code=303)
        r.set_cookie("rescueloop_finalize", session_id, httponly=True, samesite="lax", max_age=600)
        r.headers["Cache-Control"] = "no-store"
        return r
    except (httpx.HTTPError, ValueError, KeyError, IndexError):
        return show("OAUTH_TOKEN_EXCHANGE_FAILED")


@app.get("/finalize/review", response_class=HTMLResponse)
async def review(request: Request):
    sid = request.cookies.get("rescueloop_finalize")
    session = sessions.get(sid) if sid else None
    if not session or time.time() - session["created"] > 600:
        return show("SESSION_EXPIRED")
    if not local_demo_valid():
        return show("LOCAL_DEMO_CHECK_FAILED")
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            check = await inspect_live(client, session["api"],
                                       {"Authorization": f"Bearer {session['token']}"})
    except (httpx.HTTPError, ValueError, KeyError, IndexError):
        return show("READ_ONLY_PREFLIGHT_FAILED")
    if not check["ready"]:
        return show("FINALIZATION_BLOCKED", reason=check["reason"])

    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>RescueLoop AI — Confirm CRM Finalization</title></head>
    <body style="font:16px sans-serif;max-width:680px;margin:60px auto;line-height:1.6">
    <h1>Confirm one Salesforce Lead status update</h1>
    <p><b>Incident:</b> NX-INC-001<br><b>Lead:</b> Amina Demo<br>
    <b>Submission key:</b> NX-OUTAGE-0001<br>
    <b>Campaign:</b> Nexora Assurance - Auto Insurance Demo</p>
    <p><b>Live CampaignMember count:</b> 1<br>
    <b>Recovery Status:</b> Investigating &rarr; Recovered</p>
    <p>This changes only the fictional demo Lead's Recovery_Status__c field.
    It does not prove the original outage's root cause was resolved. This script
    sends no messages, but Salesforce automation could react to an update.</p>
    <form method="post" action="/finalize/execute">
    <input type="hidden" name="csrf" value="{html.escape(session['csrf'], quote=True)}">
    <button type="submit" style="padding:12px;font-size:16px">Confirm one demo status update</button>
    </form><p><small>Closing this page cancels the update.</small></p>
    </body></html>"""
    return HTMLResponse(page, headers={"Cache-Control": "no-store"})


@app.post("/finalize/execute")
async def execute(request: Request):
    sid = request.cookies.get("rescueloop_finalize")
    session = sessions.pop(sid, None) if sid else None
    if not session or time.time() - session["created"] > 600:
        return show("SESSION_EXPIRED_OR_ALREADY_USED")
    if not local_demo_valid():
        return show("LOCAL_DEMO_CHECK_FAILED")
    raw = (await request.body()).decode("utf-8")
    fields = parse_qs(raw, keep_blank_values=True)
    csrf = fields.get("csrf", [""])[0]
    if not secrets.compare_digest(csrf, session["csrf"]):
        return show("INVALID_CONFIRMATION")

    headers = {"Authorization": f"Bearer {session['token']}"}
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            # Live verification again, immediately before the write.
            check = await inspect_live(client, session["api"], headers)
            if not check["ready"]:
                return show("FINALIZATION_BLOCKED", reason=check["reason"])
            patch = await client.patch(
                f"{session['api']}/sobjects/Lead/{check['lead_id']}",
                headers=headers,
                json={"Recovery_Status__c": "Recovered"},
            )
            if patch.status_code not in (200, 204):
                return show("STATUS_UPDATE_FAILED_NO_RETRY", http_status=patch.status_code)
            verified = await inspect_live(client, session["api"], headers)
            success = verified.get("reason") == "ALREADY_RECOVERED"
            outcome = {
                "status": "RECOVERED_AND_VERIFIED" if success else "UPDATED_VERIFY_MANUALLY",
                "incident_id": INCIDENT_ID,
                "campaign_member_count": verified.get("membership_count"),
                "recovery_status": "Recovered" if success else "UNKNOWN",
                "salesforce_write_performed": True,
                "customer_message_sent_by_script": False,
                "checked_at": datetime.now(timezone.utc).isoformat(),
            }
            global last_result
            last_result = outcome
            Path("recovery_finalization_result.json").write_text(
                json.dumps(outcome, indent=2), encoding="utf-8"
            )
            return RedirectResponse("/finalize/result", status_code=303)
    except (httpx.HTTPError, ValueError, KeyError, IndexError, OSError):
        return show("OUTCOME_UNCERTAIN_CHECK_SALESFORCE_DO_NOT_RETRY",
                    salesforce_write_performed="UNKNOWN")


@app.get("/finalize/result")
def result():
    return JSONResponse(last_result, headers={"Cache-Control": "no-store"})
