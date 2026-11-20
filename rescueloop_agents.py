
import json
from pathlib import Path
from typing import Any, TypedDict

from langgraph.graph import StateGraph, START, END


class RescueState(TypedDict):
    incident: dict[str, Any]
    evidence: dict[str, Any]
    plan: dict[str, Any]
    reports: list[dict[str, Any]]
    decision: str


def technical_agent(state: RescueState):
    incident = state["incident"]

    report = {
        "agent": "Technical Agent",
        "reported_error": incident["error"]["code"],
        "reported_retries": incident["error"]["retry_count"],
        "outage_independently_verified": False,
        "recommendation": (
            "Inspect gateway logs before confirming "
            "the root cause"
        )
    }

    return {"reports": state["reports"] + [report]}


def sales_ops_agent(state: RescueState):
    evidence = state["evidence"]
    incident = state["incident"]

    matching_key = (
        incident["customer"]["submission_key"]
        == evidence.get("submission_key")
    )

    crm_verified = (
        evidence.get("source") == "salesforce_api"
        and evidence.get("crm_evidence_verified") is True
        and evidence.get("lead_found") is True
        and evidence.get("campaign_found") is True
        and matching_key
    )

    report = {
        "agent": "Sales Operations Agent",
        "crm_evidence_valid": crm_verified,
        "lead_found": evidence.get("lead_found"),
        "recovery_status": evidence.get(
            "recovery_status"
        ),
        "campaign_member_found": evidence.get(
            "campaign_member_found"
        ),
        "recommendation": (
            "Review missing campaign association"
            if crm_verified
            and evidence.get("campaign_association_missing")
            else "Recheck CRM evidence"
        )
    }

    return {"reports": state["reports"] + [report]}


def marketing_agent(state: RescueState):
    incident = state["incident"]
    evidence = state["evidence"]

    missing = (
        evidence.get("crm_evidence_verified") is True
        and evidence.get("campaign_association_missing") is True
    )

    report = {
        "agent": "Marketing Agent",
        "target_campaign": incident["expected_campaign"],
        "association_missing": missing,
        "campaign_eligibility_verified": False,
        "recommendation": (
            "Request campaign eligibility review"
            if missing
            else "No campaign repair proposed"
        )
    }

    return {"reports": state["reports"] + [report]}


def compliance_agent(state: RescueState):
    incident = state["incident"]
    evidence = state["evidence"]
    plan = state["plan"]

    ids_match = (
        incident["incident_id"] == evidence.get("incident_id")
        == plan.get("incident_id")
    )

    keys_match = (
        incident["customer"]["submission_key"]
        == evidence.get("submission_key")
        == plan.get("submission_key")
    )

    evidence_valid = (
        ids_match
        and keys_match
        and evidence.get("source") == "salesforce_api"
        and evidence.get("crm_evidence_verified") is True
        and evidence.get("lead_found") is True
        and evidence.get("campaign_found") is True
    )

    if not evidence_valid:
        decision = "REINVESTIGATE"
    elif (
        evidence.get("campaign_association_missing") is True
        and plan.get("decision") == "HUMAN_REVIEW_REQUIRED"
    ):
        decision = "HUMAN_REVIEW_REQUIRED"
    elif evidence.get("campaign_member_found") is True:
        decision = "NO_REPAIR_NEEDED"
    else:
        decision = "REINVESTIGATE"

    report = {
        "agent": "Compliance Agent",
        "decision": decision,
        "customer_outreach_allowed": False,
        "salesforce_write_authorized": False,
        "human_approval_required": (
            decision == "HUMAN_REVIEW_REQUIRED"
        ),
        "recommendation": (
            "Do not perform Salesforce writes. "
            "Obtain eligibility and policy review first."
        )
    }

    return {
        "reports": state["reports"] + [report],
        "decision": decision
    }


# Build the LangGraph workflow
builder = StateGraph(RescueState)

builder.add_node("technical", technical_agent)
builder.add_node("sales_ops", sales_ops_agent)
builder.add_node("marketing", marketing_agent)
builder.add_node("compliance", compliance_agent)

builder.add_edge(START, "technical")
builder.add_edge("technical", "sales_ops")
builder.add_edge("sales_ops", "marketing")
builder.add_edge("marketing", "compliance")
builder.add_edge("compliance", END)

workflow = builder.compile()


def load_json(filename):
    return json.loads(
        Path(filename).read_text(encoding="utf-8")
    )


if __name__ == "__main__":
    initial_state = {
        "incident": load_json("demo_incident.json"),
        "evidence": load_json("crm_evidence.json"),
        "plan": load_json("recovery_plan.json"),
        "reports": [],
        "decision": "NOT_EVALUATED"
    }

    final_state = workflow.invoke(initial_state)

    output = {
        "incident_id": final_state["incident"]["incident_id"],
        "agent_reports": final_state["reports"],
        "final_decision": final_state["decision"],
        "salesforce_write_performed": False,
        "customer_message_sent": False
    }

    Path("agent_workflow_result.json").write_text(
        json.dumps(output, indent=2),
        encoding="utf-8"
    )

    print(json.dumps(output, indent=2))
    print("\nLangGraph workflow completed successfully!")
