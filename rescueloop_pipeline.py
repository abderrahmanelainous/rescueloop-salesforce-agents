
import json
from pathlib import Path

from langgraph.graph import StateGraph, START, END
from langgraph.types import interrupt, Command
from langgraph.checkpoint.memory import InMemorySaver

from rescueloop_agents_ai_v3 import (
    RescueState,
    technical_agent_ai,
    sales_ops_agent_ai,
    marketing_agent_ai,
    compliance_agent,
    load_json,
)


# =================================================
# 1. EXTENDED WORKFLOW STATE
# =================================================

class PipelineState(RescueState, total=False):
    approval_status: str
    salesforce_write_authorized: bool


# =================================================
# 2. HUMAN APPROVAL NODE
# =================================================

def human_review(state: PipelineState):

    # Block any unexpected recovery decision.
    if state["decision"] != "HUMAN_REVIEW_REQUIRED":
        return {
            "approval_status": "NOT_APPROVED",
            "salesforce_write_authorized": False,
        }

    # Pause the actual multi-agent workflow.
    human_decision = interrupt({
        "type": "HUMAN_APPROVAL_REQUIRED",
        "incident_id": state["incident"]["incident_id"],
        "submission_key": state["incident"]["customer"][
            "submission_key"
        ],
        "campaign": state["incident"]["expected_campaign"],
        "proposed_action": (
            "Review the missing CampaignMember association"
        ),
        "campaign_eligibility_verified": False,
        "salesforce_write_authorized": False,
        "allowed_test_decision": "REJECT",
    })

    # Only rejection is supported in this safety test.
    if human_decision == "REJECT":
        return {
            "approval_status": "REJECTED",
            "salesforce_write_authorized": False,
        }

    return {
        "approval_status": "BLOCKED_UNSUPPORTED_DECISION",
        "salesforce_write_authorized": False,
    }


# =================================================
# 3. BUILD INTEGRATED LANGGRAPH
# =================================================

builder = StateGraph(PipelineState)

builder.add_node("technical", technical_agent_ai)
builder.add_node("sales_ops", sales_ops_agent_ai)
builder.add_node("marketing", marketing_agent_ai)
builder.add_node("compliance", compliance_agent)
builder.add_node("human_review", human_review)

builder.add_edge(START, "technical")
builder.add_edge("technical", "sales_ops")
builder.add_edge("sales_ops", "marketing")
builder.add_edge("marketing", "compliance")
builder.add_edge("compliance", "human_review")
builder.add_edge("human_review", END)

# Development-only checkpoint storage.
checkpointer = InMemorySaver()
workflow = builder.compile(checkpointer=checkpointer)


# =================================================
# 4. EXECUTE AND PAUSE
# =================================================

if __name__ == "__main__":

    incident = load_json("demo_incident.json")
    evidence = load_json("crm_evidence.json")
    plan = load_json("recovery_plan.json")

    initial_state = {
        "incident": incident,
        "evidence": evidence,
        "plan": plan,
        "reports": [],
        "decision": "NOT_EVALUATED",
        "approval_status": "NOT_REQUESTED",
        "salesforce_write_authorized": False,
    }

    config = {
        "configurable": {
            "thread_id": (
                incident["incident_id"]
                + "-integrated-demo"
            )
        }
    }

    print("\n=== RESCUELOOP AI PIPELINE ===")

    # Runs all three AI agents, then compliance.
    # The workflow pauses at human_review.
    paused_result = workflow.invoke(
        initial_state,
        config=config,
    )

    interrupts = paused_result.get("__interrupt__", ())

    if not interrupts:
        raise RuntimeError(
            "Expected human approval interrupt was not reached."
        )

    print("\n=== HUMAN APPROVAL REQUIRED ===")
    print(json.dumps(
        interrupts[0].value,
        indent=2,
    ))

    print("\nThe workflow is now paused.")
    print("For this test, enter REJECT.")

    decision = input("\nYour decision: ").strip().upper()

    if decision != "REJECT":
        print("Test cancelled. No Salesforce action performed.")
        raise SystemExit(0)

    # Resume the SAME LangGraph execution.
    final_state = workflow.invoke(
        Command(resume=decision),
        config=config,
    )

    output = {
        "incident_id": incident["incident_id"],
        "agents_completed": len(final_state["reports"]),
        "final_decision": final_state["decision"],
        "approval_status": final_state["approval_status"],
        "salesforce_write_authorized": final_state[
            "salesforce_write_authorized"
        ],
        "salesforce_write_performed": False,
        "customer_message_sent": False,
    }

    Path("integrated_approval_result.json").write_text(
        json.dumps(output, indent=2),
        encoding="utf-8",
    )

    print("\n=== FINAL WORKFLOW RESULT ===")
    print(json.dumps(output, indent=2))

    print("\nIntegrated workflow completed successfully!")
