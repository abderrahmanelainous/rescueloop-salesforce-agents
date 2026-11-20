# RescueLoop live execution

The workbench has two modes. **Live execution** creates a new synthetic incident and runs the real sequential LangGraph. **Demonstration mode** replays the existing case from local records.

## Start on Windows

Install Python if needed with `winget install -e --id Python.Python.3.11`. Use a separate virtual environment for the live backend.

```powershell
# Run from the cloned repository root.
py -3.11 -m venv .\rescueloop_live\.venv
.\rescueloop_live\.venv\Scripts\python.exe -m pip install -r .\rescueloop_live\requirements.txt
.\rescueloop_live\.venv\Scripts\python.exe -m rescueloop_live.api
```

In a second PowerShell window, start the workbench.

```powershell
Set-Location ./rescueloop_ui
npm ci
npm run build
npm start
```

Open [Live execution](http://127.0.0.1:5173/#live) and click **Start Live Investigation**. The FastAPI process listens on loopback port 8000 for the existing Salesforce OAuth callback. The workbench on port 5173 proxies live API requests to it.

The backend loads its existing Groq and Salesforce settings from the original project configuration. To include a Salesforce read in a run, click **Connect Salesforce**, sign in via the existing PKCE flow, then select **Verify Salesforce first**. OAuth sessions are held in server memory. The Salesforce evidence step makes read-only API requests. A new synthetic Submission Key generally has no matching Lead. Membership is unknown until both a Lead and Campaign are uniquely resolved.

## Execution and review

- The three Groq-backed stages reuse the original role functions and model. When Sales Operations or Marketing declines campaign-repair analysis, the shared model can identify missing evidence for that role. The resulting report identifies the evidence-triage scope.
- The existing deterministic Compliance Agent supplies the recorded decision. The live graph then interrupts for a reviewer to approve or reject the read-only findings, including when compliance directs reinvestigation.
- LangGraph persists checkpoints in `.state/checkpoints.sqlite3`. Run summaries and an ordered event journal live in `.state/runs.sqlite3`. A reconnect resumes from the browser's SSE event cursor. Paused reviews can be resumed after a backend restart. If the process stops during an unpaused run, the service records the failure rather than repeating external model requests automatically.
- Run one backend process per state directory. Set `RESCUELOOP_STATE_DIR` to use a separate directory. The UI shows the 30 most recent runs.
- The live application has no Salesforce mutation or outreach path. Approving findings resumes the investigation and records a review result.

Run the backend checks from the project directory with `.\rescueloop_live\.venv\Scripts\python.exe -m unittest rescueloop_live.test_live`. The suite covers persistence across a restart, stale decisions, SSE cursors, errors, and the handling of a Salesforce response with no Lead match.

See [LangGraph interrupt semantics](https://docs.langchain.com/oss/python/langgraph/interrupts) and [LangGraph streaming](https://docs.langchain.com/oss/python/langgraph/streaming) for the runtime interfaces.

## Verify the live browser flow

With FastAPI and the built workbench running, run the opt-in Playwright test from the UI directory. It starts a new synthetic case and calls Groq three times. To include the Salesforce check, connect in the browser first, then set `RESCUELOOP_TEST_SALESFORCE=1` in the test terminal.

```powershell
Set-Location ./rescueloop_ui
npx playwright install chromium
$env:RESCUELOOP_TEST_LIVE = '1'
npm run test:browser
```

## Separately authorized recovery design

1. Add a separate recovery request and use the verified Lead and Campaign IDs to bind the exact operation to the authorization. Record the approver, evidence version, requested action, expiry, and idempotency key. Findings review stays scoped to investigation.
2. Use a separate writer with narrowly scoped Salesforce permissions. Serialize requests for the same Lead and Campaign. Immediately before any write, confirm eligibility, ID resolution, and current membership. If the relationship already exists, record an already-present outcome. Halt if identity or state is ambiguous.
3. Create a CampaignMember only when the authorized relationship is still absent. Re-query the exact pair after success, duplicate responses, or an ambiguous failure such as a timeout. A retry requires a fresh read and valid authorization. Salesforce rejects creation of an existing membership. [CampaignMember object reference](https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-campaignmember.html)
4. Record the verified membership and outcome under the idempotency key. Require explicit scope for any Lead status update. Test concurrent requests, expired approvals, and ambiguous API responses before enabling the writer.
