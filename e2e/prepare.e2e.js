// Browser test: Prepare tab shows client details, notes box and the 8 steps (regression: duplicate renderSteps left the list empty).
//   node e2e/prepare.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), assert = require('assert');
const PORT = 8738, URL = `http://localhost:${PORT}/`;
let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 3).join('\n       ')); } };

(async () => {
  await test('app.js declares no function name twice', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), seen = {}, dup = [];
    (src.match(/^\s{2}function\s+(\w+)/gm) || []).forEach(m => { const n = m.replace(/\s*function\s+/, ''); if (seen[n]) dup.push(n); seen[n] = 1; });
    assert.deepStrictEqual(dup, []);
  });
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 }, colorScheme: 'dark' }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForSelector('#home:not([hidden])');
  const check = async () => {
    await p.click('[data-tab=prepare]');
    for (const s of ['[aria-label="Client details"]', '#prepnotes', '#prepsteps']) {
      const b = await p.locator(s).boundingBox(); assert.ok(b && b.height > 20, s + ' not visible');
    }
    assert.strictEqual(await p.locator('#prepsteps > li:visible').count(), 8);
  };
  await p.click('#welcomeSample:visible'); await p.waitForSelector('#sample:not([hidden])'); await p.click('#sampleUse');
  await test('Prepare shows details, notes and 8 steps (sample job)', check);
  await test('Prepare shows details, notes and 8 steps (blank job)', async () => {
    await p.click('#btnHome'); await p.click('#homeNew:visible'); await p.click('#briefBlank'); await p.click('#sideTab'); await check();
  });
  await test('no page errors', async () => { assert.deepStrictEqual(errs, []); });
  await browser.close(); srv.kill();
  console.log(`\nprepare e2e: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
