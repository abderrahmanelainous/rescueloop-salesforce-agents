# RescueLoop AI · Recovery Workbench

This local React and TypeScript interface presents Nexora Assurance’s synthetic auto insurance case, NX-INC-001. It uses the existing project’s saved Salesforce evidence, agent reports, approval decisions, dry-run output, and verified repair results. It opens on the recovery overview with an optional seven-step demonstration.

For an actual run with Groq, fresh Salesforce evidence, and the LangGraph review checkpoint, see [live execution setup](../rescueloop_live/README.md).

## Launch the recorded workbench on Windows

Install Node.js 22 or newer if needed with `winget install -e --id OpenJS.NodeJS.LTS`. Open a new PowerShell window after installation.

```powershell
Set-Location ./rescueloop_ui
npm ci
npm run build
npm start
```

Open [the local workbench](http://127.0.0.1:5173/). Vite serves the UI and its same-origin read-only JSON endpoint on port 5173. The app expects the source JSON files in the parent directory. In a managed Windows shell that blocks Node’s ancestor path inspection, set `$env:NODE_OPTIONS='--preserve-symlinks --preserve-symlinks-main'` before running npm commands.

For hot reload on an unrestricted Windows shell, use `npm run dev`. In a managed shell where the Vite dependency optimizer cannot enumerate the parent directory, use the build-and-start commands above.

## Workbench

| Screen | Interactions |
| --- | --- |
| Overview | Open recovery stages and Salesforce objects. Inspect the final verification. Copy the incident ID and submission key. Start the recorded demo. |
| Investigation | Compare the reported incident with Salesforce findings. Expand hypotheses and inspect their provenance. |
| Agent workbench | Select each sequential stage, inspect structured outcomes, and expand recorded analysis and constraints. |
| Human approval | Select a historical decision and inspect its evidence. Review approval, write authorization, and execution have separate roles. |
| Salesforce recovery | Switch between Before and After, select a relationship node, and inspect field names and verification. |
| Audit & evidence | Search or filter the event ledger and expand individual evidence extracts. |
| Demonstration | Navigate seven scenes with Next, Previous, chapter buttons, or the arrow keys. Restart or exit from any stage. Escape exits or closes the evidence inspector. |

Search workbench with `Ctrl+K` or `Cmd+K`. Search supports incident ID, submission key, customer name, view titles, and evidence names. The incident picker contains the one recorded case.

## Connected evidence

| Source | Purpose |
| --- | --- |
| `demo_incident.json` | Reported synthetic timeout, incident context, and submission key |
| `crm_evidence.json` | Original Salesforce findings for Lead, Campaign, and CampaignMember |
| `recovery_plan.json` | Proposed recovery and outstanding verification |
| `agent_workflow_ai_v3_result.json` | Three GroqCloud analysis reports and the deterministic compliance decision |
| `integrated_approval_result.json` | Initial rejection and denied write authorization |
| `recovery_proposal.json` | Blocked CampaignMember repair proposal |
| `demo_review_v2.json` | Synthetic eligibility review and approval scope |
| `recovery_preflight.json` | Preflight prerequisites |
| `recovery_live_preflight.json` | Saved result of the historical dry run |
| `recovery_execution_result.json` | CampaignMember creation and verification |
| `recovery_finalization_result.json` | Verified Lead Recovery Status and final membership count |
| `server/demo-confirmation.json` | User-confirmed fictional email, separate repair authorization, Salesforce member status, and labeled final-result fallback |

The recorded views and demonstration use historical or synthetic evidence. Displayed timestamps are UTC and refer to source capture or verification. Source excerpts preserve their original offsets. Missing or unreadable sources have an unavailable state. A missing finalization file specifically falls back to the separately labeled user-confirmed demo result.

The `Sent` Salesforce CampaignMember status does not establish email delivery. The finalization record reports that its script did not directly send a message. Activity from other Salesforce automation is unknown.

## Implementation and verification

- `src/` contains the React screens, responsive shell, evidence model, and CSS design system. See [DESIGN_RATIONALE.md](DESIGN_RATIONALE.md) for design decisions and references.
- `server/evidence.mjs` serves `GET /api/evidence` through Vite. It resolves only allowlisted JSON files, validates the incident ID, and projects approved fields. It has no Salesforce or Groq client and does not import the Python scripts. The built and development servers share the same adapter.
- `server/evidence.test.mjs` checks field projection, unavailable sources, fallback provenance, and write rejection. Run `npm test`.
- `tests/workbench.spec.mjs` covers the customer journey through the case, clipboard, search, provenance, approvals, comparison, audit filters, mobile navigation, and replay isolation. Run `npx playwright install chromium` once, then `npm run test:browser`. To use an existing Chrome, set `RESCUELOOP_CHROME` to its executable path.
- `npm run typecheck` checks TypeScript. `npm run build` also produces the bundle in `dist/`.

The recorded workbench needs only Node.js. Live execution additionally needs the FastAPI service. The original Python runtime is required for the separate Salesforce scripts. If its interpreter is missing, Python 3.11 is available via `winget install -e --id Python.Python.3.11`.
