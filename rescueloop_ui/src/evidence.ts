export type SourceKey = 'incident' | 'crm' | 'plan' | 'agents' | 'rejection' | 'proposal' | 'review' | 'preflight' | 'dryRun' | 'repair' | 'finalization' | 'confirmation';

export type Source = {
  file: string;
  state: 'recorded' | 'confirmed' | 'unavailable';
  provenance: string;
  reason?: string;
  data: Record<string, unknown> | null;
};
export type Evidence = Record<SourceKey, Source>;
export type Data = Readonly<Record<string, unknown>>;
export type Read = (value: SourceKey) => void;

export function asRecord(value: unknown): Data {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Data : {};
}

export function string(data: Data, key: string): string | undefined {
  return typeof data[key] === 'string' && data[key] ? data[key] : undefined;
}
export function number(data: Data, key: string): number | undefined {
  return typeof data[key] === 'number' ? data[key] : undefined;
}
export function yesNo(value: unknown, yes = 'Yes', no = 'No') {
  return value === true ? yes : value === false ? no : 'Unavailable';
}
export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
export function time(value: string | undefined) {
  if (!value) return 'Timestamp not recorded';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Timestamp not recorded';
  const day = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(date);
  return day + ' · ' + date.toISOString().slice(11, 19) + ' UTC';
}

export function caseFacts(evidence: Evidence) {
  const incident = asRecord(evidence.incident.data);
  const customer = asRecord(incident.customer);
  const crm = asRecord(evidence.crm.data);
  const repair = asRecord(evidence.repair.data);
  const final = asRecord(evidence.finalization.data);
  const confirmation = asRecord(evidence.confirmation.data);
  const dryRun = asRecord(evidence.dryRun.data);
  const membership = number(final, 'campaign_member_count');
  const repairVerified = repair.status === 'CREATED_AND_VERIFIED' && repair.new_campaign_member_count === 1;
  const recovered = final.status === 'RECOVERED_AND_VERIFIED' && final.recovery_status === 'Recovered' && membership === 1;
  const gap = crm.crm_evidence_verified === true && crm.lead_found === true && crm.campaign_found === true && crm.campaign_association_missing === true && crm.campaign_member_found === false;
  return {
    id: string(incident, 'incident_id') ?? 'NX-INC-001',
    submission: string(customer, 'submission_key') ?? string(crm, 'submission_key'),
    customer: string(customer, 'name'),
    email: string(confirmation, 'customer_email'),
    campaign: string(incident, 'expected_campaign'),
    error: asRecord(incident.error),
    before: crm,
    dryRun,
    final,
    membership,
    memberStatus: string(confirmation, 'campaign_member_status'),
    checkedAt: string(final, 'checked_at'),
    recovered,
    repairVerified,
    gap,
  };
}

export const sourceLabels: Record<SourceKey, string> = {
  incident: 'Synthetic incident report',
  crm: 'Salesforce evidence snapshot',
  plan: 'Recovery plan',
  agents: 'Sequential agent reports',
  rejection: 'Initial human decision',
  proposal: 'Campaign membership proposal',
  review: 'Synthetic eligibility review',
  preflight: 'Recovery preflight',
  dryRun: 'Salesforce dry run',
  repair: 'Membership execution result',
  finalization: 'Lead finalization result',
  confirmation: 'Demo confirmation',
};
