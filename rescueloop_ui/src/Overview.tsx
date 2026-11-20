import { Activity, ArrowUpRight, Check, ChevronRight, CircleCheck, Flag, GitBranch, Layers3, Link2, Play, ShieldCheck, UserRound } from 'lucide-react';
import { caseFacts, time } from './evidence';
import type { Evidence, Read } from './evidence';
import type { Go, Page } from './navigation';
import { ArrowAction, Badge, CopyField, PageTitle, Panel, ResultMark, Rows } from './ui';
import type { Tone } from './ui';

export function Overview({ evidence, go, read, replay, notify }: {
  evidence: Evidence; go: Go; read: Read; replay: () => void; notify: (message: string) => void;
}) {
  const info = caseFacts(evidence);
  const has = (source: keyof Evidence) => evidence[source].state !== 'unavailable';
  const stages: { icon: typeof Flag; title: string; detail: string; status: string; tone: Tone; page: Page }[] = [
    { icon: Flag, title: 'Application interruption reported', detail: has('incident') ? 'Simulated timeout in the auto insurance web form.' : 'Incident report unavailable.', status: has('incident') ? 'Reported' : 'Unavailable', tone: 'amber', page: 'investigation' },
    { icon: GitBranch, title: 'Salesforce relationship inspected', detail: info.gap ? 'Lead and Campaign found. CampaignMember was missing.' : 'Inspect the original Salesforce snapshot.', status: info.gap ? 'Verified' : 'See evidence', tone: info.gap ? 'green' : 'neutral', page: 'investigation' },
    { icon: Layers3, title: 'Specialized agents investigated', detail: has('agents') ? 'Three Groq agents, followed by deterministic compliance.' : 'Recorded reports unavailable.', status: has('agents') ? 'Recorded' : 'Unavailable', tone: 'blue', page: 'agents' },
    { icon: ShieldCheck, title: 'Human review gated the repair', detail: has('rejection') && has('review') ? 'Initial rejection, demo eligibility review, and separate write authorization.' : 'Inspect available decision records and provenance.', status: 'Review history', tone: 'blue', page: 'approval' },
    { icon: CircleCheck, title: info.recovered ? 'Salesforce confirmed recovery' : 'Salesforce recovery outcome', detail: info.recovered ? 'One campaign membership verified. Lead marked Recovered.' : 'Inspect the finalization record.', status: info.recovered ? 'Verified' : 'See evidence', tone: info.recovered ? 'green' : 'neutral', page: 'salesforce' },
  ];

  return <>
    <PageTitle title="Auto insurance application recovery"
      detail="CRM integration recovery for a synthetic Nexora Assurance application."
      actions={<button className="button primary" data-replay-trigger onClick={replay}><Play size={16} fill="currentColor" />Replay demonstration</button>}>
      <div className="eyebrow incident-label"><Activity size={14} /><CopyField value={info.id} label="incident ID" notify={notify} /><span className="eyebrow-divider" /><span>Incident record</span></div>
    </PageTitle>

    <section className={'outcome ' + (info.recovered ? 'success' : 'pending')} aria-label="Latest recorded outcome">
      {info.recovered ? <ResultMark /> : <span className="result-mark"><Activity size={22} /></span>}
      <div className="outcome-text">
        <strong>{info.recovered ? 'Recovered and verified in Salesforce' : 'Final verification unavailable'}</strong>
        <p>{info.recovered ? 'Campaign membership restored. Lead recovery status confirmed.' : 'Open the finalization record for details.'}</p>
      </div>
      <button className="button outcome-action" onClick={() => read('finalization')}>Verification record<ArrowUpRight size={15} /></button>
    </section>

    <div className="overview-grid">
      <Panel title="Recovery lifecycle" subtitle="From the reported interruption to recorded verification." className="lifecycle"
        action={<Badge dot tone={info.recovered ? 'green' : 'neutral'}>{info.recovered ? 'Recovered' : 'Historical record'}</Badge>}>
        <ol className="stage-list">
          {stages.map(({ icon: Icon, title, detail, status, tone, page }, index) => <li key={title}>
            <button className="stage" onClick={() => go(page)}>
              <span className={'stage-icon ' + (index === stages.length - 1 && info.recovered ? 'complete' : '')}><Icon size={17} /></span>
              <span className="stage-copy"><strong>{title}</strong><small>{detail}</small></span>
              <Badge tone={tone}>{status}</Badge><ChevronRight className="stage-chevron" size={16} />
            </button>
          </li>)}
        </ol>
        <div className="panel-foot"><span><Layers3 size={15} />Sequential LangGraph workflow</span><ArrowAction onClick={() => go('audit')}>Open audit trail</ArrowAction></div>
      </Panel>

      <aside className="context-rail" aria-label="Incident context">
        <Panel title="Customer journey" className="journey">
          <div className="customer-line">
            <span className="customer-icon"><UserRound size={20} /></span>
            <div><strong>{info.customer ?? 'Customer unavailable'}</strong><p>Auto insurance applicant</p></div>
          </div>
          <Rows items={[
            { label: 'Entry point', value: 'Web application form' },
            { label: 'Submission key', value: <CopyField value={info.submission} label="submission key" notify={notify} /> },
          ]} />
        </Panel>
        <Panel title="Salesforce records" className="object-panel" action={<Link2 size={16} className="muted-icon" />}>
          <button className="object-row" onClick={() => go('salesforce', 'lead')}><UserRound size={15} /><span>Lead</span><small>{info.before.lead_found === true ? 'Found' : 'See evidence'}</small><ChevronRight size={14} /></button>
          <button className="object-row" onClick={() => go('salesforce', 'campaign')}><Flag size={15} /><span>Campaign</span><small>{info.before.campaign_found === true ? 'Found' : 'See evidence'}</small><ChevronRight size={14} /></button>
          <button className="object-row" onClick={() => go('salesforce', 'member')}><GitBranch size={15} /><span>CampaignMember</span><small className={info.recovered ? 'green-text' : ''}>{info.recovered ? '1 verified' : 'See evidence'}</small><ChevronRight size={14} /></button>
        </Panel>
      </aside>
    </div>
    <div className="record-footer"><span><Check size={15} /> {evidence.finalization.state === 'confirmed' ? evidence.finalization.provenance : 'Historical Salesforce evidence'}</span><span className="mono">{time(info.checkedAt)}</span></div>
  </>;
}
