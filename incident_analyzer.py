
import json
from pathlib import Path


def analyze_incident(file_path):
    # Load the fictional incident
    with open(file_path, "r", encoding="utf-8") as file:
        incident = json.load(file)

    # Extract incident information
    incident_id = incident["incident_id"]
    error = incident["error"]
    customer = incident["customer"]
    observed = incident["observed_problem"]
    safety = incident["safety_rules"]

    # Identify technical signals
    signals = []

    if error["code"] == "UPSTREAM_TIMEOUT":
        signals.append("Integration timeout reported")

    if error["retry_count"] >= 3:
        signals.append("Multiple failed retries reported")

    if observed["campaign_association_missing"]:
        signals.append("Campaign association reported missing")

    # Build a safe investigation plan
    investigation = [
        "Check Salesforce API availability",
        "Find Lead using unique Submission Key",
        "Verify Lead recovery status",
        "Check actual Campaign Member records",
        "Determine whether recovery is necessary"
    ]

    # Actions are blocked until Salesforce evidence
    # is verified and applicable policies are checked.
    report = {
        "incident_id": incident_id,
        "classification": "CRM integration recovery",
        "severity": incident["severity"],
        "customer": customer["name"],
        "submission_key": customer["submission_key"],
        "technical_signals": signals,
        "investigation_plan": investigation,
        "crm_evidence_verified": False,
        "automatic_recovery_authorized": False,
        "customer_outreach_allowed": (
            not safety["require_human_approval_for_outreach"]
            and safety["send_customer_emails"]
        ),
        "next_action": "Verify incident claims against Salesforce",
        "analysis_status": "triage_completed"
    }

    return report


if __name__ == "__main__":
    incident_file = Path("demo_incident.json")

    if not incident_file.exists():
        raise FileNotFoundError(
            "demo_incident.json was not found"
        )

    result = analyze_incident(incident_file)

    print(json.dumps(result, indent=2))
