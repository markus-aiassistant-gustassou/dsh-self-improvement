import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { openStore } from '../lib/store.js';
import {
  buildRulesetPolicy,
  exportRulesetPolicy,
  readRulesetReport,
  reportSummary,
  rulesetCandidates,
  rulesetCoverage,
  rulesetFreshness,
  rulesetPaths,
} from '../lib/ruleset.js';
import { applyPromotion } from '../lib/sweep.js';

const RULE = 'Read the exit code before claiming a test passed.';
const CHECK = { type: 'regex', sources: 'commands', pattern: '^git push', target: 'cmd' };

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruleset-'));
  const dshHome = path.join(root, 'dsh');
  fs.mkdirSync(dshHome, { recursive: true });
  const store = openStore({ dir: path.join(root, 'store') });
  store.ensure();
  const entry = store.log({
    type: 'correction',
    pattern: 'verify-exit-code',
    summary: 'Claimed a pass without reading the exit code.',
    details: 'The runner printed FAILED.',
    action: RULE,
    area: 'tests',
  }).entry;
  const record = store.proposePromotion(entry.id, {
    target: 'agents-global',
    rule: RULE,
    check: JSON.stringify(CHECK),
    snippet: `- ${RULE}`,
  });
  store.update(record.id, { state: 'applied', path: path.join(dshHome, 'AGENTS.md') });
  return { root, dshHome, store, entry, record };
}

test('a check becomes a ruleset bind; a rule without one stays unbound', () => {
  const { store, entry } = setup();
  const second = store.log({
    type: 'correction',
    pattern: 'second-rule',
    summary: 'A semantic rule.',
    details: 'No predicate.',
    action: 'Be careful.',
  }).entry;
  const record = store.proposePromotion(second.id, { target: 'agents-global', rule: 'Be careful.', snippet: '- Be careful.' });
  store.update(record.id, { state: 'applied' });
  const policy = buildRulesetPolicy(store);
  assert.equal(policy.version, 1);
  assert.equal(policy.rules.length, 1);
  const all = buildRulesetPolicy(store, { onlyChecked: false });
  assert.equal(all.rules.length, 2);
  const checked = policy.rules.find((rule) => rule.id.includes('verify-exit-code'));
  assert.equal(checked.observe.bind.type, 'regex');
  assert.equal(checked.observe.bind.pattern, '^git push');
  const semantic = all.rules.find((rule) => rule.id.includes('second-rule'));
  assert.equal(semantic.observe.bind, undefined);
  assert.ok(policy.rules.every((rule) => /^[a-z][a-z0-9-]*$/.test(rule.id)));
});

test('export creates a JSON policy, then merges into a JSON policy and backs it up', () => {
  const { dshHome, store } = setup();
  const { policy: policyPath } = rulesetPaths(dshHome);
  const first = exportRulesetPolicy(dshHome, store);
  assert.equal(first.written, true);
  assert.equal(first.merged, false);
  const created = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  assert.equal(created.rules.length, 1);

  fs.writeFileSync(policyPath, JSON.stringify({ version: 1, rules: [{ id: 'foreign', kind: 'protocol', title: 'Foreign', text: 'Keep me.' }] }, null, 2));
  const second = exportRulesetPolicy(dshHome, store);
  assert.equal(second.merged, true);
  const merged = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  assert.ok(merged.rules.some((rule) => rule.id === 'foreign'));
  assert.ok(merged.rules.some((rule) => rule.id.startsWith('si-')));
  assert.ok(fs.readdirSync(dshHome + '/workspace').some((name) => name.startsWith('policy.yaml.bak-')));
});

test('an existing YAML policy is left alone and the rules go to a sidecar', () => {
  const { dshHome, store } = setup();
  const { policy: policyPath } = rulesetPaths(dshHome);
  fs.mkdirSync(path.dirname(policyPath), { recursive: true });
  const yaml = 'version: 1\nrules:\n  - id: foreign\n    kind: protocol\n    title: Foreign\n    text: Keep me.\n';
  fs.writeFileSync(policyPath, yaml);
  const result = exportRulesetPolicy(dshHome, store);
  assert.equal(result.sidecar, true);
  assert.equal(fs.readFileSync(policyPath, 'utf8'), yaml);
  assert.equal(fs.existsSync(`${policyPath}.self-improvement.yaml`), true);
});

