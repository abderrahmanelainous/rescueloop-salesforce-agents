import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ChevronRight, Database, LockKeyhole, Play, Radio, RefreshCw, ShieldCheck } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { asRecord, string, time, yesNo } from './evidence';
import { Badge, Disclosure, PageTitle, Panel, Rows } from './ui';
import type { Tone } from './ui';

type RunStatus = 'queued' | 'running' | 'awaiting_review' | 'completed' | 'failed';
type Run = { id: string; incident_id: string; submission_key: string; status: RunStatus; created_at: string; last_event_id: number };
type Service = { groq_configured: boolean; salesforce_configured: boolean; salesforce_connected: boolean };
type Event = { id: number; at: string; type: string; data: Record<string, unknown> };
type ReviewDecision = 'APPROVE_REVIEW' | 'REJECT';

const stages = [
  { id: 'evidence', label: 'Salesforce evidence', role: 'Read-only evidence collection' },
  { id: 'technical', label: 'Technical investigation', role: 'GroqCloud · openai/gpt-oss-20b' },
  { id: 'sales_ops', label: 'Sales operations', role: 'GroqCloud · openai/gpt-oss-20b' },
  { id: 'marketing', label: 'Marketing recovery', role: 'GroqCloud · openai/gpt-oss-20b' },
  { id: 'compliance', label: 'Compliance', role: 'Deterministic Python rules' },
  { id: 'human_review', label: 'Human review', role: 'Durable LangGraph checkpoint' },
] as const;

const runStatus: Record<RunStatus, { label: string; tone: Tone }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  running: { label: 'Executing', tone: 'blue' },
  awaiting_review: { label: 'Awaiting review', tone: 'amber' },
  completed: { label: 'Completed', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
};

async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api/live' + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : undefined);
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.detail === 'string' ? error.detail : 'Could not reach the local live service.');
  }
  return response.json() as Promise<T>;
}

function statusFromEvent(event: Event): RunStatus | undefined {
  switch (event.type) {
    case 'run_started':
    case 'review_submitted': return 'running';
    case 'review_required': return 'awaiting_review';
    case 'run_completed': return 'completed';
    case 'run_failed': return 'failed';
    default: return undefined;
  }
}

