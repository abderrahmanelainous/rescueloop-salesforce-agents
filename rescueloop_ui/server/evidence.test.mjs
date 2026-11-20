import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { evidenceMiddleware, loadEvidence } from './evidence.mjs';

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'rescueloop-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('projects known fields from a recorded source and omits secrets', async (t) => {
  const path = await workspace(t);
  await writeFile(join(path, 'demo_incident.json'), JSON.stringify({
    incident_id: 'NX-INC-001',
    access_token: 'ignore-this',
    customer: { name: 'Demo', submission_key: 'synthetic', client_secret: 'ignore-this' },
    error: { description: 'Bearer fake-bearer-test' },
  }));
  await writeFile(join(path, '.env'), 'TOKEN=ignore-this');
  const evidence = await loadEvidence(path);
  assert.equal(evidence.incident.state, 'recorded');
  assert.deepEqual(evidence.incident.data, {
    incident_id: 'NX-INC-001',
    customer: { name: 'Demo', submission_key: 'synthetic' },
    error: { description: '[redacted]' },
  });
  assert.equal(evidence.crm.state, 'unavailable');
  assert.doesNotMatch(JSON.stringify(evidence), /ignore-this|\.env/);
});

test('uses the labeled confirmation only when finalization is missing', async (t) => {
  const path = await workspace(t);
  const file = join(path, 'recovery_finalization_result.json');
  const missing = await loadEvidence(path);
  assert.equal(missing.finalization.state, 'confirmed');
  assert.equal(missing.finalization.provenance, 'User-confirmed demo result');
  await writeFile(file, '{');
  const malformed = await loadEvidence(path);
  assert.equal(malformed.finalization.state, 'unavailable');
  assert.equal(malformed.finalization.data, null);
  await writeFile(file, JSON.stringify({ incident_id: 'NX-INC-001', status: 'RECOVERED_AND_VERIFIED' }));
  const recorded = await loadEvidence(path);
  assert.equal(recorded.finalization.state, 'recorded');
  assert.equal(recorded.finalization.file, 'recovery_finalization_result.json');
});

test('rejects records belonging to another case', async (t) => {
  const path = await workspace(t);
  await writeFile(join(path, 'crm_evidence.json'), JSON.stringify({ incident_id: 'OTHER' }));
  const evidence = await loadEvidence(path);
  assert.equal(evidence.crm.reason, 'Unexpected incident identifier');
});

test('rejects write methods and attempts to read arbitrary files', async () => {
  const headers = new Map();
  const response = {
    setHeader: (key, value) => headers.set(key, value),
    writeHead(status) { this.status = status; return this; },
    end(body) { this.body = JSON.parse(body); },
  };
  const next = () => assert.fail('Unexpected fallthrough');
  await evidenceMiddleware({ method: 'POST', url: '/api/evidence' }, response, next);
  assert.equal(response.status, 405);
  assert.equal(headers.get('Allow'), 'GET');
  await evidenceMiddleware({ method: 'GET', url: '/api/../.env' }, response, next);
  assert.equal(response.status, 404);
});
