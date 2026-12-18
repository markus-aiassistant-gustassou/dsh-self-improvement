import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createRouteHandler } from '../lib/route.js';
import { openStore } from '../lib/store.js';

const servers = [];
after(() => {
  for (const server of servers) server.close();
});

async function start(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruleset-route-'));
  const store = openStore({ dir });
  store.ensure();
  const entry = store.log({
    type: 'correction',
    summary: 'Claimed a pass without reading the exit code.',
    details: 'exit 1',
    action: 'Read the exit code first.',
    pattern: 'verify-exit-code',
  }).entry;
  const handler = createRouteHandler({
    store,
    dshHome: options.dshHome ?? dir,
    config: () => ({
      dataDir: dir,
      promotion: { reviewAfterDays: 30, mode: 'manual', agentsFile: '' },
      review: { enabled: true, maxPerRun: 5, includeSkill: true },
      ruleset: options.ruleset ?? {},
      capture: {},
      limits: {},
      panel: { refreshSeconds: 30 },
    }),
    version: '0.1.0-test',
  });
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return { base: `http://127.0.0.1:${port}/self-improvement`, store, entry, dir };
}

test('the ruleset route reports coverage and lists promotions without a check', async () => {
  const { base, store, entry } = await start();
  const checked = store.proposePromotion(entry.id, {
    target: 'agents-global',
    rule: 'Read the exit code first.',
    check: JSON.stringify({ type: 'regex', sources: 'commands', pattern: '^git push', target: 'cmd' }),
    snippet: '- Read the exit code first.',
  });
  store.update(checked.id, { state: 'applied' });
  const semanticEntry = store.log({
    type: 'correction',
    summary: 'A semantic rule.',
    details: 'No predicate.',
    action: 'Be careful.',
    pattern: 'semantic-rule',
  }).entry;
  const semantic = store.proposePromotion(semanticEntry.id, {
    target: 'agents-global',
    rule: 'Be careful.',
    snippet: '- Be careful.',
  });
  store.update(semantic.id, { state: 'applied' });

  const body = await (await fetch(`${base}/ruleset`)).json();
  assert.deepEqual(body.coverage, { applied: 2, checked: 1, unchecked: 1 });
  assert.equal(body.candidateCount, 1);

  const candidates = await (await fetch(`${base}/ruleset/candidates`)).json();
  assert.equal(candidates.enabled, true);
  assert.equal(candidates.items.length, 1);
  assert.equal(candidates.items[0].id, semantic.id);
  assert.equal(candidates.items[0].title, 'semantic-rule');
  assert.equal(candidates.items[0].text, 'Be careful.');
});

test('POST ruleset/check validates the promotion and the check before writing', async () => {
  const { base, store, entry, dir } = await start();
  const record = store.proposePromotion(entry.id, {
    target: 'agents-global',
    rule: 'Read the exit code first.',
    snippet: '- Read the exit code first.',
  });
  store.update(record.id, { state: 'applied' });
  const check = { type: 'regex', sources: ['commands'], pattern: '^git push', target: 'cmd' };

  const invalid = await fetch(`${base}/ruleset/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, check: 'not json' }),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'bad-check');
  assert.equal(store.get(record.id).check, '');

  const missing = await fetch(`${base}/ruleset/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'PMO-19990101-001', check }),
  });
  assert.equal(missing.status, 404);

  const second = store.log({
    type: 'correction',
    summary: 'Another rule.',
    details: 'Not ready.',
    action: 'Do the other thing.',
    pattern: 'proposed-rule',
  }).entry;
  const proposed = store.proposePromotion(second.id, {
    target: 'agents-global',
    rule: 'Do the other thing.',
    snippet: '- Do the other thing.',
  });
  store.update(proposed.id, { state: 'proposed' });
  const inactive = await fetch(`${base}/ruleset/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: proposed.id, check }),
  });
  assert.equal(inactive.status, 409);
  assert.equal((await inactive.json()).error.code, 'not-active');
  assert.equal(fs.existsSync(path.join(dir, 'workspace', 'policy.yaml')), false);
});

test('POST ruleset/check saves a valid criterion and exports the policy', async () => {
  const { base, store, entry, dir } = await start();
  const record = store.proposePromotion(entry.id, {
    target: 'agents-global',
    rule: 'Read the exit code first.',
    snippet: '- Read the exit code first.',
  });
  store.update(record.id, { state: 'applied' });
  const check = { type: 'regex', sources: ['commands'], pattern: '^git push', target: 'cmd' };

  const response = await fetch(`${base}/ruleset/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, check }),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.id, record.id);
  assert.equal(body.check, JSON.stringify(check));
  assert.equal(body.export.written, true);
  assert.equal(store.get(record.id).check, JSON.stringify(check));
  const policy = JSON.parse(fs.readFileSync(path.join(dir, 'workspace', 'policy.yaml'), 'utf8'));
  const rule = policy.rules.find((item) => item.meta?.source === record.id);
  assert.equal(rule.observe.bind.type, 'regex');
});

test('a ruleset export failure after saving a check keeps the saved check', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruleset-route-fail-'));
  const badHome = path.join(root, 'not-a-directory');
  fs.writeFileSync(badHome, 'blocked\n');
  const { base, store, entry } = await start({ dshHome: badHome });
  const record = store.proposePromotion(entry.id, {
    target: 'agents-global',
    rule: 'Read the exit code first.',
    snippet: '- Read the exit code first.',
  });
  store.update(record.id, { state: 'applied' });
  const check = { type: 'regex', sources: ['commands'], pattern: '^git push', target: 'cmd' };

  const response = await fetch(`${base}/ruleset/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, check }),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.export.written, false);
  assert.equal(typeof body.export.error, 'string');
  assert.equal(store.get(record.id).check, JSON.stringify(check));
});

test('POST ruleset/check refuses when the integration is disabled', async () => {
  const { base } = await start({ ruleset: { enabled: false } });
  const response = await fetch(`${base}/ruleset/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'PMO-19990101-001', check: { type: 'regex' } }),
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'ruleset-disabled');
  const candidates = await (await fetch(`${base}/ruleset/candidates`)).json();
  assert.deepEqual(candidates, { enabled: false, items: [] });
});
