import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy, FileJson, X } from 'lucide-react';
import type { Evidence, Read, SourceKey } from './evidence';
import { sourceLabels } from './evidence';

export type Tone = 'green' | 'amber' | 'blue' | 'red' | 'neutral';
export function Badge({ children, tone = 'neutral', dot = false }: { children: ReactNode; tone?: Tone; dot?: boolean }) {
  return <span className={'badge ' + tone}>{dot && <i aria-hidden="true" />}{children}</span>;
}

export function Panel({ title, subtitle, action, children, className = '' }: {
  title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={'panel ' + className}>
    <header className="panel-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</header>
    {children}
  </section>;
}
export function PageTitle({ title, detail, actions, children }: {
  title: string; detail?: string; actions?: ReactNode; children?: ReactNode;
}) {
  return <header className="page-heading">
    <div className="heading-main">
      {children}
      <h1>{title}</h1>
      {detail && <p>{detail}</p>}
    </div>
    {actions && <div className="heading-actions">{actions}</div>}
  </header>;
}
export function Rows({ items }: { items: { label: string; value: ReactNode }[] }) {
  return <dl className="data-rows">{items.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value ?? 'Unavailable'}</dd></div>)}</dl>;
}
export function SourceLink({ source, read, label }: { source: SourceKey; read: Read; label?: string }) {
  return <button className="plain source-link" type="button" onClick={() => read(source)}><FileJson size={15} />{label ?? sourceLabels[source]}<ChevronRight size={14} /></button>;
}
export function CopyField({ value, label, notify }: { value?: string; label: string; notify: (value: string) => void }) {
  return <span className="copy-field"><code>{value ?? 'Unavailable'}</code>{value &&
    <button className="icon-button copy-button" type="button" aria-label={'Copy ' + label} title={'Copy ' + label} onClick={async () => {
      try { await navigator.clipboard.writeText(value); notify(label + ' copied'); }
      catch { notify('Clipboard unavailable. Select and copy the value.'); }
    }}><Copy size={14} /></button>}</span>;
}
export function ArrowAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button className="plain arrow-action" type="button" onClick={onClick}>{children}<ArrowRight size={15} /></button>;
}
export function Disclosure({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <details className="disclosure"><summary>{title}<ChevronDown size={16} /></summary><div>{children}</div></details>;
}
export function Modal({ title, children, close, className = '' }: {
  title: string; children: ReactNode; close: () => void; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => {
      if (dialog.open) dialog.close();
      requestAnimationFrame(() => {
        if (trigger instanceof HTMLElement && trigger.isConnected && !document.querySelector('dialog[open]')) {
          trigger.focus({ preventScroll: true });
        }
      });
    };
  }, []);
  return <dialog ref={ref} className={'modal ' + className} aria-label={title}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="modal-inner">
      <header className="modal-head"><h2>{title}</h2><button className="icon-button" aria-label="Close dialog" type="button" onClick={close}><X size={19} /></button></header>
      {children}
    </div>
  </dialog>;
}
export function EvidenceDialog({ evidence, source, close }: { evidence: Evidence; source: SourceKey; close: () => void }) {
  const record = evidence[source];
  return <Modal title={sourceLabels[source]} close={close} className="inspector">
    <div className="inspector-meta"><code>{record.file}</code><Badge tone={record.state === 'unavailable' ? 'amber' : 'blue'}>{record.state === 'unavailable' ? 'Unavailable' : record.provenance}</Badge></div>
    {record.data ? <pre className="json" tabIndex={0}>{JSON.stringify(record.data, null, 2)}</pre> : <p className="empty">{record.reason ?? 'This record is unavailable.'}</p>}
  </Modal>;
}
export function ResultMark() {
  return <span className="result-mark" aria-hidden="true"><Check size={22} strokeWidth={2.3} /></span>;
}
