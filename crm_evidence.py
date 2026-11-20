
import os
import json
import time
import secrets
import hashlib
import base64
from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import urlencode, urlparse

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import RedirectResponse, JSONResponse

load_dotenv()

app = FastAPI(title="RescueLoop AI - CRM Evidence")

CLIENT_ID = os.environ["SALESFORCE_CLIENT_ID"]
CLIENT_SECRET = os.environ["SALESFORCE_CLIENT_SECRET"]
AUTH_BASE = os.environ["SALESFORCE_AUTH_BASE_URL"].rstrip("/")
REDIRECT_URI = os.environ["SALESFORCE_REDIRECT_URI"]

SUBMISSION_KEY = "NX-OUTAGE-0001"
CAMPAIGN_NAME = "Nexora Assurance - Auto Insurance Demo"

pending = {}
result = {"status": "not_tested"}


@app.get("/health")
def health():
    return {"server": "online", "mode": "read_only"}


@app.get("/auth/salesforce/login")
def login():
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)

    challenge = base64.urlsafe_b64encode(
        hashlib.sha256(verifier.encode()).digest()
    ).rstrip(b"=").decode()

    pending[state] = {
        "verifier": verifier,
        "created": time.time()
    }

    params = {
        "response_type": "code",
        "client_id": CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "scope": "api",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256"
    }

    return RedirectResponse(
        f"{AUTH_BASE}/services/oauth2/authorize?"
        + urlencode(params)
    )


@app.get("/auth/salesforce/callback")
async def callback(request: Request):
    global result

    state = request.query_params.get("state")
    code = request.query_params.get("code")

    saved = pending.pop(state, None) if state else None

    if (
        not saved
        or not code
        or time.time() - saved["created"] > 900
    ):
        result = {"status": "authorization_failed"}
        return RedirectResponse("/auth/salesforce/result")

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            token_response = await client.post(
                f"{AUTH_BASE}/services/oauth2/token",
                data={
                    "grant_type": "authorization_code",
                    "client_id": CLIENT_ID,
                    "client_secret": CLIENT_SECRET,
                    "redirect_uri": REDIRECT_URI,
                    "code": code,
                    "code_verifier": saved["verifier"]
                }
            )
            token_response.raise_for_status()

            token = token_response.json()
            instance = token["instance_url"].rstrip("/")
            access_token = token["access_token"]

            parsed = urlparse(instance)
            hostname = (parsed.hostname or "").lower()

            if not (
                parsed.scheme == "https"
                and (
                    hostname.endswith(".salesforce.com")
                    or hostname.endswith(".force.com")
                )
                and not parsed.username
                and not parsed.password
                and parsed.port is None
                and parsed.path in ("", "/")
                and not parsed.query
                and not parsed.fragment
            ):
                raise ValueError("Invalid Salesforce instance")

            headers = {
                "Authorization": f"Bearer {access_token}"
            }

            versions_response = await client.get(
                f"{instance}/services/data/",
                headers=headers
            )
            versions_response.raise_for_status()

            version = versions_response.json()[-1]["version"]
            api = f"{instance}/services/data/v{version}"

            async def query(soql):
                response = await client.get(
                    f"{api}/query",
                    headers=headers,
                    params={"q": soql}
                )
                response.raise_for_status()
                return response.json().get("records", [])

            # Check Lead in Salesforce
            leads = await query(
                "SELECT Id, Name, Recovery_Status__c "
                "FROM Lead "
                "WHERE Submission_Key__c = "
                f"'{SUBMISSION_KEY}' LIMIT 1"
            )

            # Check Campaign in Salesforce
            campaigns = await query(
                "SELECT Id, Name FROM Campaign "
                f"WHERE Name = '{CAMPAIGN_NAME}' LIMIT 1"
            )

            if not leads or not campaigns:
                result = {
                    "status": "verification_incomplete",
                    "lead_found": bool(leads),
                    "campaign_found": bool(campaigns)
                }
            else:
                lead = leads[0]
                campaign = campaigns[0]

                # Check actual campaign membership
                members = await query(
                    "SELECT Id, Status FROM CampaignMember "
                    f"WHERE LeadId = '{lead['Id']}' "
                    f"AND CampaignId = '{campaign['Id']}' "
                    "LIMIT 1"
                )

                evidence = {
                    "incident_id": "NX-INC-001",
                    "source": "salesforce_api",
                    "checked_at": datetime.now(
                        timezone.utc
                    ).isoformat(),
                    "crm_evidence_verified": True,
                    "lead_found": True,
                    "campaign_found": True,
                    "submission_key": SUBMISSION_KEY,
                    "recovery_status": lead[
                        "Recovery_Status__c"
                    ],
                    "campaign_member_found": bool(members),
                    "campaign_association_missing": not bool(
                        members
                    ),
                    "automatic_recovery_authorized": False
                }

                # Save evidence, never credentials or tokens
                Path("crm_evidence.json").write_text(
                    json.dumps(evidence, indent=2),
                    encoding="utf-8"
                )

                result = {
                    "status": "evidence_collected",
                    **evidence
                }

    except (
        httpx.HTTPError,
        ValueError,
        KeyError,
        IndexError,
        OSError
    ):
        result = {
            "status": "verification_error",
            "message": "Check local server and Salesforce permissions"
        }

    return RedirectResponse(
        "/auth/salesforce/result",
        status_code=303
    )


@app.get("/auth/salesforce/result")
def show_result():
    return JSONResponse(
        result,
        headers={"Cache-Control": "no-store"}
    )
