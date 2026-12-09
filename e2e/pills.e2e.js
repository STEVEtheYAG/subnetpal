// Browser test: Home KPI chips, Brief checklist filter pills, Policies filter pills.
//   node e2e/pills.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), assert = require('assert');
const PORT = 8737, URL = `http://localhost:${PORT}/`;
let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 3).join('\n       ')); } };

(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1200, height: 1400 } }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForSelector('#home:not([hidden])');
  await test('KPI chips hidden on a blank install', async () => { assert.ok(!(await p.isVisible('#homeKpis'))); });
  await p.click('#welcomeSample:visible'); await p.waitForSelector('#sample:not([hidden])'); await p.click('#sampleUse');
  await p.click('#btnHome');
  await test('KPI chips show jobs, current, completed, open questions', async () => {
    assert.ok(await p.isVisible('#homeKpis'));
    const t = await p.textContent('#homeKpis'); assert.ok(/\d+\s*jobs/.test(t) && /\d+\s*current/.test(t) && /\d+\s*completed/.test(t) && /open questions/.test(t), t);
  });
  await test('Brief checklist pills filter rows and keep counts', async () => {
    await p.click('#homeNew:visible'); await p.fill('#briefText', 'Acme Dental. 12 staff. Guest wifi wanted. One internet line.'); await p.click('#briefScan'); await p.waitForSelector('#briefOut:not([hidden])');
    const all = await p.locator('#briefFound .cl:visible').count();
    await p.click('[data-clf=missing]');
    const miss = await p.locator('#briefFound .cl:visible').count(), n = +(await p.textContent('[data-clf=missing] .pn'));
    assert.strictEqual(miss, n); assert.ok(miss <= all);
    assert.strictEqual(await p.getAttribute('[data-clf=missing]', 'aria-pressed'), 'true');
    await p.click('[data-clf=all]'); assert.strictEqual(await p.locator('#briefFound .cl:visible').count(), all);
  });
  await test('Policies pills filter planks; Implicit deny always stays', async () => {
    await p.click('#btnHome'); await p.click('#homeCur .jobmain'); await p.click('.rtabs [data-tab="policies"]');
    await p.waitForSelector('#polfilter .pill');
    const total = await p.locator('#snake .slot:visible').count();
    await p.click('[data-pf2=allow]');
    const nd = +(await p.textContent('[data-pf2=allow] .pn')), shown = await p.locator('#snake .slot:visible').count();
    assert.strictEqual(shown, nd + 1, 'allow planks + implicit deny');
    assert.ok(!(await p.locator('#snake .sarrow:visible').count()));
    await p.click('[data-pf2=all]'); assert.strictEqual(await p.locator('#snake .slot:visible').count(), total);
  });
  await test('no page errors', async () => { assert.deepStrictEqual(errs, []); });
  await browser.close(); srv.kill();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
