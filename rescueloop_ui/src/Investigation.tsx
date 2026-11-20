import { AlertTriangle, CircleCheck, Database, FileSearch } from 'lucide-react';
import { asRecord, caseFacts, number, string, time, yesNo } from './evidence';
import type { Evidence, Read } from './evidence';
import { Badge, CopyField, Disclosure, PageTitle, Panel, Rows, SourceLink } from './ui';

export function Investigation({ evidence, read, notify }: { evidence: Evidence; read: Read; notify: (value: string) => void }) {
  const info = caseFacts(evidence);
  const verified = info.before.crm_evidence_verified === true;
  const agents = evidence.agents.data?.agent_reports;
  const technical = Array.isArray(agents) ? agents.map(asRecord).find((agent) => agent.agent === 'Technical Agent') : undefined;
  const plan = asRecord(evidence.plan.data);

  return <>
    <PageTitle title="Incident investigation" detail="Trace the reported interruption and the Salesforce records used to establish the CRM issue.">
      <div className="eyebrow incident-label"><FileSearch size={15} /><CopyField value={info.id} label="incident ID" notify={notify} /><span className="eyebrow-divider" /><span>CRM integration recovery</span></div>
    </PageTitle>
    <div className="detail-grid">
      <div className="stack">
        <Panel title="Reported trigger" action={<Badge tone={evidence.incident.data ? 'amber' : 'neutral'}>{evidence.incident.data ? 'Reported' : 'Unavailable'}</Badge>}>
          <div className="callout amber-callout"><AlertTriangle size={18} /><div><strong>Simulated web-form outage</strong><p>The timeout was reported in the synthetic incident. The outage and its root cause were not independently established.</p></div></div>
          <Rows items={[
            { label: 'Reported error', value: <code>{string(info.error, 'code') ?? 'Unavailable'}</code> },
            { label: 'Reported retries', value: number(info.error, 'retry_count') },
            { label: 'Source', value: string(asRecord(evidence.incident.data), 'source') },
            { label: 'Report timestamp', value: time(undefined) },
          ]} />
          <div className="panel-foot"><SourceLink source="incident" read={read} /></div>
        </Panel>
        <Panel title="Salesforce findings" action={<Badge tone={verified ? 'green' : 'neutral'}>{verified ? 'Verified' : 'Unavailable'}</Badge>}>
          <div className="callout blue-callout"><Database size={18} /><div><strong>Original Salesforce snapshot</strong><p>This evidence describes the state before the controlled demo repair.</p></div></div>
          <Rows items={[
            { label: 'Lead', value: yesNo(info.before.lead_found, 'Found', 'Absent') },
            { label: 'Campaign', value: yesNo(info.before.campaign_found, 'Found', 'Absent') },
            { label: 'CampaignMember', value: yesNo(info.before.campaign_member_found, 'Found', 'Missing') },
            { label: 'Lead Recovery Status', value: string(info.before, 'recovery_status') },
            { label: 'Snapshot checked', value: <span className="mono">{time(string(info.before, 'checked_at'))}</span> },
          ]} />
          <div className="panel-foot"><SourceLink source="crm" read={read} /></div>
        </Panel>
      </div>
      <div className="stack">
        <Panel title="Case details" action={<Badge dot tone={info.recovered ? 'green' : 'neutral'}>{info.recovered ? 'Recovered' : 'Historical'}</Badge>}>
          <Rows items={[
            { label: 'Customer', value: info.customer },
            { label: 'Customer email', value: info.email },
            { label: 'Submission key', value: <CopyField value={info.submission} label="submission key" notify={notify} /> },
            { label: 'Expected campaign', value: info.campaign },
          ]} />
          <div className="panel-foot"><SourceLink source="confirmation" label="Demo contact provenance" read={read} /></div>
        </Panel>
        <Panel title="Open questions">
          <div className="inset-stack">
            <Disclosure title={<><Badge tone="amber">Not verified</Badge><strong>Outage root cause</strong></>}>
              <p>Corroborating gateway, upstream service and workflow execution logs were absent from the recorded investigation.</p>
              <SourceLink source="plan" read={read} />
            </Disclosure>
            <Disclosure title={<><Badge tone="blue">Inferred</Badge><strong>Possible failure paths</strong></>}>
              {technical ? <ul><li>The upstream call may have timed out before membership creation.</li><li>A Salesforce workflow or trigger may have failed.</li><li>A downstream retry may have ended after Lead creation.</li></ul> : <p>Technical agent report unavailable.</p>}
              <SourceLink source="agents" read={read} />
            </Disclosure>
          </div>
        </Panel>
        <Panel title="Investigation disposition">
          <div className="callout green-callout"><CircleCheck size={18} /><div><strong>{info.gap ? 'CRM gap established' : 'Check the recovery plan'}</strong><p>{string(plan, 'proposed_action') ?? 'Recovery plan unavailable.'}</p></div></div>
          <div className="panel-foot"><SourceLink source="plan" read={read} /></div>
        </Panel>
      </div>
    </div>
  </>;
}
