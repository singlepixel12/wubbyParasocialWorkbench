/**
 * The three faces are really painted, against the PRODUCTION build (`npm run build` first; no dev
 * server). Asks Chrome which font drew the glyphs: a computed `font-family` only says what was
 * requested, and body text fell back to the system font for months without anything failing.
 *
 * Runs on `pixel`. CDP is Chromium-only.
 *
 * WHAT THIS FILE CANNOT COVER (needs a human):
 * - that Hanken Grotesk reads well at card size on the dark theme, on a real Android screen
 * - that line clamps, tag rows and button labels still look right in it
 */
import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

// One worker: parallel ones would share the port, and the first to finish would stop the server.
test.describe.configure({ mode: 'serial' });

const SITE = 4372;
const URL = `http://localhost:${SITE}/wubbyParasocialWorkbench/transcript`;
let server: ChildProcess;

test.beforeAll(async () => {
  server = spawn(process.execPath, [path.resolve(__dirname, 'support/static-site.mjs'), path.resolve(__dirname, '../out'), String(SITE)], { stdio: 'ignore' });
  await expect.poll(() => fetch(URL).then((r) => r.status, () => 0)).toBe(200);
});
test.afterAll(() => server?.kill());

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'pixel', 'reads painted fonts over CDP');
  await page.goto(URL);
});

/** The fonts Chrome drew this element's text with. */
async function painted(page: Page, selector: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  return fonts.map((f) => `${f.familyName}${f.isCustomFont ? '' : ' (system)'}`);
}

for (const [what, selector, family] of [
  ['body text', '#main-content button', 'Hanken Grotesk'],
  ['display titles', '#main-content h2.font-display', 'Fraunces'],
  ['mono text', '#main-content .font-mono', 'Geist Mono'],
]) {
  test(`${what} is painted in ${family}`, async ({ page }) => {
    await expect.poll(() => painted(page, selector)).toEqual([family]);
  });
}

test('italic body text uses the real italic, not a slanted roman', async ({ page }) => {
  await page.evaluate(() => {
    const em = document.createElement('em');
    em.id = 'italic-probe';
    em.textContent = 'Inside Man';
    document.body.append(em); // React clears unknown nodes from <main> when it hydrates
  });
  await expect.poll(() => painted(page, '#italic-probe')).toEqual(['Hanken Grotesk']);
  const loaded = await page.evaluate(() =>
    [...document.fonts].some((f) => f.family.includes('Hanken Grotesk') && f.style === 'italic' && f.status === 'loaded'));
  expect(loaded).toBe(true);
});