test('the report reader is explicit about missing and invalid files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruleset-report-'));
  const missing = readRulesetReport(path.join(dir, 'none.json'));
  assert.equal(missing.available, false);
  assert.equal(missing.reason, 'not-found');
  const reportPath = path.join(dir, 'report.json');
  fs.writeFileSync(reportPath, '{ not json');
  assert.equal(readRulesetReport(reportPath).reason, 'invalid');
  fs.writeFileSync(reportPath, JSON.stringify({ at: '2026-12-13T00:00:00Z', summary: { pass: 1, violation: 1, unknown: 1 }, rows: [{ id: 'si-a', status: 'violation', title: 'A', hits: 1, base: 2, detail: 'evidence' }] }));
  const read = readRulesetReport(reportPath);
  assert.equal(read.available, true);
  const summary = reportSummary(read.report);
  assert.equal(summary.summary.violation, 1);
  assert.equal(summary.rows[0].status, 'violation');
});


test('freshness is stale without a report and after the policy changes', () => {
  const { dshHome, store } = setup();
  const { policy } = rulesetPaths(dshHome);
  const before = rulesetFreshness(dshHome);
  assert.equal(before.policyExists, false);
  exportRulesetPolicy(dshHome, store);
  const noReport = rulesetFreshness(dshHome);
  assert.equal(noReport.policyExists, true);
  assert.equal(noReport.stale, true);
  const reportPath = path.join(dshHome, 'workspace', '.ruleset', 'report.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify({ at: new Date(Date.now() + 60_000).toISOString(), summary: {}, rows: [] }));
  const fresh = rulesetFreshness(dshHome);
  assert.equal(fresh.stale, false);
  const later = new Date(Date.now() + 120_000);
  fs.utimesSync(policy, later, later);
  assert.equal(rulesetFreshness(dshHome).stale, true);
});

test('applyPromotion calls the post-apply hook after settling the records', () => {
  const { dshHome, store } = setup();
  const entry = store.log({
    type: 'correction',
    pattern: 'hook-rule',
    summary: 'A rule for the hook.',
    details: 'A detail.',
    action: 'Do the thing.',
  }).entry;
  const record = store.proposePromotion(entry.id, { target: 'agents-global', rule: 'Do the thing.', snippet: '- Do the thing.' });
  let called = 0;
  const target = path.join(dshHome, 'AGENTS.md');
  const result = applyPromotion(store, store.get(record.id), {
    kind: 'agents',
    path: target,
    snippet: `- Do the thing. (${entry.id})`,
    rule: 'Do the thing.',
    entryId: entry.id,
    config: {},
    onApplied: () => {
      called += 1;
    },
  });
  assert.equal(result.ok, true);
  assert.equal(called, 1);
  assert.equal(store.get(record.id).state, 'applied');
});


test('an old unbound managed rule is removed and a ruleset edit is preserved as a conflict', () => {
  const { dshHome, store, record } = setup();
  const { policy: policyPath } = rulesetPaths(dshHome);
  exportRulesetPolicy(dshHome, store);
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  const managed = policy.rules.find((rule) => rule.id.startsWith('si-'));
  policy.rules.push({
    id: 'si-old-unbound',
    kind: 'protocol',
    title: 'Old',
    text: 'Old.',
    meta: { managedBy: 'dsh-self-improvement', source: record.id },
  });
  managed.text = 'Edited in the ruleset panel.';
  fs.writeFileSync(policyPath, JSON.stringify(policy, null, 2));
  const result = exportRulesetPolicy(dshHome, store);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.removed.includes('si-old-unbound'), true);
  const after = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  assert.equal(after.rules.some((rule) => rule.id === 'si-old-unbound'), false);
  assert.equal(after.rules.find((rule) => rule.id === managed.id).text, 'Edited in the ruleset panel.');
});

test('a managed rule with no matching promotion record is preserved instead of wiped', () => {
  const { dshHome } = setup();
  const { policy: policyPath } = rulesetPaths(dshHome);
  const orphan = {
    id: 'si-ghost-rule',
    kind: 'protocol',
    title: 'Ghost',
    text: 'Keep this rule.',
    meta: { managedBy: 'dsh-self-improvement', source: 'PMO-00000000-000' },
  };
  fs.mkdirSync(path.dirname(policyPath), { recursive: true });
  fs.writeFileSync(policyPath, JSON.stringify({ version: 1, rules: [orphan] }, null, 2));
  const emptyStore = openStore({ dir: path.join(os.tmpdir(), `ruleset-empty-${Date.now()}`) });
  emptyStore.ensure();
  const result = exportRulesetPolicy(dshHome, emptyStore);
  assert.equal(result.written, false);
  assert.equal(result.unchanged, true);
  assert.equal(result.conflicts.some((item) => item.id === orphan.id), true);
  const after = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  assert.deepEqual(after.rules, [orphan]);
});