function LiveRun({ run, onStatus }: { run: Run; onStatus: (id: string, status: RunStatus) => void }) {
  const [events, push] = useReducer((previous: Event[], event: Event) =>
    previous.some((item) => item.id === event.id) ? previous : [...previous, event], []);
  const [reconnecting, setReconnecting] = useState(false);
  const [pending, setPending] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const runId = run.id;
  const reviewPanel = useRef<HTMLDivElement>(null);
  const hydratedThrough = useRef(run.last_event_id);

  useEffect(() => {
    const stream = new EventSource('/api/live/runs/' + runId + '/events');
    stream.onopen = () => setReconnecting(false);
    stream.onerror = () => setReconnecting(true);
    stream.onmessage = (message) => {
      const event = JSON.parse(message.data) as Event;
      push(event);
      const status = statusFromEvent(event);
      if (status && event.id > hydratedThrough.current) onStatus(runId, status);
      if (status === 'completed' || status === 'failed') stream.close();
    };
    return () => stream.close();
  }, [runId, onStatus]);

  const review = events.findLast((event) => event.type === 'review_required');
  const reviewId = review && string(review.data, 'interrupt_id');
  const needsReview = run.status === 'awaiting_review' && !!reviewId;
  const completed = events.findLast((event) => event.type === 'run_completed');
  const error = events.findLast((event) => event.type === 'run_failed');
  const evidence = asRecord(events.find((event) => event.type === 'node_completed' && event.data.node === 'evidence')?.data.output);
  const provenance = evidence.source === 'salesforce_api' ? 'Fresh Salesforce REST API query' : evidence.source === 'not_checked' ? 'Salesforce check skipped' : 'Evidence pending';

  async function submit(decision: ReviewDecision) {
    if (!reviewId) return;
    setPending(true);
    setReviewError('');
    try {
      await api<Run>('/runs/' + runId + '/review', { interrupt_id: reviewId, decision });
    } catch (failure) {
      setReviewError(failure instanceof Error ? failure.message : 'Review could not be submitted.');
    } finally {
      setPending(false);
    }
  }

  return <div className="stack">
    <Panel title="Pipeline execution" subtitle={run.incident_id}
      action={<div className="live-status-actions">
        <Badge tone={runStatus[run.status].tone} dot>{runStatus[run.status].label}</Badge>
        {needsReview && <button className="plain" onClick={() => {
          reviewPanel.current?.focus({ preventScroll: true });
          reviewPanel.current?.scrollIntoView({ block: 'start' });
        }}>Open review<ChevronRight size={14} /></button>}
      </div>}>
      <Rows items={[
        { label: 'Submission Key', value: <code>{run.submission_key}</code> },
        { label: 'Evidence provenance', value: provenance },
        { label: 'Run created', value: <span className="mono">{time(run.created_at)}</span> },
      ]} />
      <div className="inset-stack live-stages">
        {stages.map(({ id, label, role }) => {
          const started = events.findLast((event) => event.type === 'node_started' && event.data.node === id);
          const done = events.findLast((event) => event.type === 'node_completed' && event.data.node === id);
          const failed = error?.data.node === id;
          const paused = id === 'human_review' && run.status === 'awaiting_review';
          const output = asRecord(done?.data.output);
          const skipped = id === 'evidence' && output.source === 'not_checked';
          const status = failed ? 'Failed' : skipped ? 'Skipped' : done ? 'Completed' : paused ? 'Paused' : started ? error ? 'Interrupted' : 'Running' : 'Waiting';
          const stageProvenance = id === 'evidence' ? provenance : id === 'compliance' ? 'Deterministic Python · live workflow state'
            : id === 'human_review' ? 'LangGraph checkpoint · reviewer response'
            : string(output, 'engine') + ' · ' + provenance;
          return <Disclosure key={id} title={<><span className="live-stage-title"><strong>{label}</strong><small>{role}</small></span>
            <Badge tone={failed || status === 'Interrupted' ? 'red' : skipped ? 'neutral' : done ? 'green' : paused ? 'amber' : started ? 'blue' : 'neutral'}>{status}</Badge></>}>
            {done ? <div className="live-output">
              <Rows items={[
                { label: 'Started', value: time(started?.at) },
                { label: 'Completed', value: time(done.at) },
                { label: 'Provenance', value: stageProvenance },
              ]} />
              {id === 'evidence' && <Rows items={[
                { label: 'Checked at', value: time(string(output, 'checked_at')) },
                { label: 'Lead found', value: yesNo(output.lead_found, 'Found', 'No match') },
                { label: 'Campaign found', value: yesNo(output.campaign_found, 'Found', 'No match') },
                { label: 'CampaignMember found', value: yesNo(output.campaign_member_found, 'Found', 'No match') },
              ]} />}
              {output.analysis_scope === 'READ_ONLY_EVIDENCE_TRIAGE' && <p className="live-scope"><Badge tone="amber">Evidence triage</Badge> Campaign repair analysis is gated on verified CRM evidence.</p>}
              {typeof output.ai_analysis === 'string' && <div className="markdown live-analysis"><Markdown skipHtml remarkPlugins={[remarkGfm]} disallowedElements={['img', 'a']} unwrapDisallowed>{output.ai_analysis}</Markdown></div>}
              <Disclosure title={<strong>Recorded node output</strong>}><pre className="json" tabIndex={0}>{JSON.stringify(output, null, 2)}</pre></Disclosure>
            </div> : <p>{failed ? string(error.data, 'message') : paused ? 'Waiting for a reviewer decision.' : started ? 'This node entered execution. Output will appear when it completes.' : 'This node has not started.'}</p>}
          </Disclosure>;
        })}
      </div>
      {reconnecting && <p className="panel-text" role="status">Reconnecting to the event stream…</p>}
      {error && <p className="panel-text live-error" role="alert">{string(error.data, 'message')}</p>}
      <div className="panel-foot"><span><Radio size={15} />Server-sent events from LangGraph</span><span><LockKeyhole size={14} />Salesforce writes disabled</span></div>
    </Panel>
    {run.status === 'awaiting_review' && reviewId && <div ref={reviewPanel} tabIndex={-1}><Panel title="Review investigation findings"
      subtitle="Your decision resumes this saved checkpoint. Approval applies to the findings and leaves Salesforce writes disabled."
      action={<Badge tone="amber">Action required</Badge>}>
      <Rows items={[
        { label: 'Compliance decision', value: <code>{string(review.data, 'compliance_decision') ?? 'Unavailable'}</code> },
        { label: 'Review scope', value: 'Read-only findings' },
        { label: 'Checkpoint', value: <code>{reviewId}</code> },
      ]} />
      {reviewError && <p className="panel-text live-error" role="alert">{reviewError}</p>}
      <div className="panel-foot live-review-actions">
        <button className="button" disabled={pending} onClick={() => void submit('REJECT')}>Reject findings</button>
        <button className="button primary" disabled={pending} onClick={() => void submit('APPROVE_REVIEW')}><ShieldCheck size={16} />Approve findings</button>
      </div>
    </Panel></div>}
    {completed && <Panel title="Investigation complete">
      <Rows items={[
        { label: 'Review result', value: <code>{string(completed.data, 'approval_status')}</code> },
        { label: 'Compliance decision', value: <code>{string(completed.data, 'compliance_decision')}</code> },
        { label: 'Salesforce writes performed', value: yesNo(completed.data.salesforce_write_performed) },
      ]} />
    </Panel>}
  </div>;
}

