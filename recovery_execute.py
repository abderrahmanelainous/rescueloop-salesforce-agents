"""RescueLoop AI: guarded, single-use demo CampaignMember repair.

Local development only. Requires explicit human confirmation in a browser.
The OAuth callback authenticates but never creates Salesforce records.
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
app = FastAPI(title="RescueLoop AI - Guarded Demo Repair")

CLIENT_ID = os.environ["SALESFORCE_CLIENT_ID"]
CLIENT_SECRET = os.environ["SALESFORCE_CLIENT_SECRET"]
AUTH_BASE = os.environ["SALESFORCE_AUTH_BASE_URL"].rstrip("/")
REDIRECT_URI = os.environ["SALESFORCE_REDIRECT_URI"]

DEMO_KEY = "NX-OUTAGE-0001"
DEMO_CAMPAIGN = "Nexora Assurance - Auto Insurance Demo"
DEMO_INCIDENT = "NX-INC-001"

# Development-only in-memory sessions. Never written to disk.
pending = {}
sessions = {}
last_result = {"status": "NOT_STARTED", "salesforce_write_performed": False}


def read_json(name):
    return json.loads(Path(name).read_text(encoding="utf-8"))


def validate_local_approval():
    """Permit only the specifically reviewed fictional demo scenario."""
    incident = read_json("demo_incident.json")
    previous = read_json("integrated_approval_result.json")
    review = read_json("demo_review_v2.json")
    proposal = read_json("recovery_proposal.json")
    preflight = read_json("recovery_live_preflight.json")

    conditions = [
        incident.get("synthetic") is True,
        incident.get("incident_id") == DEMO_INCIDENT,
        incident.get("customer", {}).get("submission_key") == DEMO_KEY,
        incident.get("expected_campaign") == DEMO_CAMPAIGN,
        previous.get("incident_id") == DEMO_INCIDENT,
        previous.get("approval_status") == "REJECTED",
        review.get("incident_id") == DEMO_INCIDENT,
        review.get("submission_key") == DEMO_KEY,
        review.get("review_type") == "synthetic_demo_only",
        review.get("previous_decision") == "REJECTED",
        review.get("new_decision") == "APPROVED_FOR_DEMO_REVIEW",
        review.get("demo_eligibility_confirmed") is True,
        review.get("customer_outreach_allowed") is False,
        review.get("salesforce_write_authorized") is False,
        proposal.get("incident_id") == DEMO_INCIDENT,
        proposal.get("target", {}).get("salesforce_object") == "CampaignMember",
        proposal.get("target", {}).get("lead_external_id_value") == DEMO_KEY,
        proposal.get("target", {}).get("campaign_name") == DEMO_CAMPAIGN,
        preflight.get("incident_id") == DEMO_INCIDENT,
        preflight.get("status") == "DRY_RUN_READY",
        preflight.get("existing_membership_count") == 0,
        preflight.get("salesforce_write_performed") is False,
    ]
    if not all(conditions):
        raise ValueError("Demo approval or recorded preflight is invalid")


def check_instance_url(url):
    parsed = urlparse(url)
    hostname = (parsed.hostname or "").lower()
    return (
        parsed.scheme == "https"
        and (hostname.endswith(".salesforce.com") or hostname.endswith(".force.com"))
        and parsed.username is None
        and parsed.password is None
        and parsed.port is None
        and parsed.path in ("", "/")
        and not parsed.query
        and not parsed.fragment
    )


def valid_record_id(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9]{15,18}", value) is not None


async def query_records(client, api, headers, soql):
    response = await client.get(
        f"{api}/query", headers=headers, params={"q": soql}
    )
    response.raise_for_status()
    data = response.json()
    if data.get("done") is not True:
        raise ValueError("Unexpected paginated query")
    return data["records"]


async def inspect_live(client, api, headers):
    """Read current Lead, Campaign, and exact CampaignMember relationship."""
    leads = await query_records(
        client, api, headers,
        "SELECT Id, FirstName, LastName, Recovery_Status__c "
        "FROM Lead WHERE Submission_Key__c = 'NX-OUTAGE-0001' LIMIT 2",
    )
    campaigns = await query_records(
        client, api, headers,
        "SELECT Id, Name, Status FROM Campaign "
        "WHERE Name = 'Nexora Assurance - Auto Insurance Demo' LIMIT 2",
    )
    if len(leads) != 1 or len(campaigns) != 1:
        return {"ready": False, "reason": "LEAD_OR_CAMPAIGN_NOT_UNIQUE"}

    lead, campaign = leads[0], campaigns[0]
    lid, cid = lead.get("Id"), campaign.get("Id")
    if not (valid_record_id(lid) and valid_record_id(cid)):
        return {"ready": False, "reason": "INVALID_RECORD_IDS"}
    if not (
        lead.get("FirstName") == "Amina"
        and lead.get("LastName") == "Demo"
        and lead.get("Recovery_Status__c") == "Investigating"
        and campaign.get("Name") == DEMO_CAMPAIGN
        and campaign.get("Status") == "Planned"
    ):
        return {"ready": False, "reason": "DEMO_RECORD_STATE_CHANGED"}

    members = await query_records(
        client, api, headers,
        "SELECT Id, LeadId, CampaignId FROM CampaignMember "
        f"WHERE LeadId = '{lid}' AND CampaignId = '{cid}' LIMIT 2",
    )
    return {
        "ready": len(members) == 0,
        "reason": "READY" if len(members) == 0 else "ALREADY_ASSOCIATED",
        "lead_id": lid,
        "campaign_id": cid,
        "membership_count": len(members),
    }


def outcome(status, **fields):
    global last_result
    last_result = {
        "status": status,
        "incident_id": DEMO_INCIDENT,
        "salesforce_write_performed": False,
        "customer_message_sent_by_script": False,
        **fields,
    }
    return RedirectResponse("/recovery/result", status_code=303)


@app.get("/health")
def health():
    return {"server": "online", "mode": "CONFIRMATION_REQUIRED"}


@app.get("/auth/salesforce/login")
def login():
    try:
        validate_local_approval()
    except (ValueError, KeyError, OSError, json.JSONDecodeError):
        return outcome("LOCAL_APPROVAL_CHECK_FAILED")

    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(
        hashlib.sha256(verifier.encode("ascii")).digest()
    ).rstrip(b"=").decode("ascii")
    pending[state] = {"verifier": verifier, "created": time.time()}

    params = {
        "response_type": "code",
        "client_id": CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "scope": "api",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    return RedirectResponse(
        f"{AUTH_BASE}/services/oauth2/authorize?" + urlencode(params)
    )


@app.get("/auth/salesforce/callback")
async def callback(request: Request):
    state = request.query_params.get("state")
    code = request.query_params.get("code")
    saved = pending.pop(state, None) if state else None
    if (
        request.query_params.get("error")
        or not code
        or not saved
        or time.time() - saved["created"] > 600
    ):
        return outcome("OAUTH_AUTHORIZATION_FAILED")

    try:
        async with httpx.AsyncClient(timeout=25) as client:
            token_response = await client.post(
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
            token_response.raise_for_status()
            token_data = token_response.json()
            instance = token_data["instance_url"].rstrip("/")
            if not check_instance_url(instance):
                raise ValueError("Unexpected Salesforce instance")

            versions_response = await client.get(
                f"{instance}/services/data/",
                headers={"Authorization": f"Bearer {token_data['access_token']}"},
            )
            versions_response.raise_for_status()
            version = versions_response.json()[-1]["version"]

            # Tokens remain in memory for one local browser approval only.
            session_id = secrets.token_urlsafe(32)
            sessions[session_id] = {
                "api": f"{instance}/services/data/v{version}",
                "token": token_data["access_token"],
                "csrf": secrets.token_urlsafe(32),
                "created": time.time(),
            }

        response = RedirectResponse("/recovery/review", status_code=303)
        response.set_cookie(
            "rescueloop_session", session_id,
            httponly=True, samesite="lax", secure=False, max_age=600,
        )
        response.headers["Cache-Control"] = "no-store"
        return response
    except (httpx.HTTPError, ValueError, KeyError, IndexError):
        return outcome("OAUTH_TOKEN_EXCHANGE_FAILED")


@app.get("/recovery/review", response_class=HTMLResponse)
async def review(request: Request):
    session_id = request.cookies.get("rescueloop_session")
    session = sessions.get(session_id) if session_id else None
    if not session or time.time() - session["created"] > 600:
        return outcome("SESSION_EXPIRED")

    try:
        validate_local_approval()
        async with httpx.AsyncClient(timeout=25) as client:
            inspected = await inspect_live(
                client, session["api"],
                {"Authorization": f"Bearer {session['token']}"},
            )
    except (httpx.HTTPError, ValueError, KeyError, OSError, json.JSONDecodeError):
        return outcome("LIVE_PREFLIGHT_FAILED")

    if not inspected["ready"]:
        return outcome("REPAIR_BLOCKED", reason=inspected["reason"])

    # No Salesforce record has been created yet.
    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>RescueLoop Demo Repair</title></head><body style="font:16px sans-serif;max-width:680px;margin:60px auto;line-height:1.6">
    <h1>Confirm one demo Salesforce repair</h1>
    <p><b>Incident:</b> NX-INC-001<br><b>Lead:</b> Amina Demo<br>
    <b>Submission Key:</b> NX-OUTAGE-0001<br>
    <b>Campaign:</b> Nexora Assurance - Auto Insurance Demo</p>
    <p><b>Live check:</b> 0 existing memberships. Recovery Status: Investigating.</p>
    <p>This will create exactly one CampaignMember in your Developer Edition.
    Our script sends no email, but existing Salesforce automation may react to record creation.</p>
    <form method="post" action="/recovery/execute">
    <input type="hidden" name="csrf" value="{html.escape(session['csrf'], quote=True)}">
    <input type="hidden" name="confirmation" value="AUTHORIZE DEMO REPAIR">
    <button type="submit" style="padding:12px;font-size:16px">Execute one demo repair</button>
    </form><p><small>Clicking is the final write authorization. Closing this tab cancels.</small></p>
    </body></html>"""
    return HTMLResponse(page, headers={"Cache-Control": "no-store"})


