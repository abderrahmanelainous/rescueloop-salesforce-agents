import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowLeft, ArrowRight, CircleCheck, Flag, GitBranch, KeyRound, Layers3, Play, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { caseFacts, string, time } from './evidence';
import type { Evidence, Read, SourceKey } from './evidence';
import { Badge, SourceLink } from './ui';

export function Replay({ evidence, read, exit, inspecting }: { evidence: Evidence; read: Read; exit: () => void; inspecting: boolean }) {
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const facts = caseFacts(evidence);
  const finalRecord = evidence.finalization;
  const scenes: { label: string; title: string; body: string; facts: string[]; icon: typeof Flag; source?: SourceKey }[] = [
    { label: 'Business problem', title: 'An application journey was interrupted', body: 'Amina Demo began an auto insurance application for Nexora Assurance. The synthetic incident reported a timeout in the web form gateway.', facts: ['Reported error · ' + (string(facts.error, 'code') ?? 'Unavailable'), 'Submission · ' + (facts.submission ?? 'Unavailable')], icon: Activity, source: 'incident' },
    { label: 'Salesforce evidence', title: 'Salesforce revealed the missing relationship', body: facts.gap ? 'The original Salesforce snapshot found the Lead and the expected Campaign, with no CampaignMember linking them. The reported timeout’s root cause remains unverified.' : 'The original Salesforce evidence is unavailable or incomplete.', facts: [facts.campaign ?? 'Campaign name unavailable', 'Original Lead status · ' + (string(facts.before, 'recovery_status') ?? 'Unavailable')], icon: GitBranch, source: 'crm' },
    { label: 'Agent analysis', title: 'Three specialties investigated the case', body: 'The Technical, Sales Operations, and Marketing agents applied different lenses to the evidence in a sequential LangGraph workflow.', facts: ['GroqCloud · openai/gpt-oss-20b', 'Technical → Sales Operations → Marketing → Compliance'], icon: Layers3, source: 'agents' },
    { label: 'Human oversight', title: 'Compliance stopped unapproved writes', body: 'Deterministic Python rules required human review. The first proposal was rejected. A later eligibility decision approved the demo review and required a fresh Salesforce check.', facts: ['Initial decision · ' + (string(evidence.rejection.data ?? {}, 'approval_status') ?? 'Unavailable'), 'Demo decision · ' + (string(evidence.review.data ?? {}, 'new_decision') ?? 'Unavailable')], icon: ShieldCheck, source: 'review' },
    { label: 'Authorized recovery', title: 'A separate authorization enabled the repair', body: 'A Salesforce dry run checked for an existing relationship. Separate authorization covered the controlled CampaignMember repair using OAuth 2.0 with PKCE and the Salesforce REST API.', facts: ['Dry run · ' + (string(evidence.dryRun.data ?? {}, 'status') ?? 'Unavailable'), 'Execution · ' + (string(evidence.repair.data ?? {}, 'status') ?? 'Unavailable')], icon: KeyRound, source: 'repair' },
    { label: 'Salesforce verification', title: facts.recovered ? 'Salesforce verified the recovered state' : 'Review the final Salesforce evidence', body: facts.recovered ? 'Salesforce returned exactly one CampaignMember for the Lead and Campaign. A separate finalization verified the Lead’s Recovery Status as Recovered.' : 'The current evidence set does not establish the final recovery state.', facts: ['Verification · ' + (string(facts.final, 'status') ?? 'Unavailable'), time(facts.checkedAt), finalRecord.provenance], icon: CircleCheck, source: 'finalization' },
    { label: 'Business significance', title: 'The campaign relationship was restored', body: 'Restoring the association supports journey continuity and reliable CRM reporting. Duplicate checks, explicit authorization, and retained evidence make the process traceable.', facts: ['CRM data integrity', 'Human oversight and auditable decisions'], icon: Flag },
  ];
  const scene = scenes[step];
  const Icon = scene.icon;
  const last = scenes.length - 1;
  useEffect(() => { if (!inspecting) heading.current?.focus(); }, [step, inspecting]);
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (inspecting || event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
      if (event.key === 'Escape') exit();
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        setStep((current) => Math.max(0, Math.min(last, current + (event.key === 'ArrowRight' ? 1 : -1))));
      }
    }
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [exit, inspecting, last]);

  return <div className="replay">
    <header className="replay-head">
      <div className="replay-identity"><span className="brand-icon"><Play size={16} fill="currentColor" /></span><div><strong>RescueLoop AI</strong><small>Nexora Assurance</small></div></div>
      <Badge tone="blue" dot>Recorded demo replay</Badge>
      <button className="button replay-exit" onClick={exit}><X size={16} />Exit<span className="desktop-only"> replay</span></button>
    </header>
    <main className="replay-content" id="main">
      <nav className="replay-steps" aria-label="Demonstration chapters">
        <ol>{scenes.map(({ label }, index) => <li key={label}>
          <button aria-current={step === index ? 'step' : undefined} aria-label={(index + 1) + '. ' + label} onClick={() => setStep(index)}><span className="mono">{String(index + 1).padStart(2, '0')}</span><strong>{label}</strong></button>
        </li>)}</ol>
      </nav>
      <section className="replay-stage panel">
        <div key={scene.label} className="scene">
          <div className="scene-icon"><Icon size={30} strokeWidth={1.7} /></div>
          <p className="eyebrow">{scene.label}</p>
          <h1 ref={heading} tabIndex={-1}>{scene.title}</h1>
          <p className="scene-body">{scene.body}</p>
          <ul className="scene-facts">{scene.facts.map((fact) => <li key={fact}>{fact}</li>)}</ul>
          {scene.source && <SourceLink source={scene.source} read={read} />}
        </div>
        <footer className="replay-controls">
          <button className="button" onClick={() => setStep(0)}><RotateCcw size={15} />Restart</button>
          <span className="mono replay-progress" aria-live="polite">{step + 1} / {scenes.length}</span>
          <div><button className="button" disabled={step === 0} onClick={() => setStep(step - 1)}><ArrowLeft size={16} />Previous</button>
          <button className="button primary" onClick={() => step === last ? exit() : setStep(step + 1)}>{step === last ? 'Finish' : 'Next'}<ArrowRight size={16} /></button></div>
        </footer>
      </section>
    </main>
  </div>;
}
