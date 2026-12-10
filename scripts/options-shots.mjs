#!/usr/bin/env node
// Screenshots the options popup in light and dark: <out-dir>/<prefix>-{light,dark}.png (2x).
// With --store it writes docs/options.png (light, 1x), used for the last store screenshot.
// Usage: node scripts/options-shots.mjs <out-dir> [prefix] | node scripts/options-shots.mjs --store
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const extDir = path.resolve(import.meta.dirname, '..');
const store = process.argv[2] === '--store';
const outDir = store ? path.join(extDir, 'docs') : path.resolve(process.argv[2] || 'shots');
const prefix = process.argv[3] || 'options';
mkdirSync(outDir, { recursive: true });
// Chrome derives unpacked extension IDs from the directory path.
const extId = [...createHash('sha256').update(extDir).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

for (const scheme of store ? ['light'] : ['light', 'dark']) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'tldr-')), {
    channel: 'chromium',
    ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
    viewport: { width: 400, height: 300 },
    deviceScaleFactor: store ? 1 : 2,
    colorScheme: scheme,
  });
  if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage();
  const url = `chrome-extension://${extId}/options.html`;
  await page.goto(url);
  // A filled-in profile: a key, and a few cached summaries for the counter.
  await page.evaluate(() => chrome.storage.local.set({
    openaiKey: 'sk-proj-0000000000000000',
    tldrCache: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [`k${i}`, { summary: '-', at: i }])),
  }));
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !/Counting/.test(document.querySelector('#cacheInfo').textContent));
  // A toolbar popup is as tall as its content, so the sticky footer sits at the bottom.
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: 400, height });
  const out = path.join(outDir, store ? 'options.png' : `${prefix}-${scheme}.png`);
  await page.screenshot({ path: out });
  console.log(out);
  await ctx.close();
}
