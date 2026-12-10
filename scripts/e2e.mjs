#!/usr/bin/env node
// Loads the unpacked extension into Chromium and runs it against test/fixtures/github.html,
// served as https://github.com/... so the content script matches. The OpenAI API is faked
// with a route, so no network and no key are needed.
// Usage: npm run e2e
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const extDir = path.resolve(import.meta.dirname, '..');
const fixture = readFileSync(path.join(extDir, 'test/fixtures/github.html'), 'utf8');
const version = JSON.parse(readFileSync(path.join(extDir, 'manifest.json'), 'utf8')).version;
// Chrome derives unpacked extension IDs from the directory path.
const extId = [...createHash('sha256').update(extDir).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'tldr-')), {
  channel: 'chromium',
  // Lets a machine with a preinstalled Chromium skip `npx playwright install`.
  ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
});
await ctx.route('https://github.com/**', (route) => route.fulfill({ contentType: 'text/html', body: fixture }));

// Service worker requests go through the context's routes too.
const requests = [];
await ctx.route('https://api.openai.com/**', async (route) => {
  const req = route.request();
  const body = req.postDataJSON();
  requests.push({ url: req.url(), auth: req.headers().authorization, body });
  const doc = body.messages[0].content.includes('Markdown document');
  await route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      choices: [{ message: { content: doc ? '- A useful project\n- Run npm ci, then npm start' : '- Migration fails over 2M rows\n- Asks for a configurable batch size; blocks the upgrade' } }],
    }),
  });
});

let failed = false;
async function step(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed = true;
    console.log(`not ok - ${name}: ${e.message}`);
  }
}

if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');

const options = await ctx.newPage();
await options.goto(`chrome-extension://${extId}/options.html`);

await step('options page shows the version and defaults', async () => {
  assert.equal(await options.textContent('#version'), `v${version}`);
  await options.waitForFunction(() => document.querySelector('#model').value === 'gpt-5.6-luna');
  assert.equal(await options.inputValue('#base'), 'https://api.openai.com/v1');
  assert.match(await options.textContent('#cacheInfo'), /Nothing cached yet/);
});

await step('options page refuses a plain-http base URL', async () => {
  await options.fill('#key', 'sk-e2e');
  await options.fill('#base', 'http://proxy.example.com/v1');
  await options.click('#save');
  assert.match(await options.textContent('#status'), /https/);
  const stored = await options.evaluate(() => chrome.storage.local.get('openaiKey'));
  assert.equal(stored.openaiKey, undefined);
});

await step('options page saves the key', async () => {
  await options.fill('#base', '');
  await options.click('#save');
  await options.waitForFunction(() => document.querySelector('#status').textContent === 'Saved');
  const stored = await options.evaluate(() => chrome.storage.local.get(null));
  assert.equal(stored.openaiKey, 'sk-e2e');
  assert.equal(stored.openaiBaseUrl, 'https://api.openai.com/v1');
});

const page = await ctx.newPage();
await page.goto('https://github.com/owner/repo/issues/1');

await step('comment menu gets a TLDR entry under Quote reply', async () => {
  await page.click('#kebab');
  const entry = page.locator('details-menu .gh-tldr-entry');
  await entry.waitFor({ timeout: 3000 });
  const labels = await page.$$eval('details-menu [role="menuitem"]', (els) => els.map((e) => e.textContent.trim()));
  assert.deepEqual(labels, ['Copy link', 'Quote reply', 'TLDR', 'Edit']);
});

await step('choosing TLDR summarizes the comment through the API', async () => {
  await page.click('details-menu .gh-tldr-entry [role="menuitem"]');
  const panel = page.locator('#comment .gh-tldr-panel');
  await panel.locator('li').first().waitFor({ timeout: 5000 });
  assert.deepEqual(await panel.locator('li').allTextContents(),
    ['Migration fails over 2M rows', 'Asks for a configurable batch size; blocks the upgrade']);
  assert.equal(await page.$eval('#menu', (d) => d.open), false, 'menu closes');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(requests[0].auth, 'Bearer sk-e2e');
  assert.match(requests[0].body.messages[1].content, /migration step fails/);
});

await step('README gets a TLDR button left of Outline, and summarizes as a document', async () => {
  const btn = page.locator('#readme-header .gh-tldr-doc-button');
  await btn.waitFor({ timeout: 3000 });
  assert.equal(await page.$eval('#outline', (o) => o.previousElementSibling.classList.contains('gh-tldr-doc-button')), true);
  await btn.click();
  await page.locator('#readme .gh-tldr-panel li').first().waitFor({ timeout: 5000 });
  assert.equal(await btn.getAttribute('aria-expanded'), 'true');
  assert.equal(requests.length, 2);
  assert.match(requests[1].body.messages[0].content, /Markdown document/);
});

await step('after a reload both summaries come from the cache, with no new request', async () => {
  await page.reload();
  await page.locator('#comment .gh-tldr-panel:not([hidden]) .gh-tldr-title').waitFor({ timeout: 5000 });
  assert.equal(await page.textContent('#comment .gh-tldr-title'), 'TLDR · cached');
  await page.locator('#readme .gh-tldr-panel:not([hidden])').waitFor({ timeout: 5000 });
  assert.equal(requests.length, 2);
});

await step('options page counts and clears the cache', async () => {
  await options.reload();
  await options.waitForFunction(() => /2 summaries cached/.test(document.querySelector('#cacheInfo').textContent));
  await options.click('#clear');
  await options.waitForFunction(() => /Nothing cached yet/.test(document.querySelector('#cacheInfo').textContent));
});

await ctx.close();
if (failed) process.exit(1);