export function Live() {
  const [service, setService] = useState<Service | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [selected, select] = useState('');
  const [verify, setVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, retryLoad] = useState(0);
  const [authNotice] = useState(() => new URLSearchParams(window.location.search).get('salesforce'));
  const current = runs.find((run) => run.id === selected);
  const active = runs.some((run) => run.status === 'queued' || run.status === 'running');

  useEffect(() => {
    let cancelled = false;
    void Promise.all([api<Service>('/status'), api<Run[]>('/runs')]).then(([status, history]) => {
      if (cancelled) return;
      setService(status);
      setRuns(history);
      select((existing) => history.some((run) => run.id === existing) ? existing : history[0]?.id ?? '');
    }).catch(() => {
      if (!cancelled) setError('The local FastAPI service is unavailable. Start it and retry.');
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [retry]);

  const updateStatus = useCallback((id: string, status: RunStatus) => {
    setRuns((existing) => existing.map((run) => run.id === id && run.status !== status ? { ...run, status } : run));
    if (status === 'failed') {
      void api<Service>('/status').then((currentService) => {
        setService(currentService);
        if (!currentService.salesforce_connected) setVerify(false);
      }).catch(() => {});
    }
  }, []);

  const watchingActive = current?.status === 'queued' || current?.status === 'running';
  useEffect(() => {
    if (!active || watchingActive) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void api<Run[]>('/runs').then((history) => { if (!cancelled) setRuns(history); }).catch(() => {});
    }, 1500);
    return () => { cancelled = true; clearInterval(timer); };
  }, [active, watchingActive]);

  async function start() {
    setBusy(true);
    setError('');
    try {
      const run = await api<Run>('/runs', { verify_salesforce: verify });
      setRuns((existing) => [run, ...existing]);
      select(run.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The investigation could not be started.');
    } finally { setBusy(false); }
  }

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const { url } = await api<{ url: string }>('/salesforce/connect', {});
      window.location.assign(url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The Salesforce connection could not be started.');
      setBusy(false);
    }
  }

  return <>
    <PageTitle title="Live execution" detail="Run a fresh synthetic investigation and follow each LangGraph stage as it executes."
      actions={<button className="button primary" disabled={loading || busy || active || !service?.groq_configured}
        onClick={() => void start()}><Play size={16} fill="currentColor" />Start Live Investigation</button>}>
      <div className="eyebrow"><Radio size={15} />Live execution <Badge tone="blue">Read-only</Badge></div>
    </PageTitle>
    {error && <div className="callout amber-callout live-alert" role="alert"><span>{error}</span>
      {!service && <button className="button" onClick={() => { setError(''); setLoading(true); retryLoad(retry + 1); }}><RefreshCw size={14} />Retry connection</button>}</div>}
    {service && !service.groq_configured && <p className="callout amber-callout live-alert">The local Groq API key is missing. Configure it in the backend and restart FastAPI.</p>}
    {authNotice === 'connection-failed' && <p className="callout amber-callout live-alert" role="alert">Salesforce authorization did not complete. Connect again to retry.</p>}
    <div className="split-grid live-grid">
      <div className="stack">
        <Panel title="Investigation settings">
          <div className="inset-stack">
            <label className="live-checkbox"><input type="checkbox" checked={verify} disabled={!service?.salesforce_connected || busy}
              onChange={(event) => setVerify(event.target.checked)} /><span><strong>Verify Salesforce first</strong><small>Read Lead, Campaign and eligible CampaignMember matches for the new Submission Key.</small></span></label>
            {service && <div className="live-connection">
              <Badge tone={service.salesforce_connected ? 'green' : 'neutral'}>{service.salesforce_connected ? 'Salesforce connected' : 'Salesforce disconnected'}</Badge>
              {service.salesforce_configured && !service.salesforce_connected &&
                <button className="button" disabled={busy} onClick={() => void connect()}><Database size={15} />Connect Salesforce</button>}
            </div>}
          </div>
        </Panel>
        <Panel title="Live run history">
          {runs.length ? <ol className="selection-list live-runs">{runs.map((run) => <li key={run.id}>
            <button className="choice" aria-pressed={selected === run.id} onClick={() => select(run.id)}>
              <span className="choice-icon"><Radio size={17} /></span>
              <span><strong className="mono">…{run.submission_key.slice(-12)}</strong><small>{runStatus[run.status].label} · {time(run.created_at)}</small></span>
              <ChevronRight size={16} />
            </button>
          </li>)}</ol> : <p className="empty">{loading ? 'Loading live run history…' : 'No live runs recorded.'}</p>}
        </Panel>
      </div>
      {current ? <LiveRun key={current.id} run={current} onStatus={updateStatus} />
        : <Panel title="Pipeline execution"><p className="empty">Start a live investigation to see node events and outputs here.</p></Panel>}
    </div>
  </>;
}
