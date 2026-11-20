import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url));
const confirmation = JSON.parse(await readFile(new URL('./demo-confirmation.json', import.meta.url), 'utf8'));
const incidentId = 'NX-INC-001';
const MAX_BYTES = 256 * 1024;

// Explicit field projections keep new or unexpected JSON fields out of the browser.
const fields = (names) => Object.fromEntries(names.split(' ').map((name) => [name, 'scalar']));
const caseFields = (names) => fields('incident_id ' + names);
const finalization = caseFields('status campaign_member_count recovery_status salesforce_write_performed customer_message_sent_by_script checked_at');
const agent = fields('agent engine reported_error outage_independently_verified crm_evidence_valid lead_found recovery_status campaign_member_found evidence_snapshot_at target_campaign association_missing campaign_eligibility_verified human_review_required decision customer_outreach_allowed salesforce_write_authorized human_approval_required recommendation ai_analysis recommended_action');
const sources = {
  incident: ['demo_incident.json', {
    ...caseFields('synthetic company incident_type severity source expected_campaign workflow_status'),
    error: fields('code retry_count description'),
    customer: fields('name submission_key'),
    observed_problem: fields('lead_exists campaign_association_missing recovery_status'),
    safety_rules: fields('prevent_duplicate_leads send_customer_emails require_human_approval_for_outreach'),
  }],
  crm: ['crm_evidence.json', caseFields('source checked_at crm_evidence_verified lead_found campaign_found submission_key recovery_status campaign_member_found campaign_association_missing automatic_recovery_authorized')],
  plan: ['recovery_plan.json', caseFields('generated_at submission_key crm_evidence_verified incident_claims_match_crm campaign_association_missing verified_recovery_status reported_timeout_confirmed decision proposed_action automatic_recovery_authorized customer_outreach_allowed salesforce_write_performed')],
  agents: ['agent_workflow_ai_v3_result.json', {
    ...caseFields('final_decision salesforce_write_performed customer_message_sent'), agent_reports: [agent],
  }],
  rejection: ['integrated_approval_result.json', caseFields('agents_completed final_decision approval_status salesforce_write_authorized salesforce_write_performed customer_message_sent')],
  proposal: ['recovery_proposal.json', {
    ...caseFields('proposal_type human_approval execution_status salesforce_write_performed customer_message_sent'),
    target: fields('salesforce_object operation lead_external_id_field lead_external_id_value campaign_name'),
    evidence: fields('source campaign_association_missing snapshot_fresh'),
    blockers: ['scalar'],
  }],
  review: ['demo_review_v2.json', caseFields('review_id submission_key reviewed_at review_type previous_decision demo_eligibility_confirmed new_decision fresh_salesforce_check_required customer_outreach_allowed salesforce_write_authorized salesforce_write_performed')],
  preflight: ['recovery_preflight.json', {
    ...caseFields('submission_key campaign review_id human_review_valid demo_eligibility_confirmed salesforce_evidence_valid snapshot_recent preflight_status salesforce_write_authorized salesforce_write_performed customer_message_sent'),
    planned_operation: fields('object action lead_identifier campaign_name'),
    required_before_execution: ['scalar'],
  }],
  dryRun: ['recovery_live_preflight.json', caseFields('status checked_at lead_found campaign_found recovery_status existing_membership_count campaign_association_missing human_demo_review would_create_campaign_member salesforce_write_authorized salesforce_write_performed customer_message_sent')],
  repair: ['recovery_execution_result.json', caseFields('status new_campaign_member_count salesforce_write_performed customer_message_sent_by_script checked_at')],
  finalization: ['recovery_finalization_result.json', finalization],
};

function projectValue(value, schema) {
  if (schema === 'scalar') {
    if (typeof value === 'string') {
      return value
        .replace(/\b(?:Bearer\s+[^\s`"<>,]+|(?:gsk_|sk-(?:proj-)?)[A-Za-z0-9_-]{12,}|00D[A-Za-z0-9]{12,18}![A-Za-z0-9_.-]{12,})/gi, '[redacted]')
        .replace(/((?:access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|consumer[_ -]?secret|api[_ -]?key|authorization[_ -]?code)["']?\s*[:=]\s*)[^,;\n]+/gi, '$1[redacted]');
    }
    if (typeof value === 'boolean' || Number.isFinite(value) || value === null) return value;
    return undefined;
  }

  if (Array.isArray(schema)) {
    return Array.isArray(value)
      ? value.map((item) => projectValue(item, schema[0])).filter((item) => item !== undefined)
      : undefined;
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return Object.fromEntries(
    Object.entries(schema).flatMap(([key, child]) => {
      const projected = projectValue(value[key], child);
      return projected === undefined ? [] : [[key, projected]];
    }),
  );
}

function unavailable(file, reason) {
  return { file, state: 'unavailable', provenance: 'Local JSON record', reason, data: null };
}

async function readSource(root, file, schema) {
  try {
    const path = await realpath(join(root, file));
    if (dirname(path) !== root || path !== join(root, file)) return unavailable(file, 'Unexpected file location');
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_BYTES) return unavailable(file, 'Unsupported file');
    const data = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
    if (!data || data.incident_id !== incidentId) return unavailable(file, 'Unexpected incident identifier');
    return { file, state: 'recorded', provenance: 'Local JSON record', data: projectValue(data, schema) };
  } catch (error) {
    return unavailable(file, error.code === 'ENOENT' ? 'File not found' : 'Unreadable JSON record');
  }
}

export async function loadEvidence(projectRoot = project) {
  const root = await realpath(resolve(projectRoot));
  const records = Object.fromEntries(await Promise.all(
    Object.entries(sources).map(async ([key, [file, schema]]) => [key, await readSource(root, file, schema)]),
  ));
  records.confirmation = {
    file: 'demo-confirmation.json',
    state: 'confirmed',
    provenance: 'User-confirmed demo result',
    data: projectValue(confirmation, caseFields('customer_email controlled_repair_authorized campaign_member_status')),
  };
  if (records.finalization.reason === 'File not found') {
    records.finalization = {
      file: 'demo-confirmation.json',
      state: 'confirmed',
      provenance: 'User-confirmed demo result',
      data: projectValue(confirmation.final_result, finalization),
    };
  }
  return records;
}

export async function evidenceMiddleware(req, res, next) {
  const path = req.url?.split('?')[0];
  if (path?.startsWith('/api/live/')) return next();
  if (path !== '/api' && !path?.startsWith('/api/')) return next();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (path !== '/api/evidence') {
    res.writeHead(404).end(JSON.stringify({ error: 'Unknown endpoint' }));
    return;
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.writeHead(405).end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }
  try {
    res.end(JSON.stringify(await loadEvidence()));
  } catch {
    res.writeHead(500).end(JSON.stringify({ error: 'Could not read the recorded evidence' }));
  }
}