test('a rejected promotion removes its managed rule', () => {
  const { dshHome, store, record } = setup();
  const { policy: policyPath } = rulesetPaths(dshHome);
  exportRulesetPolicy(dshHome, store);
  const before = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  const managed = before.rules.find((rule) => rule.meta?.source === record.id);
  assert.ok(managed !== undefined);
  store.update(record.id, { state: 'rejected' });
  const result = exportRulesetPolicy(dshHome, store);
  assert.equal(result.removed.includes(managed.id), true);
  const after = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  assert.equal(after.rules.some((rule) => rule.id === managed.id), false);
});

test('a rule with an si- prefix but no managedBy metadata is preserved', () => {
  const { dshHome, store } = setup();
  const { policy: policyPath } = rulesetPaths(dshHome);
  exportRulesetPolicy(dshHome, store);
  const current = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  const manual = { id: 'si-manual-rule', kind: 'protocol', title: 'Manual', text: 'Keep me.' };
  current.rules.push(manual);
  fs.writeFileSync(policyPath, JSON.stringify(current, null, 2));
  const result = exportRulesetPolicy(dshHome, store);
  assert.equal(result.removed.includes(manual.id), false);
  const after = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  assert.deepEqual(after.rules.find((rule) => rule.id === manual.id), manual);
});

test('export is idempotent and does not create a backup when the policy already matches', () => {
  const { dshHome, store } = setup();
  const { policy: policyPath } = rulesetPaths(dshHome);
  exportRulesetPolicy(dshHome, store);
  const workspace = path.dirname(policyPath);
  const backups = () => fs.readdirSync(workspace).filter((name) => name.startsWith('policy.yaml.bak-'));
  const beforeBackups = backups().length;
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(policyPath, past, past);
  const beforeMtime = fs.statSync(policyPath).mtimeMs;
  const result = exportRulesetPolicy(dshHome, store);
  assert.equal(result.written, false);
  assert.equal(result.unchanged, true);
  assert.equal(backups().length, beforeBackups);
  assert.equal(fs.statSync(policyPath).mtimeMs, beforeMtime);
});

test('coverage and candidates report applied promotions with and without a check', () => {
  const { store } = setup();
  const second = store.log({
    type: 'correction',
    pattern: 'semantic-rule',
    summary: 'A semantic rule.',
    details: 'No predicate.',
    action: 'Be careful.',
  }).entry;
  const semantic = store.proposePromotion(second.id, {
    target: 'agents-global',
    rule: 'Be careful.',
    snippet: '- Be careful.',
  });
  store.update(semantic.id, { state: 'applied' });
  const unrelated = store.log({
    type: 'correction',
    pattern: 'proposed-rule',
    summary: 'A proposed rule.',
    details: 'Not applied yet.',
    action: 'Do the thing.',
  }).entry;
  const proposed = store.proposePromotion(unrelated.id, {
    target: 'agents-global',
    rule: 'Do the thing.',
    snippet: '- Do the thing.',
    check: JSON.stringify(CHECK),
  });
  store.update(proposed.id, { state: 'proposed' });
  assert.deepEqual(rulesetCoverage(store), { applied: 2, checked: 1, unchecked: 1 });
  const candidates = rulesetCandidates(store);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, 'semantic-rule');
  assert.equal(candidates[0].text, 'Be careful.');
  assert.equal(candidates[0].id, semantic.id);
});

test('coverage reads every page of promotions beyond the search page cap', () => {
  const rows = Array.from({ length: 205 }, (_, index) => ({
    id: `PMO-${String(index).padStart(4, '0')}`,
    type: 'promotion',
    state: 'applied',
    pattern: `rule-${index}`,
    summary: `Rule ${index}.`,
    check: index % 2 === 0 ? JSON.stringify(CHECK) : '',
  }));
  const fakeStore = {
    search(query = {}) {
      const limit = Math.min(200, Number(query.limit ?? 20));
      const offset = Number(query.offset ?? 0);
      return { total: rows.length, entries: rows.slice(offset, offset + limit) };
    },
    get() {
      return undefined;
    },
  };
  assert.deepEqual(rulesetCoverage(fakeStore), { applied: 205, checked: 103, unchecked: 102 });
  assert.equal(rulesetCandidates(fakeStore).length, 102);
});
