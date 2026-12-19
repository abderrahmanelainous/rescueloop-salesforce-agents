# RescueLoop AI

RescueLoop AI is a Salesforce incident investigation and recovery workbench. It follows a synthetic customer journey from an initial CRM discrepancy through investigation, compliance review, and verified recovery.

- **Live execution** creates a unique submission key and streams actual LangGraph node events through FastAPI and Server-Sent Events.
- **Agent workbench** records findings from three Groq agents and decisions from deterministic compliance rules.
- **Human review** pauses execution at an interrupt backed by SQLite. The same investigation can resume after a service restart.
- **Salesforce evidence** uses OAuth 2.0 with PKCE and read-only REST queries. The recorded demonstration shows a separately authorized CampaignMember repair and the verified Lead status.

## Choose a walkthrough

| Goal | Start here | Requirements |
| --- | --- | --- |
| Inspect the evidence and review a recorded decision | [Recorded workbench](#run-the-recorded-workbench) | Node.js 22+ and bundled synthetic data |
| Follow agent events and resume a paused case | [Live investigation](#run-a-live-investigation) | Python 3.11+, a Groq key and the web client |
| Check fresh CRM records | [Salesforce integration](rescueloop_live/salesforce.py) | A configured Salesforce connection |

~~~mermaid
flowchart LR
  I[Incident] --> E[Gather evidence]
  E --> A[Agent findings]
  A --> C[Compliance checks]
  C --> H[Human review]
  H --> R[Recorded decision]
~~~

## Run the recorded workbench

With Node.js 22 or newer, open PowerShell in this repository:

```powershell
Set-Location ./rescueloop_ui
npm ci
npm run build
npm start
```

Open [the workbench](http://127.0.0.1:5173/). The recorded demonstration uses bundled synthetic evidence and requires no provider credentials.

## Run a live investigation

Use Python 3.11 or newer. From the repository root, copy `.env.example` to `.env` and set `GROQ_API_KEY`. Add your Salesforce settings if you want fresh CRM verification. Register the callback URL in your Salesforce external client app.

```powershell
py -3.11 -m venv ./rescueloop_live/.venv
./rescueloop_live/.venv/Scripts/python.exe -m pip install -r ./rescueloop_live/requirements.txt
./rescueloop_live/.venv/Scripts/python.exe -m rescueloop_live.api
```

With both services running, open [Live execution](http://127.0.0.1:5173/#live) and start an investigation. The backend uses loopback port 8000 and keeps Salesforce record writes disabled.

## Repository layout

- [`rescueloop_ui/`](rescueloop_ui/) contains the React and TypeScript workbench, its local evidence adapter, and browser tests.
- [`rescueloop_live/`](rescueloop_live/) contains the FastAPI service, LangGraph workflow, and SQLite checkpointing.
- The root Python modules contain the original agents and recovery scripts. The root JSON files are synthetic demonstration records.

See the [live execution guide](rescueloop_live/README.md) for tests and configuration and the [design rationale](rescueloop_ui/DESIGN_RATIONALE.md) for UI decisions.
