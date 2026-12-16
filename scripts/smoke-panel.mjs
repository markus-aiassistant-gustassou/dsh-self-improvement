#!/usr/bin/env node
/**
 * Browser smoke test for the Learnings panel.
 *
 * Usage:
 *   DSH_SMOKE_URL="http://127.0.0.1:3079/<authenticated-url>" npm run smoke:panel
 *
 * The URL contains the current DSH token, so it is read from the environment and
 * never committed. The script is opt-in: without DSH_SMOKE_URL it exits 0 with a
 * skip message, which keeps the normal unit-test job independent from a browser.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { en, pt, es, zh } from '../client/src/data.js';

const url = process.env.DSH_SMOKE_URL;
if (!url) {
  console.log('smoke:panel skipped: DSH_SMOKE_URL is not set');
  process.exit(0);
}

function chromiumPath() {
  const candidates = [process.env.DSH_CHROMIUM, chromium.executablePath()];
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const name of fs.readdirSync(cache).filter((entry) => entry.startsWith('chromium-')).sort().reverse()) {
      candidates.push(path.join(cache, name, 'chrome-linux64', 'chrome'), path.join(cache, name, 'chrome-linux', 'chrome'));
    }
  } catch {
    // The Playwright install command may not have run yet.
  }
  return candidates.find((candidate) => typeof candidate === 'string' && fs.existsSync(candidate));
}

function dictionaryFor(lang) {
  const id = String(lang ?? '').toLowerCase();
  if (id.startsWith('pt')) return pt;
  if (id.startsWith('es')) return es;
  if (id.startsWith('zh')) return zh;
  return en;
}

function templateRegex(template, values) {
  const parts = String(template).split(/(\{\w+\})/);
  const source = parts.map((part) => {
    const match = /^\{(\w+)\}$/.exec(part);
    if (match !== null) return values[match[1]] ?? '\\d+';
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp(source);
}

const contextLocale = process.env.DSH_SMOKE_LOCALE || 'pt-BR';
const executablePath = chromiumPath();
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: contextLocale });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => {
  if (message.type() === 'error') {
    errors.push(`console: ${message.text()}`);
  }
});
page.on('response', (response) => {
  if (response.status() >= 400 && /\/self-improvement(?:\/|\?|$)|\/api\/dsh-ruleset/.test(response.url())) {
    errors.push(`http ${response.status()} ${response.url()}`);
  }
});

function check(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);
  const lang = await page.evaluate(() => document.documentElement.lang);
  const expectedLocale = contextLocale.split('-')[0].toLowerCase();
  check(String(lang).toLowerCase().startsWith(expectedLocale), `expected the host locale to follow the browser (${contextLocale}), got ${lang}`);
  const d = dictionaryFor(lang);

  await page.getByText(d.panel, { exact: true }).first().click();
  await page.waitForSelector('[data-self-improvement-panel]', { timeout: 30000 });
  const panel = page.locator('[data-self-improvement-panel]');
  await page.waitForTimeout(3000);
  let text = await panel.innerText();
  check(text.includes(d.entries), 'entries tab is missing');
  check(text.includes(d.promotions), 'promotions tab is missing');

  await page.getByRole('tab', { name: new RegExp(`^${d.promotions}`) }).first().click();
  await page.waitForTimeout(1200);
  check(await page.locator('#si-panel-promotions').count() === 1, 'promotions tabpanel is missing');
  check(await page.locator('#si-panel-entries').count() === 0, 'entries panel leaked into the promotions tab');
  text = await page.locator('#si-panel-promotions').innerText();
  check(text.includes(d.promotions), 'promotions tab did not activate');

  await page.getByRole('tab', { name: new RegExp(`^${d.entries}`) }).first().click();
  await page.waitForTimeout(1200);
  text = await page.locator('#si-panel-entries').innerText();
  check(templateRegex(d.pageOf, { page: 1, pages: '\\d+' }).test(text), 'pagination is missing on the entries tab');

  // A deselected card must go back to the same border as a card that was never
  // selected. This catches the border shorthand/longhand reset regression.
  let acceptedCard = page.getByRole('button', { name: new RegExp(`^${d.acceptedStatus}`) }).first();
  if (await acceptedCard.count() === 0) {
    acceptedCard = page.getByRole('button', { name: new RegExp(`^${d.approvedStatus}`) }).first();
  }
  const dueCard = page.getByRole('button', { name: new RegExp(`^${d.dueReview}`) }).first();
  await acceptedCard.click();
  await page.waitForTimeout(700);
  await page.getByRole('tab', { name: new RegExp(`^${d.entries}`) }).first().click();
  await page.waitForTimeout(700);
  const border = (locator) => locator.evaluate((node) => getComputedStyle(node).borderColor);
  check((await border(acceptedCard)) === (await border(dueCard)), 'a deselected card kept its old border');

  const gear = panel.locator('[data-plugin-settings-shortcut]').first();
  check((await gear.getAttribute('aria-label')) === d.openSettings, 'gear shortcut lacks the localized aria-label');
  await gear.click();
  const settings = page.locator('[data-plugin-settings]').first();
  await settings.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1000);
  check(await settings.locator('[role="tab"]').count() >= 2, 'settings categories did not render as tabs');
  check(await settings.locator('[data-searchable-select]').count() >= 2, 'settings single selects are not searchable selects');
  await settings.getByRole('tab', { name: d.settingsMemory }).click();
  await page.waitForTimeout(500);
  check(await settings.locator('[role="switch"]').count() >= 1, 'settings booleans are not switches');
  await settings.getByRole('tab', { name: d.tabRuleset }).click();
  await page.waitForTimeout(500);
  const settingsText = await settings.innerText();
  check(settingsText.includes(d.settingsRulesetOnlyChecked), 'the settings split did not render');

  check(errors.length === 0, `page errors: ${errors.slice(0, 3).join(' | ')}`);
  if (process.env.DSH_SMOKE_SCREENSHOT) {
    await page.screenshot({ path: process.env.DSH_SMOKE_SCREENSHOT });
  }
  console.log('smoke:panel ok');
} finally {
  await browser.close();
}
