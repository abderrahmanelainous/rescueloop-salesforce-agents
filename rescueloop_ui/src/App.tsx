import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, BriefcaseBusiness, ChevronDown, ChevronRight, CircleAlert, CircleCheck, FileJson, FolderOpen, LockKeyhole, Menu, Play, Radio, Repeat2, Search } from 'lucide-react';
import { Agents } from './Agents';
import { Approval } from './Approval';
import { Audit } from './Audit';
import { caseFacts, sourceLabels } from './evidence';
import type { Evidence, SourceKey } from './evidence';
import { Investigation } from './Investigation';
import { Live } from './Live';
import { locationPage, navigation } from './navigation';
import type { Page } from './navigation';
import { Overview } from './Overview';
import { Replay } from './Replay';
import { Salesforce } from './Salesforce';
import type { ObjectId } from './Salesforce';
import { Badge, EvidenceDialog, Modal } from './ui';

function Nav({ page, go, replay }: { page: Page; go: (page: Page) => void; replay?: () => void }) {
  return <>
    <nav aria-label="Recovery workbench">
      <p className="nav-label">Workbench</p>
      {navigation.map(({ id, label, icon: Icon }) => <a key={id} href={'#' + id} aria-current={page === id ? 'page' : undefined}
        onClick={(event) => { if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); go(id); } }}>
        <Icon size={18} strokeWidth={1.75} />{label}
      </a>)}
    </nav>
    {replay && <div className="nav-demo"><button onClick={replay}><Play size={17} />Demonstration mode<ChevronRight size={15} /></button></div>}
  </>;
}

function QuickFind({ evidence, mode, close, go, read }: {
  evidence: Evidence | null; mode: 'search' | 'incident'; close: () => void; go: (page: Page) => void; read: (source: SourceKey) => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const facts = evidence ? caseFacts(evidence) : undefined;
  const incident = { title: facts?.id ?? 'NX-INC-001', detail: 'Auto insurance application recovery · ' + (facts?.customer ?? 'Synthetic incident') + (facts?.submission ? ' · ' + facts.submission : ''), icon: FolderOpen, action: () => go('overview') };
  const entries = mode === 'incident' ? [incident] : [
    incident,
    ...navigation.map(({ label, icon, id }) => ({ title: label, detail: 'Workbench page', icon, action: () => go(id) })),
    ...Object.entries(sourceLabels).map(([key, label]) => {
      const source = key as SourceKey;
      return { title: label, detail: evidence?.[source].file ?? 'Recorded evidence', icon: FileJson, action: () => read(source) };
    }).filter(() => evidence !== null),
  ];
  const matching = entries.filter(({ title, detail }) => (title + ' ' + detail).toLowerCase().includes(query.trim().toLowerCase()));
  const select = (action: () => void) => { close(); action(); };
  return <Modal title={mode === 'incident' ? 'Select an incident' : 'Search workbench'} close={close} className="quick-find">
    <label className="input-with-icon search-field"><Search size={19} />
      <input data-initial-focus type="search" aria-label={mode === 'incident' ? 'Filter incidents' : 'Find incidents, views or evidence'} placeholder={mode === 'incident' ? 'Find an incident…' : 'Find incidents, views or evidence…'}
        value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const next = index + (event.key === 'ArrowDown' ? 1 : -1);
            setIndex(Math.max(0, Math.min(matching.length - 1, next)));
          }
          if (event.key === 'Enter' && matching[index]) { event.preventDefault(); select(matching[index].action); }
        }} />
    </label>
    <div className="search-results">
      {matching.map(({ title, detail, icon: Icon, action }, i) => <button className={'search-result ' + (i === index ? 'highlighted' : '')} key={title} onClick={() => select(action)} onMouseEnter={() => setIndex(i)}>
        <Icon size={17} /><span><strong>{title}</strong><small>{detail}</small></span><ArrowRight size={15} />
      </button>)}
      {matching.length === 0 && <p className="empty">No matches for “{query}”.</p>}
    </div>
  </Modal>;
}

