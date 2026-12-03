// Browser smoke test: boots the app, checks it renders without errors, saves a design to
// IndexedDB, survives a reload, and exports a STEP zip. Usage: node test/smoke.mjs [url]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // project or global install (NODE_PATH)
const URL = process.argv[2] || process.env.SMOKE_URL || 'http://localhost:3000/';
const shots = process.env.SMOKE_SHOTS;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = msg => { console.error('FAIL', msg, errors); process.exitCode = 1; };

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => !document.body.classList.contains('fm') || document.querySelector('.card'), null, { timeout: 15000 });
await page.waitForTimeout(800);
if (shots) await page.screenshot({ path: shots + '/workspace.png' });
const name = await page.inputValue('#mname');
const parts = await page.$$eval('#tree .tr', n => n.length);
console.log('design:', name, '| browser rows:', parts, '| assistant:', await page.textContent('#aiState'));
if (!parts) fail('no parts in the browser tree');

// rename -> autosave -> reload -> still there
await page.fill('#mname', 'Smoke bracket');
await page.dispatchEvent('#mname', 'change');
await page.dispatchEvent('#mname', 'input');
await page.waitForFunction(() => /Saved/.test(document.querySelector('#saveSt').textContent), null, { timeout: 8000 }).catch(() => fail('autosave never reported Saved'));
const ids = await page.evaluate(async () => (await Platform.stores.designs.entries()).map(([k, v]) => k + ':' + v.name));
console.log('stored designs:', ids);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
const after = await page.inputValue('#mname');
console.log('after reload:', after);
if (after !== 'Smoke bracket') fail('design name did not persist');

// export
const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
await page.click('#bExport');
await page.waitForTimeout(400);
let d = await dl;
if (!d) { // export may open an options panel first
  const btn = await page.$('#pp button.pri, .pal button.pri:visible');
  if (shots) await page.screenshot({ path: shots + '/export.png' });
  if (btn) { const dl2 = page.waitForEvent('download', { timeout: 8000 }).catch(() => null); await btn.click(); d = await dl2; }
}
if (d) console.log('download:', d.suggestedFilename()); else fail('no download');

if (errors.length) fail('console errors');
else if (!process.exitCode) console.log('PASS');
await browser.close();
