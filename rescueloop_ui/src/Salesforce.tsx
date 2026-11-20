import { useState } from 'react';
import { AlertCircle, Check, ChevronRight, Flag, GitBranch, Link2, Unlink2, UserRound } from 'lucide-react';
import { asRecord, caseFacts, string, time, yesNo } from './evidence';
import type { Evidence, Read } from './evidence';
import { Badge, PageTitle, Panel, ResultMark, Rows, SourceLink } from './ui';

const objects = [
  { id: 'lead', title: 'Lead', icon: UserRound },
  { id: 'member', title: 'CampaignMember', icon: Link2 },
  { id: 'campaign', title: 'Campaign', icon: Flag },
] as const;
export type ObjectId = (typeof objects)[number]['id'];

export function Salesforce({ evidence, read, initialObject }: { evidence: Evidence; read: Read; initialObject?: ObjectId }) {
  const [phase, setPhase] = useState<'before' | 'after'>('after');
  const [object, pickObject] = useState<ObjectId>(initialObject ?? 'member');
  const facts = caseFacts(evidence);
  const after = phase === 'after';
  const beforeCount = facts.before.campaign_member_found === false ? 0 : undefined;
  const membershipCount = after ? facts.membership : beforeCount;
  const memberStatus = after ? facts.recovered ? 'Restored' : 'See evidence' : facts.gap ? 'Missing' : 'See evidence';
  const leadStatus = string(after ? facts.final : facts.before, 'recovery_status');
  const selected = objects.find((item) => item.id === object)!;
  const labels = {
    lead: { name: facts.customer ?? 'Customer unavailable', detail: leadStatus ? 'Recovery Status · ' + leadStatus : 'Recovery Status unavailable' },
    member: { name: memberStatus, detail: membershipCount === undefined ? 'Count unavailable' : membershipCount + (membershipCount === 1 ? ' membership' : ' memberships') },
    campaign: { name: facts.campaign ?? 'Campaign name unavailable', detail: facts.before.campaign_found === true ? 'Found in Salesforce snapshot' : 'Inspect Salesforce snapshot' },
  };
  const fields = {
    lead: [
      { label: 'Name', value: facts.customer },
      { label: 'Submission_Key__c', value: facts.submission },
      { label: 'Recovery_Status__c', value: leadStatus },
      ...(after ? [] : [{ label: 'Found in original snapshot', value: yesNo(facts.before.lead_found) }]),
    ],
    member: [
      { label: 'LeadId', value: 'Lookup to Lead.Id' },
      { label: 'CampaignId', value: 'Lookup to Campaign.Id' },
      { label: 'Status', value: after && facts.recovered ? facts.memberStatus : 'Unavailable for selected snapshot' },
      { label: 'Membership count', value: membershipCount },
    ],
    campaign: [
      { label: 'Name', value: facts.campaign },
      { label: 'Found in original snapshot', value: yesNo(facts.before.campaign_found) },
    ],
  };

  return <>
    <PageTitle title="Salesforce recovery" detail="Inspect the Lead, Campaign and relationship across the original and verified states.">
      <div className="eyebrow"><GitBranch size={15} />Historical CRM evidence</div>
    </PageTitle>
    <Panel title="Campaign relationship" subtitle="Select a snapshot and inspect a Salesforce object."
      action={<div className="segmented" role="group" aria-label="Recovery snapshot">
        <button aria-pressed={!after} onClick={() => setPhase('before')}>Before repair</button>
        <button aria-pressed={after} onClick={() => setPhase('after')}>After repair</button>
      </div>}>
      <div className={'relationship ' + (after && facts.recovered ? 'linked' : '')}>
        {objects.map(({ id, title, icon: Icon }) => <button key={id} onClick={() => pickObject(id)} className={'record-node ' + id}
          aria-pressed={object === id}>
          <span className="record-node-top"><span className="choice-icon"><Icon size={19} /></span><code>{title}</code><ChevronRight size={16} /></span>
          <strong>{labels[id].name}</strong><small>{labels[id].detail}</small>
        </button>)}
        <span className="connector one" aria-hidden="true">{after && facts.recovered ? <Check size={15} /> : <Unlink2 size={15} />}</span>
        <span className="connector two" aria-hidden="true">{after && facts.recovered ? <Check size={15} /> : <Unlink2 size={15} />}</span>
      </div>
      <div className="panel-foot"><span>{after ? 'Recorded result' : 'Original evidence snapshot'}</span><SourceLink source={after ? 'finalization' : 'crm'} read={read} /></div>
    </Panel>
    <div className="detail-grid recovery-detail">
      <Panel title={selected.title} subtitle="Salesforce API field reference for the selected record.">
        <Rows items={fields[object].map((item) => ({ ...item, value: item.value === undefined ? 'Unavailable' : <code>{item.value}</code> }))} />
        <div className="panel-foot"><SourceLink source={object === 'campaign' || !after ? 'crm' : 'finalization'} read={read} />
        {object === 'member' && after && facts.recovered && <SourceLink source="confirmation" label="Member status provenance" read={read} />}</div>
      </Panel>
      <Panel title="Verification" action={<Badge tone={facts.recovered ? 'green' : 'neutral'} dot>{facts.recovered ? 'Recovered' : 'See evidence'}</Badge>}>
        <div className={'callout ' + (facts.recovered ? 'green-callout' : 'amber-callout')}>
          {facts.recovered ? <ResultMark /> : <AlertCircle size={18} />}
          <div><strong>{facts.recovered ? 'Salesforce API check passed' : 'Final verification unavailable'}</strong><p className="mono">{time(facts.checkedAt)}</p></div>
        </div>
        <Rows items={[
          { label: 'Execution result', value: <code>{string(asRecord(evidence.repair.data), 'status') ?? 'Unavailable'}</code> },
          { label: 'Finalization result', value: <code>{string(facts.final, 'status') ?? 'Unavailable'}</code> },
          { label: 'Customer message sent by script', value: yesNo(facts.final.customer_message_sent_by_script) },
        ]} />
        <p className="panel-text note"><code>Sent</code> is a CampaignMember status. It does not prove email delivery. Activity from other Salesforce automation is unknown.</p>
        <div className="panel-foot"><SourceLink source="repair" read={read} /></div>
      </Panel>
    </div>
  </>;
}
