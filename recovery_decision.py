
import json
from pathlib import Path
from datetime import datetime, timezone


def load_json(filename):
    return json.loads(
        Path(filename).read_text(encoding="utf-8")
    )


def evaluate_recovery(incident, evidence):

    # 1. Validate that both files refer to the same incident
    if incident["incident_id"] != evidence["incident_id"]:
        raise ValueError("Incident ID mismatch")

    submission_key = incident["customer"]["submission_key"]

    if submission_key != evidence["submission_key"]:
        raise ValueError("Submission Key mismatch")

    # 2. Validate the Salesforce evidence
    if not (
        evidence.get("source") == "salesforce_api"
        and evidence.get("crm_evidence_verified") is True
        and evidence.get("lead_found") is True
        and evidence.get("campaign_found") is True
    ):
        raise ValueError("Salesforce evidence is incomplete")

    # 3. Compare reported problems with verified facts
    reported_missing = incident["observed_problem"][
        "campaign_association_missing"
    ]

    verified_missing = evidence[
        "campaign_association_missing"
    ]

    actual_member_found = evidence[
        "campaign_member_found"
    ]

    if verified_missing == actual_member_found:
        raise ValueError("Inconsistent CampaignMember evidence")

    reported_status = incident["observed_problem"][
        "recovery_status"
    ]

    verified_status = evidence["recovery_status"]

    claims_match = (
        reported_missing == verified_missing
        and reported_status == verified_status
    )

    # 4. Decide whether a recovery proposal is appropriate
    if not claims_match:
        decision = "REINVESTIGATE"
        proposed_action = "Resolve conflicting evidence"
    elif verified_missing:
        decision = "HUMAN_REVIEW_REQUIRED"
        proposed_action = (
            "Review whether the Lead should be linked "
            "to the expected Salesforce Campaign"
        )
    else:
        decision = "NO_CAMPAIGN_REPAIR_NEEDED"
        proposed_action = "No campaign association repair"

    # 5. Preserve safety restrictions
    # The outage is reported, not independently confirmed.
    # No Salesforce writes or customer messages occur here.
    report = {
        "incident_id": incident["incident_id"],
        "generated_at": datetime.now(
            timezone.utc
        ).isoformat(),
        "submission_key": submission_key,
        "crm_evidence_verified": True,
        "incident_claims_match_crm": claims_match,
        "campaign_association_missing": verified_missing,
        "verified_recovery_status": verified_status,
        "reported_timeout_confirmed": False,
        "decision": decision,
        "proposed_action": proposed_action,
        "automatic_recovery_authorized": False,
        "customer_outreach_allowed": False,
        "salesforce_write_performed": False
    }

    return report


if __name__ == "__main__":

    incident = load_json("demo_incident.json")
    evidence = load_json("crm_evidence.json")

    report = evaluate_recovery(incident, evidence)

    Path("recovery_plan.json").write_text(
        json.dumps(report, indent=2),
        encoding="utf-8"
    )

    print(json.dumps(report, indent=2))
    print("\nRecovery plan saved successfully!")
