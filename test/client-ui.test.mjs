import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { en, pt, es, zh, dictionaries, NS, PACKAGE_NAME } from '../client/src/data.js';
import { filterOptions } from '../client/src/searchable-select.js';
import { openPluginSettings } from '../client/src/open-plugin-settings.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const clientSource = (file) => read(path.join('client/src', file));

const sources = ['panel.js', 'settings.js', 'shared.js', 'index.js'];
const uiText = sources.map(clientSource).join('\n');

function placeholders(text) {
  return [...String(text).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

test('locale dictionaries keep the same keys and placeholders', () => {
  const keys = Object.keys(en).sort();
  assert.equal(dictionaries.en, en);
  assert.equal(dictionaries.pt, pt);
  assert.equal(dictionaries.es, es);
  assert.equal(dictionaries.zh, zh);
  for (const [id, dictionary] of Object.entries({ en, pt, es, zh })) {
    assert.deepEqual(Object.keys(dictionary).sort(), keys, `${id} keys drifted`);
    for (const key of keys) {
      assert.equal(typeof dictionary[key], 'string', `${id}.${key} must be a string`);
      assert.ok(dictionary[key].length > 0, `${id}.${key} must not be empty`);
      assert.deepEqual(placeholders(dictionary[key]), placeholders(en[key]), `${id}.${key} placeholders drifted`);
    }
  }
});

test('dynamic labels and every literal UI key exist in all four dictionaries', () => {
  const literalKeys = new Set();
  for (const match of uiText.matchAll(/\bt\('([^']+)'/g)) literalKeys.add(match[1]);
  for (const match of uiText.matchAll(/field\(t,\s*'([^']+)'/g)) literalKeys.add(match[1]);
  for (const match of clientSource('settings.js').matchAll(/\['[a-z]+',\s*'([^']+)'/g)) literalKeys.add(match[1]);

  const dynamic = [
    ...['correction', 'knowledge-gap', 'best-practice', 'capability-gap', 'environment', 'tool-error', 'promotion'].map((value) => `type.${value}`),
    ...['pending', 'approved', 'resolved', 'promoted', 'wont-fix', 'proposed', 'applied', 'rejected', 'verified'].map((value) => `status.${value}`),
    ...['lesson', 'directive', 'failure', 'profile'].map((value) => `memory.${value}`),
    ...['agents-global', 'agents-project', 'agents-scoped', 'skill'].map((value) => `target.${value}`),
    ...['helped', 'neutral', 'hurt'].map((value) => `verdict.${value}`),
    ...['promote', 'keep', 'deny', 'needs-evidence'].map((value) => `judgement.${value}`),
    ...['low', 'medium', 'high', 'critical'].map((value) => `priority.${value}`),
  ];
  for (const key of [...literalKeys, ...dynamic]) {
    for (const [id, dictionary] of Object.entries({ en, pt, es, zh })) {
      assert.ok(key in dictionary, `${id} is missing key ${key}`);
    }
  }
});

test('locale metadata covers en, pt, es and zh with the DSH locale ids', () => {
  for (const id of ['en', 'pt', 'es', 'zh']) {
    const file = path.join('locale', `${id}.json`);
    assert.ok(fs.existsSync(path.join(root, file)), `${file} must exist`);
    const data = JSON.parse(read(file));
    assert.equal(typeof data.meta?.title, 'string');
    assert.ok(data.meta.title.length > 0, `${file} title must not be empty`);
    assert.equal(typeof data.meta?.description, 'string');
    assert.ok(data.meta.description.length > 0, `${file} description must not be empty`);
  }
  assert.equal(fs.existsSync(path.join(root, 'locale', 'pt-BR.json')), false, 'pt-BR.json is not a DSH locale id');
  assert.equal(fs.existsSync(path.join(root, 'locale', 'zh-CN.json')), false, 'zh-CN.json is not a DSH locale id');
});

test('the client registers the four DSH locale ids', () => {
  const index = clientSource('index.js');
  assert.match(index, /ctx\.locale\.register\(NS,\s*\{\s*en,\s*pt,\s*es,\s*zh\s*\}\)/);
  assert.ok(!index.includes("'pt-BR'"), 'pt-BR is not a UI dictionary id');
  assert.ok(!index.includes("'zh-CN'"), 'zh-CN is not a UI dictionary id');
  assert.ok(!index.includes('sidebar.label'), 'sidebar label must follow the host locale');
});

test('browser surfaces use the native controls and the required settings hooks', () => {
  assert.equal(/<select\b|h\(\s*['"]select['"]/.test(uiText), false, 'no native select element is allowed');
  assert.equal(/h\(\s*['"]input['"]/.test(uiText), false, 'free-text inputs must use the native Input atom');
  assert.equal(/h\(\s*['"]button['"]/.test(uiText), false, 'actions must use the native Button atom or Pill');
  assert.equal(/type:\s*['"]checkbox['"]/.test(uiText), false, 'checkboxes must use the native Checkbox atom');
  assert.equal(/window\.confirm/.test(uiText), false, 'confirmations must use the native Modal');

  const settings = clientSource('settings.js');
  assert.ok(settings.includes('SegmentedTabs'), 'settings categories must use SegmentedTabs');
  assert.ok(settings.includes('Switch'), 'boolean settings must use Switch');
  assert.ok(settings.includes('data-plugin-settings'), 'settings root must carry data-plugin-settings');
  assert.ok(settings.includes("role: 'tabpanel'"), 'settings categories must render a tabpanel');
  assert.ok(settings.includes("'aria-labelledby'"), 'tabpanel must point back at its tab');
  assert.ok(!settings.includes('data-self-improvement-settings'), 'old settings marker removed');

  const panel = clientSource('panel.js');
  assert.ok(panel.includes('SegmentedTabs'), 'panel view tabs must use SegmentedTabs');
  assert.ok(panel.includes('Switch'), 'boolean panel filters and settings must use Switch');
  assert.ok(panel.includes('Checkbox'), 'model selection must use Checkbox');
  assert.ok(panel.includes('Modal'), 'confirmations must use Modal');
  assert.ok(panel.includes('Tooltip'), 'gear shortcut must use Tooltip');
  assert.ok(panel.includes('IconSettingsOutlineRegular'), 'gear shortcut must use the native gear icon');
  assert.ok(panel.includes("'data-plugin-settings-shortcut': true"), 'gear button must carry the shortcut marker');
  assert.ok(panel.includes('contentLanguageControl'), 'content language stays a content setting');
  assert.ok(panel.includes('modeControl'), 'decision mode selector must stay');

  const index = clientSource('index.js');
  assert.ok(index.includes('openPluginSettings'), 'sidebar shortcut must use openPluginSettings');
  assert.ok(!index.includes('data-self-improvement-settings'), 'old settings marker removed from entry');
  assert.ok(!index.includes('openBundleSettings'), 'old custom settings hook removed');
});

test('the built client resolves native primitives through the lazy-CJS factory require', () => {
  const bundle = read('client.js');
  assert.ok(bundle.includes('@deepseek-ai/dsh-client-ui-primitives/client'), 'bundle must require the primitives package by name');
  assert.match(bundle, /require\w*\("@deepseek-ai\/dsh-client-ui-primitives\/client"\)/, 'require must stay inside the factory require');
  assert.ok(bundle.includes('data-plugin-settings'), 'bundle must carry data-plugin-settings');
  assert.ok(bundle.includes('data-plugin-settings-shortcut'), 'bundle must carry the gear shortcut marker');
  assert.ok(!bundle.includes('data-self-improvement-settings'), 'bundle must not carry the old marker');
});

test('openPluginSettings reports unavailable navigation without throwing', () => {
  assert.equal(openPluginSettings(undefined, PACKAGE_NAME), false);
  assert.equal(openPluginSettings({ get: () => undefined }, PACKAGE_NAME), false);
  assert.equal(openPluginSettings({ get: () => ({ openBundle: () => false }) }, PACKAGE_NAME), false);
  assert.equal(
    openPluginSettings({ get: () => ({ openBundle: () => { throw new Error('refused'); } }) }, PACKAGE_NAME),
    false,
  );
  let opened;
  const ctx = {
    get(name) {
      assert.equal(name, 'pluginNavigation');
      return { openBundle(packageName) { opened = packageName; return true; } };
    },
  };
  assert.equal(openPluginSettings(ctx, PACKAGE_NAME), true);
  assert.equal(opened, PACKAGE_NAME);
});

test('searchable select filters without case or diacritics', () => {
  const options = [
    { value: 'correction', label: 'Correção' },
    { value: 'gap', label: 'lacuna de conhecimento' },
    { value: 'best', label: 'Best practice' },
  ];
  assert.deepEqual(filterOptions(options, 'correcao').map((option) => option.value), ['correction']);
  assert.deepEqual(filterOptions(options, 'CONHECIMENTO').map((option) => option.value), ['gap']);
  assert.deepEqual(filterOptions(options, '').map((option) => option.value), ['correction', 'gap', 'best']);
});
