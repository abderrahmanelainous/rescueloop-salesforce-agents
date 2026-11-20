
import json
from pathlib import Path
from datetime import datetime, timezone


def load(filename):
    return json.loads(
        Path(filename).read_text(encoding="utf-8")
    )


# Load our RescueLoop data
incident = load("demo_incident.json")
evidence = load("crm_evidence.json")
review = load("demo_review_v2.json")
proposal = load("recovery_proposal.json")


# ============================================
# 1. VERIFY INCIDENT IDENTITY
# ============================================

incident_id = incident["incident_id"]
submission_key = incident["customer"]["submission_key"]
campaign_name = incident["expected_campaign"]

if not all([
    incident_id == evidence.get("incident_id"),
    incident_id == review.get("incident_id"),
    incident_id == proposal.get("incident_id"),
    submission_key == evidence.get("submission_key"),
    submission_key == review.get("submission_key"),
    submission_key == proposal["target"].get(
        "lead_external_id_value"
    ),
    campaign_name == proposal["target"].get(
        "campaign_name"
    ),
]):
    raise ValueError("Incident identity mismatch")


# ============================================
# 2. VALIDATE HUMAN REVIEW
# ============================================

review_valid = all([
    incident.get("synthetic") is True,
    review.get("review_type") == "synthetic_demo_only",
    review.get("previous_decision") == "REJECTED",
    review.get("new_decision") == (
        "APPROVED_FOR_DEMO_REVIEW"
    ),
    review.get("demo_eligibility_confirmed") is True,
    review.get("salesforce_write_authorized") is False,
    review.get("customer_outreach_allowed") is False,
])

if not review_valid:
    raise ValueError("Human demo review is invalid")


# ============================================
# 3. VALIDATE SALESFORCE EVIDENCE
# ============================================

evidence_valid = all([
    evidence.get("source") == "salesforce_api",
    evidence.get("crm_evidence_verified") is True,
    evidence.get("lead_found") is True,
    evidence.get("campaign_found") is True,
    evidence.get("campaign_member_found") is False,
    evidence.get("campaign_association_missing") is True,
    evidence.get("recovery_status") == "Investigating",
])

if not evidence_valid:
    raise ValueError("Salesforce evidence is inconsistent")


# ============================================
# 4. VERIFY EVIDENCE COLLECTION ORDER
# ============================================

reviewed_at = datetime.fromisoformat(
    review["reviewed_at"]
)

checked_at = datetime.fromisoformat(
    evidence["checked_at"]
)

if checked_at < reviewed_at:
    raise ValueError(
        "Salesforce evidence predates the latest review"
    )

age_minutes = (
    datetime.now(timezone.utc) - checked_at
).total_seconds() / 60

snapshot_recent = 0 <= age_minutes <= 15


# ============================================
# 5. PREPARE THE RECOVERY PREFLIGHT
# ============================================

preflight = {
    "incident_id": incident_id,
    "submission_key": submission_key,
    "campaign": campaign_name,
    "review_id": review["review_id"],
    "human_review_valid": True,
    "demo_eligibility_confirmed": True,
    "salesforce_evidence_valid": True,
    "snapshot_recent": snapshot_recent,
    "planned_operation": {
        "object": "CampaignMember",
        "action": "CREATE_IF_STILL_MISSING",
        "lead_identifier": submission_key,
        "campaign_name": campaign_name
    },
    "required_before_execution": [
        "Resolve exact Salesforce LeadId and CampaignId",
        "Recheck live CampaignMember membership",
        "Confirm campaign eligibility remains valid",
        "Obtain explicit authorization for the demo write",
        "Verify that no duplicate membership exists"
    ],
    "preflight_status": "PREPARED_FOR_LIVE_RECHECK",
    "salesforce_write_authorized": False,
    "salesforce_write_performed": False,
    "customer_message_sent": False
}


# ============================================
# 6. SAVE AND DISPLAY
# ============================================

Path("recovery_preflight.json").write_text(
    json.dumps(preflight, indent=2),
    encoding="utf-8"
)

print("\n=== RESCUELOOP AI PREFLIGHT ===")
print(json.dumps(preflight, indent=2))

print("\nRecovery preflight prepared successfully!")
print("No Salesforce modifications performed.")
