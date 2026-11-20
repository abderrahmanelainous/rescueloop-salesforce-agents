import { useState } from 'react';
import { Check, ChevronRight, CircleCheck, ClipboardCheck, FileSearch, KeyRound, ShieldCheck, X } from 'lucide-react';
import { asRecord, caseFacts, string, strings, time, yesNo } from './evidence';
import type { Evidence, Read, SourceKey } from './evidence';
import { Badge, PageTitle, Panel, Rows, SourceLink } from './ui';
import type { Tone } from './ui';

export function Approval({ evidence, read }: { evidence: Evidence; read: Read }) {
  const [selected, select] = useState(0);
  const proposal = asRecord(evidence.proposal.data);
  const review = asRecord(evidence.review.data);
  const rejected = evidence.rejection.data?.approval_status === 'REJECTED';
  const authorized = evidence.confirmation.data?.controlled_repair_authorized === true;
  const facts = caseFacts(evidence);
  const entries: { title: string; label: string; tone: Tone; detail: string; source: SourceKey; stamp?: string; icon: typeof X }[] = [
    { title: 'Initial proposal rejected', label: rejected ? 'Rejected' : 'Unavailable', tone: 'red', detail: 'The integrated approval run recorded a rejection. The proposal was blocked and the workflow performed no Salesforce write.', source: 'rejection', icon: X },
    { title: 'Demo eligibility reviewed', label: review.demo_eligibility_confirmed === true ? 'Eligibility confirmed' : 'Unavailable', tone: 'blue', detail: 'A new review assessed the synthetic Lead for this specific demo campaign.', source: 'review', stamp: string(review, 'reviewed_at'), icon: FileSearch },
    { title: 'Demo review approved', label: review.new_decision === 'APPROVED_FOR_DEMO_REVIEW' ? 'Review approved' : 'Unavailable', tone: 'blue', detail: 'The decision allowed the proposal to proceed to a fresh Salesforce check. The recorded review still had write authorization set to false.', source: 'review', stamp: string(review, 'reviewed_at'), icon: ClipboardCheck },
    { title: 'Controlled repair authorized', label: authorized ? 'Write authorized' : 'Unavailable', tone: 'blue', detail: 'Separate authorization covered the controlled CampaignMember repair. The demo brief supplies this authorization history.', source: 'confirmation', icon: KeyRound },
    { title: 'Repair verified', label: facts.repairVerified ? 'Verified' : 'See evidence', tone: 'green', detail: 'The execution record verified one new CampaignMember. The Lead status was confirmed in a separate finalization record.', source: 'repair', stamp: string(asRecord(evidence.repair.data), 'checked_at'), icon: CircleCheck },
  ];
  const entry = entries[selected];

  return <>
    <PageTitle title="Human approval" detail="Review the decisions and evidence that controlled the historical Salesforce repair.">
      <div className="eyebrow"><ShieldCheck size={15} />Authorization history</div>
    </PageTitle>
    <div className="approval-phases panel" aria-label="Approval and execution phases">
      <div><FileSearch size={19} /><strong>Review proposal</strong><p>Evaluate eligibility and evidence.</p></div>
      <div><KeyRound size={19} /><strong>Authorize write</strong><p>Grant permission for a defined repair.</p></div>
      <div><Check size={19} /><strong>Execute and verify</strong><p>Perform the approved write and check its result.</p></div>
    </div>
    <div className="split-grid">
      <Panel title="Decision history">
        <ol className="selection-list">
          {entries.map(({ title, label, icon: Icon }, index) => <li key={title}>
            <button className="choice" aria-pressed={selected === index} onClick={() => select(index)}>
              <span className="choice-icon"><Icon size={17} /></span><span><strong>{title}</strong><small>{label}</small></span><ChevronRight size={16} />
            </button>
          </li>)}
        </ol>
      </Panel>
      <Panel title={entry.title} action={<Badge tone={entry.label === 'Unavailable' ? 'neutral' : entry.tone}>{entry.label}</Badge>}>
        <p className="panel-text">{evidence[entry.source].data ? entry.detail : 'This decision record is unavailable.'}</p>
        <Rows items={[
          { label: 'Recorded time', value: <span className="mono">{time(entry.stamp)}</span> },
          { label: 'Provenance', value: evidence[entry.source].provenance },
          ...(selected === 0 ? [{ label: 'Write performed', value: yesNo(evidence.rejection.data?.salesforce_write_performed) }] : []),
          ...(selected === 1 || selected === 2 ? [{ label: 'Review decision', value: <code>{string(review, 'new_decision') ?? 'Unavailable'}</code> }, { label: 'Write authorized at review', value: yesNo(review.salesforce_write_authorized) }] : []),
          ...(selected === 4 ? [{ label: 'Verified new memberships', value: facts.repairVerified ? 1 : undefined }] : []),
        ]} />
        {selected === 0 && <div className="panel-text proposal-blockers">
          <strong>Recorded blockers</strong>
          {strings(proposal.blockers).length ? <ul>{strings(proposal.blockers).map((blocker) => <li key={blocker}>{blocker}</li>)}</ul> : <p>Proposal blockers unavailable.</p>}
          <SourceLink source="proposal" read={read} />
        </div>}
        <div className="panel-foot"><SourceLink source={entry.source} read={read} />{selected === 4 && <SourceLink source="finalization" read={read} />}</div>
      </Panel>
    </div>
  </>;
}
