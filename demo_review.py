
import json
from pathlib import Path
from datetime import datetime, timezone


def load(filename):
    return json.loads(
        Path(filename).read_text(encoding="utf-8")
    )


incident = load("demo_incident.json")
proposal = load("recovery_proposal.json")
previous = load("integrated_approval_result.json")

# Ensure all records concern our fictional incident.
if not (
    incident["incident_id"]
    == proposal["incident_id"]
    == previous["incident_id"]
):
    raise ValueError("Incident identity mismatch")

if incident.get("synthetic") is not True:
    raise ValueError("Only synthetic demo records are supported")

if (
    proposal.get("execution_status") != "BLOCKED"
    or previous.get("approval_status") != "REJECTED"
):
    raise ValueError("Unexpected previous review state")

print("\n=== RESCUELOOP AI - NEW HUMAN REVIEW ===")

print("Incident:", incident["incident_id"])
print("Customer:", incident["customer"]["name"])
print("Submission:", incident["customer"]["submission_key"])
print("Campaign:", incident["expected_campaign"])

print("\nProposed action:")
print("Associate this fictional Lead with the demo Campaign.")

print("\nPrevious decision: REJECTED")
print("Previous rejection will be preserved.")

print("\nIMPORTANT:")
print("- This is a synthetic hackathon demonstration.")
print("- No customer messages will be sent.")
print("- This step will not modify Salesforce.")
print("- Live CRM data must be rechecked before repair.")

eligibility = input(
    "\nConfirm this fictional Lead belongs "
    "to the demo campaign? (YES/NO): "
).strip().upper()

if eligibility == "YES":
    decision = input(
        "Enter APPROVE DEMO or REJECT: "
    ).strip().upper()
else:
    decision = "REJECT"

approved = (
    eligibility == "YES"
    and decision == "APPROVE DEMO"
)

review = {
    "review_id": "NX-INC-001-REVIEW-002",
    "incident_id": incident["incident_id"],
    "submission_key": incident["customer"]["submission_key"],
    "reviewed_at": datetime.now(timezone.utc).isoformat(),
    "review_type": "synthetic_demo_only",
    "previous_decision": "REJECTED",
    "demo_eligibility_confirmed": eligibility == "YES",
    "new_decision": (
        "APPROVED_FOR_DEMO_REVIEW"
        if approved else "REJECTED"
    ),
    "fresh_salesforce_check_required": True,
    "customer_outreach_allowed": False,
    "salesforce_write_authorized": False,
    "salesforce_write_performed": False
}

Path("demo_review_v2.json").write_text(
    json.dumps(review, indent=2),
    encoding="utf-8"
)

print("\n=== HUMAN REVIEW RESULT ===")
print(json.dumps(review, indent=2))
print("\nReview recorded. No Salesforce writes performed.")
