import { useState } from 'react';
import { ChevronRight, CircuitBoard, Megaphone, Network, ShieldCheck, Users } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { asRecord, string, time, yesNo } from './evidence';
import type { Evidence, Read } from './evidence';
import { Badge, Disclosure, PageTitle, Panel, Rows, SourceLink } from './ui';

const roles = [
  { name: 'Technical investigation', match: 'Technical Agent', icon: CircuitBoard, responsibility: 'Assess the reported timeout and separate CRM evidence from possible causes.', inputs: 'Synthetic web form incident and Salesforce evidence snapshot', next: 'Retrieve gateway and upstream logs, then check workflow and queued job logs.' },
  { name: 'Sales operations', match: 'Sales Operations Agent', icon: Users, responsibility: 'Assess the Lead record, CRM consistency, and duplicate Lead risk.', inputs: 'Salesforce evidence snapshot and existing Lead status' },
  { name: 'Marketing recovery', match: 'Marketing Agent', icon: Megaphone, responsibility: 'Evaluate the campaign relationship, eligibility, and possible downstream effects.', inputs: 'Expected campaign and verified missing association' },
  { name: 'Compliance', match: 'Compliance Agent', icon: ShieldCheck, responsibility: 'Apply policy checks and gate the workflow on human review.', inputs: 'Upstream agent outcomes and deterministic policy rules' },
] as const;

export function Agents({ evidence, read }: { evidence: Evidence; read: Read }) {
  const [index, select] = useState(0);
  const current = roles[index];
  const source = evidence.agents.data?.agent_reports;
  const reports = Array.isArray(source) ? source.map(asRecord) : [];
  const report = reports.find((entry) => entry.agent === current.match);
  const deterministic = current.match === 'Compliance Agent';
  const outputs = report ? [
    ...(index === 0 ? [{ label: 'Reported error', value: string(report, 'reported_error') }, { label: 'Outage independently verified', value: yesNo(report.outage_independently_verified) }] : []),
    ...(index === 1 ? [{ label: 'Lead found', value: yesNo(report.lead_found) }, { label: 'Membership found', value: yesNo(report.campaign_member_found) }, { label: 'Recovery Status', value: string(report, 'recovery_status') }, { label: 'Agent evidence snapshot', value: time(string(report, 'evidence_snapshot_at')) }] : []),
    ...(index === 2 ? [{ label: 'Target campaign', value: string(report, 'target_campaign') }, { label: 'Association missing', value: yesNo(report.association_missing) }, { label: 'Eligibility verified', value: yesNo(report.campaign_eligibility_verified) }] : []),
    ...(deterministic ? [{ label: 'Decision', value: <code>{string(report, 'decision') ?? 'Unavailable'}</code> }, { label: 'Human approval required', value: yesNo(report.human_approval_required) }] : []),
  ] : [];

  return <>
    <PageTitle title="Agent workbench" detail="Inspect the output from each stage of the recorded LangGraph run.">
      <div className="eyebrow"><Network size={15} />Sequential workflow</div>
    </PageTitle>
    <div className="split-grid">
      <Panel title="Execution order" subtitle="Each stage received the preceding workflow state.">
        <ol className="selection-list">
          {roles.map(({ name, icon: Icon }, position) => <li key={name}>
            <button className="choice" aria-pressed={index === position} onClick={() => select(position)}>
              <span className="choice-icon"><Icon size={17} /></span>
              <span><strong>{name}</strong><small>{position === 3 ? 'Deterministic Python' : 'Groq-powered analysis'}</small></span>
              <ChevronRight size={16} />
            </button>
          </li>)}
        </ol>
      </Panel>
      <Panel title={current.name} subtitle={current.responsibility} action={<Badge tone={report ? 'blue' : 'amber'}>{report ? 'Recorded output' : 'Unavailable'}</Badge>}>
        <Rows items={[
          { label: 'Execution engine', value: deterministic ? 'Deterministic Python rules' : 'GroqCloud · openai/gpt-oss-20b' },
          { label: 'Input evidence', value: current.inputs },
          ...outputs,
        ]} />
        {report ? <div className="inset-stack" key={current.name}>
          <div className="callout blue-callout"><Network size={18} /><div><strong>Recorded next step</strong><p>{string(report, 'recommended_action') ?? string(report, 'recommendation') ?? ('next' in current ? current.next : 'Unavailable')}</p></div></div>
          <Disclosure title={<strong>{deterministic ? 'Recorded policy outcome' : 'Recorded analysis'}</strong>}>
            {deterministic ? <p>{string(report, 'recommendation') ?? 'Recommendation unavailable.'}</p> : <div className="markdown">
              <Markdown skipHtml remarkPlugins={[remarkGfm]} disallowedElements={['img', 'a']} unwrapDisallowed>{string(report, 'ai_analysis') ?? 'Analysis unavailable.'}</Markdown>
            </div>}
          </Disclosure>
          <Disclosure title={<strong>Constraints</strong>}>
            <Rows items={[
              { label: 'Salesforce write authorized', value: yesNo(report.salesforce_write_authorized) },
              ...(typeof report.customer_outreach_allowed === 'boolean' ? [{ label: 'Customer outreach allowed', value: yesNo(report.customer_outreach_allowed) }] : []),
              ...(typeof report.human_review_required === 'boolean' ? [{ label: 'Human review required', value: yesNo(report.human_review_required) }] : []),
            ]} />
          </Disclosure>
        </div> : <p className="empty">This agent’s recorded output is unavailable.</p>}
        <div className="panel-foot"><SourceLink source="agents" read={read} /></div>
      </Panel>
    </div>
  </>;
}
