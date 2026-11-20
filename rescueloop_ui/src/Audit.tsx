import { useState } from 'react';
import { ChevronDown, FileJson, ListChecks, Search } from 'lucide-react';
import { asRecord, string, time } from './evidence';
import type { Evidence, SourceKey } from './evidence';
import { Badge, PageTitle, Panel } from './ui';
import type { Tone } from './ui';

const buckets = ['All events', 'Investigation', 'Approval', 'Recovery'] as const;
type Bucket = typeof buckets[number];
const events: { title: string; note: string; group: Exclude<Bucket, 'All events'>; source: SourceKey; stamp?: string; status: string; tone: Tone }[] = [
  { title: 'Synthetic incident reported', note: 'Web form gateway timeout reported for the demo submission.', group: 'Investigation', source: 'incident', status: 'Reported', tone: 'amber' },
  { title: 'Salesforce evidence collected', note: 'Lead and Campaign found, with no CampaignMember in the recorded snapshot.', group: 'Investigation', source: 'crm', stamp: 'checked_at', status: 'Snapshot', tone: 'blue' },
  { title: 'Recovery plan recorded', note: 'Campaign association review proposed. Automatic recovery remained disallowed.', group: 'Investigation', source: 'plan', stamp: 'generated_at', status: 'Recorded', tone: 'blue' },
  { title: 'Groq analysis recorded', note: 'Technical, Sales Operations, and Marketing analyses ran sequentially.', group: 'Investigation', source: 'agents', status: 'Recorded', tone: 'blue' },
  { title: 'Compliance required human review', note: 'Deterministic rules left Salesforce writes unauthorized.', group: 'Approval', source: 'agents', status: 'Review required', tone: 'amber' },
  { title: 'Initial proposal rejected', note: 'Human rejection was recorded in the integrated workflow.', group: 'Approval', source: 'rejection', status: 'Rejected', tone: 'red' },
  { title: 'Demo eligibility review approved', note: 'The new decision authorized review and required fresh Salesforce evidence.', group: 'Approval', source: 'review', stamp: 'reviewed_at', status: 'Review approved', tone: 'blue' },
  { title: 'Repair preflight prepared', note: 'The plan required an explicit write authorization and a duplicate check.', group: 'Recovery', source: 'preflight', status: 'Prepared', tone: 'blue' },
  { title: 'Salesforce dry run completed', note: 'A fresh historical check found zero existing memberships and performed no write.', group: 'Recovery', source: 'dryRun', stamp: 'checked_at', status: 'Dry run', tone: 'blue' },
  { title: 'Controlled repair authorized', note: 'The demo brief confirms separate authorization for the repair.', group: 'Approval', source: 'confirmation', status: 'User-confirmed', tone: 'blue' },
  { title: 'CampaignMember created', note: 'The controlled repair recorded one new membership.', group: 'Recovery', source: 'repair', status: 'Recorded write', tone: 'green' },
  { title: 'Membership verified', note: 'The execution result captured the successful Salesforce verification.', group: 'Recovery', source: 'repair', stamp: 'checked_at', status: 'Verified', tone: 'green' },
  { title: 'Lead set to Recovered and verified', note: 'Salesforce confirmed the updated Lead status and one campaign membership.', group: 'Recovery', source: 'finalization', stamp: 'checked_at', status: 'Verified', tone: 'green' },
];

export function Audit({ evidence }: { evidence: Evidence }) {
  const [filter, setFilter] = useState<Bucket>('All events');
  const [query, setQuery] = useState('');
  const filtered = events.filter((item) => (filter === 'All events' || item.group === filter) &&
    [item.title, item.note, evidence[item.source].file, item.status].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <PageTitle title="Audit & evidence" detail="Expand a workflow event to inspect its source record.">
      <div className="eyebrow"><ListChecks size={15} />Recorded history</div>
    </PageTitle>
    <Panel title="Workflow event ledger" subtitle="Events follow the recovery sequence. Source timestamps reflect when each record was captured."
      action={<span className="ledger-count mono">{filtered.length} of {events.length} events</span>}>
      <div className="audit-filters">
        <div className="segmented" role="group" aria-label="Filter events">{buckets.map((bucket) => <button key={bucket} aria-pressed={filter === bucket} onClick={() => setFilter(bucket)}>{bucket}</button>)}</div>
        <label className="input-with-icon"><Search size={16} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search audit events" placeholder="Search events…" /></label>
      </div>
      {filtered.length > 0 ? <div className="audit-list">
        {filtered.map((item) => {
          const record = evidence[item.source];
          const recorded = record.state !== 'unavailable';
          return <details key={item.title} className="audit-item">
            <summary>
              <span className="audit-icon"><FileJson size={17} /></span>
              <span className="audit-copy"><strong>{item.title}</strong><small className="mono">{record.file}</small></span>
              <time className="audit-time mono" dateTime={item.stamp ? string(asRecord(record.data), item.stamp) : undefined}>{time(item.stamp ? string(asRecord(record.data), item.stamp) : undefined)}</time>
              <Badge tone={recorded ? item.tone : 'neutral'}>{recorded ? item.status : 'Unavailable'}</Badge>
              <ChevronDown className="audit-chevron" size={16} />
            </summary>
            <div className="audit-body">
              <p>{recorded ? item.note : record.reason}</p><Badge tone="blue">{record.provenance}</Badge>
              {record.data && <pre className="json" tabIndex={0}>{JSON.stringify(record.data, null, 2)}</pre>}
            </div>
          </details>;
        })}
      </div> : <p className="empty">No audit events match your filters.</p>}
    </Panel>
  </>;
}
