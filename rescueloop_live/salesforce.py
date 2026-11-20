"""OAuth PKCE session and read-only queries for the synthetic live run."""
import base64
import hashlib
import os
import re
import secrets
from datetime import datetime, timezone
from threading import Lock
from time import monotonic
from urllib.parse import urlencode, urlsplit

import httpx

CAMPAIGN = "Nexora Assurance - Auto Insurance Demo"
SF_ID = re.compile(r"[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?")
RUN_ID = re.compile(r"[a-f0-9]{32}")


class SalesforceError(RuntimeError):
    pass


def salesforce_origin(value):
    url = urlsplit(value)
    host = url.hostname or ""
    if (url.scheme != "https" or url.netloc != host
            or not host.endswith((".salesforce.com", ".force.com"))
            or url.path not in ("", "/") or url.query or url.fragment):
        raise SalesforceError("Invalid Salesforce service origin.")
    return f"https://{host}"


class Salesforce:
    def __init__(self):
        self.client_id = os.getenv("SALESFORCE_CLIENT_ID")
        self.client_secret = os.getenv("SALESFORCE_CLIENT_SECRET")
        self.auth_url = os.getenv("SALESFORCE_AUTH_BASE_URL")
        self.redirect_uri = os.getenv("SALESFORCE_REDIRECT_URI")
        self.lock = Lock()
        self.pending = None
        self.session = None

    @property
    def configured(self):
        return all((self.client_id, self.client_secret, self.auth_url, self.redirect_uri))

    @property
    def connected(self):
        with self.lock:
            return self.session is not None

    def authorize(self):
        if not self.configured:
            raise SalesforceError("Salesforce OAuth settings are missing.")
        origin = salesforce_origin(self.auth_url)
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
        digest = hashlib.sha256(verifier.encode("ascii")).digest()
        challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
        with self.lock:
            self.pending = (state, verifier, monotonic() + 600)
        return origin + "/services/oauth2/authorize?" + urlencode({
            "response_type": "code", "client_id": self.client_id,
            "redirect_uri": self.redirect_uri, "scope": "api", "state": state,
            "code_challenge": challenge, "code_challenge_method": "S256",
        })

    async def exchange(self, state, code):
        with self.lock:
            pending = self.pending
            if not pending or not state or not secrets.compare_digest(state, pending[0]):
                raise SalesforceError("The Salesforce login session was not recognized.")
            self.pending = None
        if not code or monotonic() > pending[2]:
            raise SalesforceError("The Salesforce login expired or was cancelled.")
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(
                salesforce_origin(self.auth_url) + "/services/oauth2/token",
                data={
                    "grant_type": "authorization_code", "client_id": self.client_id,
                    "client_secret": self.client_secret, "code": code,
                    "redirect_uri": self.redirect_uri, "code_verifier": pending[1],
                },
            )
            response.raise_for_status()
            token = response.json()
            origin = salesforce_origin(token["instance_url"])
            with self.lock:
                self.session = (origin, token["access_token"])

    def verify(self, run_id):
        if not RUN_ID.fullmatch(run_id):
            raise SalesforceError("Invalid synthetic investigation identifier.")
        with self.lock:
            session = self.session
        if session is None:
            raise SalesforceError("Connect Salesforce before requesting a fresh check.")

        instance, access_token = session
        submission = "NX-LIVE-" + run_id.upper()
        with httpx.Client(timeout=20, headers={"Authorization": f"Bearer {access_token}"}) as client:
            def get(path, **kwargs):
                response = client.get(instance + path, **kwargs)
                if response.status_code == 401:
                    with self.lock:
                        if self.session == session:
                            self.session = None
                    raise SalesforceError("The Salesforce session expired. Reconnect and start a new check.")
                response.raise_for_status()
                return response.json()

            versions = get("/services/data/")
            version = versions[-1]["version"]
            if not re.fullmatch(r"\d+\.0", version):
                raise SalesforceError("Salesforce returned an unsupported API version.")

            def query(soql):
                data = get(f"/services/data/v{version}/query", params={"q": soql})
                if data["done"] is not True:
                    raise SalesforceError("Salesforce returned an incomplete query response.")
                return data["records"]

            leads = query(
                "SELECT Id, Recovery_Status__c FROM Lead "
                f"WHERE Submission_Key__c = '{submission}' LIMIT 2"
            )
            campaigns = query(f"SELECT Id FROM Campaign WHERE Name = '{CAMPAIGN}' LIMIT 2")
            member_count = None
            recovery_status = None
            if len(leads) == len(campaigns) == 1:
                lead_id = leads[0]["Id"]
                campaign_id = campaigns[0]["Id"]
                if not all(SF_ID.fullmatch(value) for value in (lead_id, campaign_id)):
                    raise SalesforceError("Salesforce returned an invalid record identifier.")
                members = query(
                    "SELECT Id FROM CampaignMember "
                    f"WHERE LeadId = '{lead_id}' AND CampaignId = '{campaign_id}' LIMIT 2"
                )
                member_count = len(members)
                raw_status = leads[0].get("Recovery_Status__c")
                recovery_status = raw_status if raw_status in {"Investigating", "Recovered"} else None

        return {
            "source": "salesforce_api", "checked_at": datetime.now(timezone.utc).isoformat(),
            "api_version": version, "crm_evidence_verified": True,
            "lead_found": bool(leads), "campaign_found": bool(campaigns),
            "lead_matches": len(leads), "campaign_matches": len(campaigns),
            "membership_matches": member_count,
            "campaign_member_found": None if member_count is None else bool(member_count),
            "campaign_association_missing": None if member_count is None else member_count == 0,
            "recovery_status": recovery_status,
        }
