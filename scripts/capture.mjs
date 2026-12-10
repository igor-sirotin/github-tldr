#!/usr/bin/env node
// Captures the store screenshots of the extension on real github.com pages:
//   docs/comment.png  a pull request description summarized from its ··· menu
//   docs/readme.png   a README summarized with the TLDR button
// Needs network access to github.com and api.openai.com, so run it on a desktop with your own key,
// then `npm run store:assets`. The browser opens visibly: if the comment menu can't be opened
// automatically, open the ··· menu on the first comment and choose TLDR yourself.
// Usage: OPENAI_API_KEY=sk-... npm run capture [-- <comment page URL> <repository URL>]
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const key = process.env.OPENAI_API_KEY;
if (!key) {
  console.error('Set OPENAI_API_KEY: the screenshots show real summaries.');
  process.exit(1);
}
const commentUrl = process.argv[2] || 'https://github.com/igor-sirotin/github-tldr/pull/2';
const repoUrl = process.argv[3] || 'https://github.com/igor-sirotin/github-tldr';

const extDir = path.resolve(import.meta.dirname, '..');
const docs = path.join(extDir, 'docs');
mkdirSync(docs, { recursive: true });
const extId = [...createHash('sha256').update(extDir).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

// The profile holds the API key, so it is deleted however the script ends.
const profile = mkdtempSync(path.join(tmpdir(), 'tldr-'));
const cleanup = () => rmSync(profile, { recursive: true, force: true });
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: false,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  // 1:1 inside the 1280x800 store frame that store-assets.mjs draws around it.
  viewport: { width: 1120, height: 560 },
  deviceScaleFactor: 1,
  locale: 'en-US',
  colorScheme: 'light',
});
if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
const options = await ctx.newPage();
await options.goto(`chrome-extension://${extId}/options.html`);
await options.evaluate((k) => chrome.storage.local.set({ openaiKey: k }), key);
await options.close();

const page = await ctx.newPage();
const shown = '.gh-tldr-panel:not([hidden]) li';

// Puts the element's top a little below the top of the viewport.
async function frameFrom(selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    window.scrollBy(0, el.getBoundingClientRect().top - 24);
  }, selector);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
}

await page.goto(commentUrl);
const firstBody = page.locator('.js-comment-body, [data-testid="markdown-body"]').first();
await firstBody.waitFor();
// The first comment's ··· menu. GitHub has renamed this trigger before; if none of these match,
// the script waits for you to choose TLDR by hand.
const trigger = page.locator([
  '.timeline-comment-actions summary',
  'button[aria-label*="comment actions" i]',
  'button[aria-label*="more actions" i]',
].join(',')).first();
try {
  await trigger.click({ timeout: 5000 });
  await page.getByRole('menuitem', { name: 'TLDR' }).first().click({ timeout: 5000 });
} catch {
  console.log('Open the ··· menu on the first comment and choose TLDR.');
}
await page.locator(shown).first().waitFor({ timeout: 120000 });
await frameFrom('.gh-tldr-panel:not([hidden])');
await page.screenshot({ path: path.join(docs, 'comment.png') });
console.log('docs/comment.png');

await page.goto(repoUrl);
const button = page.locator('.gh-tldr-doc-button');
await button.waitFor({ timeout: 15000 });
await button.click();
await page.locator(shown).first().waitFor({ timeout: 60000 });
await frameFrom('.gh-tldr-doc-button');
await page.evaluate(() => window.scrollBy(0, -16));
await page.screenshot({ path: path.join(docs, 'readme.png') });
console.log('docs/readme.png');

await ctx.close();
