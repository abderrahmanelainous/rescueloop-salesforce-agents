
import json
from pathlib import Path
from typing import TypedDict

from langgraph.graph import StateGraph, START, END
from langgraph.types import interrupt, Command
from langgraph.checkpoint.memory import InMemorySaver


class ApprovalState(TypedDict):
    incident_id: str
    submission_key: str
    campaign: str
    recovery_decision: str
    approval_status: str
    salesforce_write_authorized: bool


def human_approval_gate(state: ApprovalState):

    # Never request execution if the prior decision
    # does not explicitly require human review.
    if state["recovery_decision"] != "HUMAN_REVIEW_REQUIRED":
        return {
            "approval_status": "BLOCKED",
            "salesforce_write_authorized": False
        }

    # Pause execution here.
    decision = interrupt({
        "type": "HUMAN_APPROVAL_REQUIRED",
        "incident_id": state["incident_id"],
        "submission_key": state["submission_key"],
        "proposed_action": (
            "Review whether to associate the Lead "
            "with the expected Campaign"
        ),
        "campaign": state["campaign"],
        "eligibility_verified": False,
        "outreach_authorized": False,
        "allowed_test_decision": "REJECT"
    })

    if decision == "REJECT":
        return {
            "approval_status": "REJECTED",
            "salesforce_write_authorized": False
        }

    return {
        "approval_status": "BLOCKED_INVALID_DECISION",
        "salesforce_write_authorized": False
    }


# Build LangGraph approval workflow
builder = StateGraph(ApprovalState)

builder.add_node("human_review", human_approval_gate)

builder.add_edge(START, "human_review")
builder.add_edge("human_review", END)

# In-memory checkpoint for this local test.
checkpointer = InMemorySaver()
graph = builder.compile(checkpointer=checkpointer)


if __name__ == "__main__":

    incident = json.loads(
        Path("demo_incident.json").read_text(
            encoding="utf-8"
        )
    )

    agent_result = json.loads(
        Path("agent_workflow_ai_v3_result.json").read_text(
            encoding="utf-8"
        )
    )

    if (
        incident["incident_id"]
        != agent_result["incident_id"]
    ):
        raise ValueError("Incident ID mismatch")

    initial_state = {
        "incident_id": incident["incident_id"],
        "submission_key": incident["customer"]["submission_key"],
        "campaign": incident["expected_campaign"],
        "recovery_decision": agent_result["final_decision"],
        "approval_status": "PENDING",
        "salesforce_write_authorized": False,
    }

    config = {
        "configurable": {
            "thread_id": incident["incident_id"]
        }
    }

    print("\nStarting human approval workflow...")

    first_result = graph.invoke(
        initial_state,
        config=config
    )

    if "__interrupt__" not in first_result:
        raise RuntimeError(
            "Expected human approval checkpoint"
        )

    print("\n=== WORKFLOW PAUSED ===")
    print(json.dumps(
        first_result["__interrupt__"][0].value,
        indent=2
    ))

    print("\nHuman decision required.")
    print("For this safe test, enter REJECT.")

    decision = input("\nYour decision: ").strip().upper()

    if decision != "REJECT":
        print("Test cancelled. No actions performed.")
        raise SystemExit(0)

    # Resume the paused graph with the human decision.
    final_state = graph.invoke(
        Command(resume=decision),
        config=config
    )

    output = {
        "incident_id": final_state["incident_id"],
        "approval_status": final_state["approval_status"],
        "salesforce_write_authorized": final_state[
            "salesforce_write_authorized"
        ],
        "salesforce_write_performed": False
    }

    Path("approval_result.json").write_text(
        json.dumps(output, indent=2),
        encoding="utf-8"
    )

    print("\n=== FINAL APPROVAL RESULT ===")
    print(json.dumps(output, indent=2))

    print("\nHuman approval checkpoint test completed!")
