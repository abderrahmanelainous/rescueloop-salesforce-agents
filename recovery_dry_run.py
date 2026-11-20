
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

app = FastAPI(title="RescueLoop Recovery Dry Run")

CLIENT_ID = os.environ["SALESFORCE_CLIENT_ID"]
CLIENT_SECRET = os.environ["SALESFORCE_CLIENT_SECRET"]
AUTH_BASE = os.environ["SALESFORCE_AUTH_BASE_URL"].rstrip("/")
REDIRECT_URI = os.environ["SALESFORCE_REDIRECT_URI"]

# Strictly limit this test to our fictional data.
EXPECTED_KEY = "NX-OUTAGE-0001"
EXPECTED_CAMPAIGN = "Nexora Assurance - Auto Insurance Demo"

pending = {}
result = {"status": "NOT_STARTED"}


def load_json(filename):
    return json.loads(
        Path(filename).read_text(encoding="utf-8")
    )


def validate_review():
    incident = load_json("demo_incident.json")
    review = load_json("demo_review_v2.json")
    proposal = load_json("recovery_proposal.json")

    valid = all([
        incident.get("synthetic") is True,
        incident["incident_id"] == review["incident_id"],
        incident["incident_id"] == proposal["incident_id"],
        incident["customer"]["submission_key"] == EXPECTED_KEY,
        incident["expected_campaign"] == EXPECTED_CAMPAIGN,
        review["submission_key"] == EXPECTED_KEY,
        review["review_type"] == "synthetic_demo_only",
        review["demo_eligibility_confirmed"] is True,
        review["new_decision"] == "APPROVED_FOR_DEMO_REVIEW",
        review["salesforce_write_authorized"] is False,
        review["customer_outreach_allowed"] is False,
        proposal["target"]["salesforce_object"] == "CampaignMember",
        proposal["target"]["lead_external_id_value"] == EXPECTED_KEY,
        proposal["target"]["campaign_name"] == EXPECTED_CAMPAIGN,
    ])

    if not valid:
        raise ValueError("Demo review validation failed")

    return review


def validate_instance(instance):
    parsed = urlparse(instance)
    host = (parsed.hostname or "").lower()

    return (
        parsed.scheme == "https"
        and (
            host.endswith(".salesforce.com")
            or host.endswith(".force.com")
        )
        and parsed.username is None
        and parsed.password is None
        and parsed.port is None
        and parsed.path in ("", "/")
        and not parsed.query
        and not parsed.fragment
    )


@app.get("/health")
def health():
    return {
        "server": "online",
        "mode": "READ_ONLY",
        "salesforce_writes_enabled": False
    }


@app.get("/auth/salesforce/login")
def login():
    global result

    try:
        validate_review()
    except (ValueError, KeyError, OSError, json.JSONDecodeError):
        result = {"status": "REVIEW_VALIDATION_FAILED"}
        return RedirectResponse("/auth/salesforce/result")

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
        request.query_params.get("error")
        or not code
        or not saved
        or time.time() - saved["created"] > 900
    ):
        result = {"status": "OAUTH_AUTHORIZATION_FAILED"}
        return RedirectResponse("/auth/salesforce/result")

    try:
        review = validate_review()

        async with httpx.AsyncClient(timeout=30) as client:
            # OAuth token exchange (not a CRM write).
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

            if not validate_instance(instance):
                raise ValueError("Unexpected Salesforce instance")

            headers = {
                "Authorization": f"Bearer {token['access_token']}"
            }

            versions = await client.get(
                f"{instance}/services/data/",
                headers=headers
            )
            versions.raise_for_status()

            version = versions.json()[-1]["version"]
            api = f"{instance}/services/data/v{version}"

            async def query(soql):
                response = await client.get(
                    f"{api}/query",
                    headers=headers,
                    params={"q": soql}
                )
                response.raise_for_status()
                return response.json()["records"]

            # Resolve Lead ID using unique Submission Key.
            leads = await query(
                "SELECT Id, Recovery_Status__c "
                "FROM Lead "
                "WHERE Submission_Key__c = 'NX-OUTAGE-0001' "
                "LIMIT 2"
            )

            # Resolve Campaign ID using exact demo name.
            campaigns = await query(
                "SELECT Id FROM Campaign "
                "WHERE Name = "
                "'Nexora Assurance - Auto Insurance Demo' "
                "LIMIT 2"
            )

            if len(leads) != 1 or len(campaigns) != 1:
                result = {
                    "status": "BLOCKED_AMBIGUOUS_OR_MISSING_RECORD",
                    "lead_count": len(leads),
                    "campaign_count": len(campaigns),
                    "salesforce_write_performed": False
                }

            else:
                lead = leads[0]
                campaign = campaigns[0]

                # Fresh duplicate-membership check.
                members = await query(
                    "SELECT Id FROM CampaignMember "
                    f"WHERE LeadId = '{lead['Id']}' "
                    f"AND CampaignId = '{campaign['Id']}' "
                    "LIMIT 2"
                )

                needs_repair = len(members) == 0
                status_valid = (
                    lead["Recovery_Status__c"] == "Investigating"
                )

                ready = needs_repair and status_valid

                result = {
                    "status": (
                        "DRY_RUN_READY"
                        if ready
                        else "DRY_RUN_BLOCKED"
                    ),
                    "incident_id": review["incident_id"],
                    "checked_at": datetime.now(
                        timezone.utc
                    ).isoformat(),
                    "lead_found": True,
                    "campaign_found": True,
                    "recovery_status": lead["Recovery_Status__c"],
                    "existing_membership_count": len(members),
                    "campaign_association_missing": needs_repair,
                    "human_demo_review": review["new_decision"],
                    "would_create_campaign_member": ready,
                    "salesforce_write_authorized": False,
                    "salesforce_write_performed": False,
                    "customer_message_sent": False
                }

                # Store only the read-only preflight result.
                Path("recovery_live_preflight.json").write_text(
                    json.dumps(result, indent=2),
                    encoding="utf-8"
                )

    except (
        httpx.HTTPError,
        ValueError,
        KeyError,
        IndexError,
        OSError,
        json.JSONDecodeError
    ):
        result = {
            "status": "VERIFICATION_FAILED",
            "salesforce_write_performed": False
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
