
import json
from pathlib import Path
from datetime import datetime, timezone


def load(filename):
    return json.loads(
        Path(filename).read_text(encoding="utf-8")
    )


incident = load("demo_incident.json")
evidence = load("crm_evidence.json")
plan = load("recovery_plan.json")
approval = load("integrated_approval_result.json")

incident_id = incident["incident_id"]
submission_key = incident["customer"]["submission_key"]

# Verify that all files refer to the same incident.
if not (
    incident_id
    == evidence["incident_id"]
    == plan["incident_id"]
    == approval["incident_id"]
):
    raise ValueError("Incident identity mismatch")

if not (
    submission_key
    == evidence["submission_key"]
    == plan["submission_key"]
):
    raise ValueError("Submission Key mismatch")

# Check the evidence and proposed repair.
if not (
    incident.get("synthetic") is True
    and evidence.get("source") == "salesforce_api"
    and evidence.get("crm_evidence_verified") is True
    and evidence.get("lead_found") is True
    and evidence.get("campaign_found") is True
    and evidence.get("campaign_member_found") is False
    and evidence.get("campaign_association_missing") is True
    and plan.get("decision") == "HUMAN_REVIEW_REQUIRED"
):
    raise ValueError("Recovery prerequisites not satisfied")

# Check whether the Salesforce snapshot is recent.
checked_at = datetime.fromisoformat(evidence["checked_at"])
age_minutes = (
    datetime.now(timezone.utc) - checked_at
).total_seconds() / 60

snapshot_fresh = 0 <= age_minutes <= 15

# The prior human decision is binding.
approval_status = approval["approval_status"]

blockers = []

if approval_status != "APPROVED":
    blockers.append("No valid human approval")

if not snapshot_fresh:
    blockers.append("Fresh Salesforce verification required")

blockers.append("Campaign eligibility not verified")
blockers.append("Current membership must be rechecked")

proposal = {
    "incident_id": incident_id,
    "proposal_type": "CAMPAIGN_MEMBERSHIP_REPAIR",
    "target": {
        "salesforce_object": "CampaignMember",
        "operation": "CREATE_IF_MISSING",
        "lead_external_id_field": "Submission_Key__c",
        "lead_external_id_value": submission_key,
        "campaign_name": incident["expected_campaign"]
    },
    "evidence": {
        "source": "salesforce_api_snapshot",
        "campaign_association_missing": True,
        "snapshot_fresh": snapshot_fresh
    },
    "human_approval": approval_status,
    "blockers": blockers,
    "execution_status": "BLOCKED",
    "salesforce_write_performed": False,
    "customer_message_sent": False
}

Path("recovery_proposal.json").write_text(
    json.dumps(proposal, indent=2),
    encoding="utf-8"
)

print("\n=== RESCUELOOP RECOVERY PROPOSAL ===")
print(json.dumps(proposal, indent=2))
print("\nRecovery proposal generated successfully!")
