import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { apply } from '../lib/index.js';
import { resetLiveConfig } from '../lib/live.js';
import { rulesetPaths } from '../lib/ruleset.js';
import { openStore } from '../lib/store.js';

const CHECK = { type: 'regex', sources: ['commands'], pattern: '^git push', target: 'cmd' };

function fakeContext() {
  return {
    logger: () => ({ info() {}, warn() {}, error() {} }),
    get: () => undefined,
    on: () => () => {},
    effect: () => {},
    webServer: { register: () => () => {} },
    tools: { register: () => () => {} },
  };
}

test('mounting exports applied checked promotions to the ruleset policy', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruleset-mount-'));
  const dshHome = path.join(root, 'dsh');
  const dataDir = path.join(root, 'store');
  fs.mkdirSync(dshHome, { recursive: true });
  const store = openStore({ dir: dataDir });
  store.ensure();
  const entry = store.log({
    type: 'correction',
    summary: 'Claimed a pass without reading the exit code.',
    details: 'The runner printed FAILED.',
    action: 'Read the exit code before claiming a pass.',
    pattern: 'verify-exit-code',
  }).entry;
  const record = store.proposePromotion(entry.id, {
    target: 'agents-global',
    rule: 'Read the exit code before claiming a pass.',
    check: JSON.stringify(CHECK),
    snippet: '- Read the exit code before claiming a pass.',
  });
  store.update(record.id, { state: 'applied' });
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = dshHome;
  resetLiveConfig();
  try {
    apply(fakeContext(), {
      dataDir,
      exposeSkill: false,
      promotion: {},
      capture: { enabled: false },
      recall: { enabled: false },
      review: { enabled: false },
      judge: { enabled: false },
      ruleset: { autoExport: true },
    });
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
  }
  const { policy } = rulesetPaths(dshHome);
  assert.equal(fs.existsSync(policy), true);
  const parsed = JSON.parse(fs.readFileSync(policy, 'utf8'));
  assert.equal(parsed.rules.length, 1);
  assert.equal(parsed.rules[0].meta.managedBy, 'dsh-self-improvement');
  assert.equal(parsed.rules[0].observe.bind.type, 'regex');
});