export function App() {
  const [route, setRoute] = useState(window.location.hash);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [inspector, inspect] = useState<SourceKey | null>(null);
  const [palette, setPalette] = useState<'search' | 'incident' | null>(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [replay, setReplay] = useState(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const replayTrigger = useRef('[data-replay-trigger]');
  const main = useRef<HTMLElement>(null);
  const page = locationPage();
  const pageName = navigation.find(({ id }) => page === id)?.label;
  const activeId = evidence ? caseFacts(evidence).id : 'NX-INC-001';
  const object = route.split('/')[1];
  const initialObject: ObjectId | undefined = object === 'lead' || object === 'campaign' || object === 'member' ? object : undefined;

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/evidence', { signal: controller.signal })
      .then((result) => {
        if (!result.ok) throw Error('Evidence unavailable');
        return result.json() as Promise<Evidence>;
      })
      .then(setEvidence)
      .catch((error) => { if (error.name !== 'AbortError') setLoadFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    const update = () => {
      setRoute(window.location.hash);
      window.scrollTo(0, 0);
      requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    if (replay || inspector || mobileNav) return;
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPalette('search');
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [replay, inspector, mobileNav]);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  function go(destination: Page, selectedObject?: ObjectId) {
    setMobileNav(false);
    const next = '#' + destination + (selectedObject ? '/' + selectedObject : '');
    if (next !== window.location.hash) window.location.hash = next;
    else requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  }

  function notify(message: string) {
    clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(''), 2400);
  }

  function startReplay() {
    replayTrigger.current = mobileNav
      ? '.menu-toggle'
      : document.activeElement?.closest('.nav-demo') ? '.nav-demo button' : '[data-replay-trigger]';
    setMobileNav(false);
    setReplay(true);
    window.scrollTo(0, 0);
  }

  const exitReplay = useCallback(() => {
    setReplay(false);
    requestAnimationFrame(() => {
      const trigger = document.querySelector<HTMLElement>(replayTrigger.current);
      if (trigger) trigger.focus();
      else main.current?.focus();
    });
  }, []);

  const views = evidence && {
    overview: <Overview evidence={evidence} go={go} read={inspect} replay={startReplay} notify={notify} />,
    investigation: <Investigation evidence={evidence} read={inspect} notify={notify} />,
    agents: <Agents evidence={evidence} read={inspect} />,
    approval: <Approval evidence={evidence} read={inspect} />,
    salesforce: <Salesforce key={route} evidence={evidence} read={inspect} initialObject={initialObject} />,
    audit: <Audit evidence={evidence} />,
  };

  return <>
    {replay && evidence ? <Replay evidence={evidence} read={inspect} exit={exitReplay} inspecting={!!inspector} /> : <div className="shell">
      <a className="skip-link" href="#main" onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>Skip to main content</a>
      <aside className="sidebar">
        <div className="brand"><span className="brand-icon"><Repeat2 size={22} strokeWidth={2.3} /></span><span>RescueLoop <b>AI</b><small>Recovery Workbench</small></span></div>
        <div className="workspace"><span className="workspace-icon"><BriefcaseBusiness size={17} /></span><div><strong>Nexora Assurance</strong><small>Insurance operations</small></div></div>
        <Nav page={page} go={go} replay={evidence ? startReplay : undefined} />
        <div className="sidebar-footer"><LockKeyhole size={14} />Read-only workspace</div>
      </aside>

      <div className="workbench">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button menu-toggle" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={20} /></button>
            {page === 'live' ? <span className="live-location"><Radio size={16} />Live execution</span> : <>
              <button className="incident-picker" onClick={() => setPalette('incident')}><FolderOpen size={16} /><span className="mono">{activeId}</span><ChevronDown size={14} /></button>
              <ChevronRight className="crumb-separator" size={15} /><span className="current-view">{pageName}</span>
            </>}
          </div>
          <div className="topbar-right">
            <button className="search-button" onClick={() => setPalette('search')} aria-label="Search workbench"><Search size={16} /><span>Search workbench</span><kbd>Ctrl K</kbd></button>
            <Badge tone="amber" dot>Synthetic Demo</Badge>
          </div>
        </header>

        <main className="content" ref={main} tabIndex={-1} id="main">
          {page === 'live' ? <Live /> : views ? views[page] : loadFailed ? <div className="load-state panel">
            <CircleAlert size={24} /><h1>Evidence could not be loaded</h1>
            <p>The local adapter did not return the recorded case.</p>
            <button className="button primary" onClick={() => { setLoadFailed(false); retry((value) => value + 1); }}>Retry</button>
          </div> : <p className="load-state" role="status">Loading recorded evidence…</p>}
        </main>
      </div>
    </div>}

    {palette && <QuickFind key={palette} evidence={evidence} mode={palette} close={() => setPalette(null)} go={go} read={inspect} />}
    {mobileNav && <Modal className="mobile-nav" title="RescueLoop AI" close={() => setMobileNav(false)}><Nav page={page} go={go} replay={evidence ? startReplay : undefined} /></Modal>}
    {evidence && inspector && <EvidenceDialog evidence={evidence} source={inspector} close={() => inspect(null)} />}
    <div className="toast-region" role="status">{toast && <div className="toast"><CircleCheck size={16} />{toast}</div>}</div>
  </>;
}