@app.post("/recovery/execute")
async def execute(request: Request):
    session_id = request.cookies.get("rescueloop_session")
    session = sessions.pop(session_id, None) if session_id else None
    if not session or time.time() - session["created"] > 600:
        return outcome("SESSION_EXPIRED_OR_ALREADY_USED")

    body = (await request.body()).decode("utf-8")
    fields = parse_qs(body, keep_blank_values=True)
    csrf = fields.get("csrf", [""])[0]
    confirmation = fields.get("confirmation", [""])[0]
    if not (
        secrets.compare_digest(csrf, session["csrf"])
        and confirmation == "AUTHORIZE DEMO REPAIR"
    ):
        return outcome("CONFIRMATION_INVALID")

    try:
        validate_local_approval()
        headers = {"Authorization": f"Bearer {session['token']}"}
        async with httpx.AsyncClient(timeout=25) as client:
            # Mandatory second live query immediately before writing.
            inspected = await inspect_live(client, session["api"], headers)
            if not inspected["ready"]:
                return outcome("REPAIR_BLOCKED", reason=inspected["reason"])

            # The only Salesforce data mutation in this application.
            create_response = await client.post(
                f"{session['api']}/sobjects/CampaignMember",
                headers=headers,
                json={
                    "LeadId": inspected["lead_id"],
                    "CampaignId": inspected["campaign_id"],
                },
            )

            if create_response.status_code != 201:
                return outcome(
                    "CREATE_FAILED_NO_RETRY",
                    http_status=create_response.status_code,
                    reason="Check Salesforce permissions or automation; no retry was attempted",
                )

            new_id = create_response.json().get("id")
            # Verify actual Salesforce result using a fresh read.
            checked = await inspect_membership(
                client, session["api"], headers,
                inspected["lead_id"], inspected["campaign_id"],
            )
            success = (
                valid_record_id(new_id)
                and len(checked) == 1
                and checked[0].get("Id") == new_id
            )
            result = {
                "status": "CREATED_AND_VERIFIED" if success else "CREATED_VERIFY_MANUALLY",
                "incident_id": DEMO_INCIDENT,
                "new_campaign_member_count": len(checked),
                "salesforce_write_performed": True,
                "customer_message_sent_by_script": False,
                "checked_at": datetime.now(timezone.utc).isoformat(),
            }
            global last_result
            last_result = result
            Path("recovery_execution_result.json").write_text(
                json.dumps(result, indent=2), encoding="utf-8"
            )
            return RedirectResponse("/recovery/result", status_code=303)
    except (httpx.HTTPError, ValueError, KeyError, IndexError, OSError, json.JSONDecodeError):
        # A network failure after the POST can make write status uncertain.
        return outcome(
            "OUTCOME_UNCERTAIN_RECHECK_SALESFORCE_DO_NOT_RETRY",
            salesforce_write_performed="UNKNOWN",
        )


async def inspect_membership(client, api, headers, lid, cid):
    return await query_records(
        client, api, headers,
        "SELECT Id FROM CampaignMember "
        f"WHERE LeadId = '{lid}' AND CampaignId = '{cid}' LIMIT 2",
    )


@app.get("/recovery/result")
def show_result():
    return JSONResponse(last_result, headers={"Cache-Control": "no-store"})
