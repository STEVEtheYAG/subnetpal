// Browser test for BRIEF-01/02: the New job screen shows Stated / Inferred / Conflict rows, applies only ticked rows (with the user's corrections),
// keeps the rest as open client questions, and warns in the CLI notes until a conflict is settled.
//   npm i --no-save playwright && npx playwright install chromium && node e2e/brief.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), assert = require('assert');
const PORT = 8733, URL = `http://localhost:${PORT}/`;
let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 4).join('\n       ')); } };
const BRIEF = 'Client: Acme Ltd\nWe have 25 staff. The office has 40 staff. Maybe guest wifi. Single internet line. We have dual WAN with a 4G backup. We need 2 printers.';

(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block' }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForSelector('#home:not([hidden])');
  await p.click('#homeNew:visible, #welcomeStart:visible'); await p.fill('#briefText', BRIEF); await p.click('#briefScan');

  await test('scan shows a status badge on every row; only Stated rows are ticked', async () => {
    const rows = await p.$$eval('#briefFound .crow', rs => rs.map(r => ({ cls: r.className, b: (r.querySelector('.badge') || {}).textContent, tick: (r.querySelector('input[type=checkbox]') || {}).checked })));
    assert.ok(rows.length >= 4, JSON.stringify(rows));
    rows.forEach(r => assert.ok(/Stated|Inferred|Conflict/.test(r.b), JSON.stringify(r)));
    rows.filter(r => r.tick !== undefined).forEach(r => assert.strictEqual(r.tick, /st-stated/.test(r.cls), JSON.stringify(r)));
    assert.ok(/Not in the brief \(left blank, not read as No\)/.test(await p.textContent('#briefFound')));
  });
  await test('Create applies ticked rows and the user\'s correction; conflicts stay open and block nothing silently', async () => {
    await p.selectOption('[data-bf="guest"] >> xpath=ancestor::div[contains(@class,"crow")]//select', 'true');
    await p.check('[data-bf="guest"]');                                          // user confirms the Inferred item
    await p.fill('[data-bf="staff"] >> xpath=ancestor::div[contains(@class,"crow")]//input[@data-cv]', '30');
    await p.check('[data-bf="staff"]');                                          // user settles the staff conflict with their own figure
    await p.click('#briefCreate'); await p.waitForSelector('#home', { state: 'hidden' });
    const c = await p.evaluate(() => { const s = window.SubnetPal.state; return s.clients[s.current]; });
    assert.strictEqual(c.intake.counts.staff, 30); assert.strictEqual(c.intake.req.guest, true); assert.strictEqual(c.intake.counts.printers, 2);
    assert.notStrictEqual(c.intake.dualWan, true, 'unsettled dual WAN conflict must not be applied');
    assert.ok(c.brief && c.brief.open.some(o => o.key === 'dualWan' && o.status === 'conflict' && o.material));
    assert.ok(!c.brief.open.some(o => o.key === 'staff' || o.key === 'guest'));
    assert.ok(c.brief.assumptions.some(a => /Staff: 30/.test(a)));
  });
  await test('the warning banner lists the conflict and the CLI notes warn until it is settled', async () => {
    assert.ok(/Brief conflict not settled: Internet lines \(affects WAN\)/.test(await p.textContent('#warn')));
    await p.evaluate(() => window.SubnetPal.show('export'));
    assert.ok(/^WARNING: brief conflict not settled \(Internet lines\)/.test(await p.textContent('#notes-forti')));
    await p.click('[data-briefok="dualWan"]');
    assert.ok(!/Brief conflict not settled/.test(await p.textContent('#warn')));
    const c = await p.evaluate(() => { const s = window.SubnetPal.state; return s.clients[s.current].brief.open.find(o => o.key === 'dualWan'); });
    assert.ok(c.resolved);
    await p.evaluate(() => { window.SubnetPal.recalc(); window.SubnetPal.show('export'); });
    assert.ok(!/WARNING: brief conflict/.test(await p.textContent('#notes-forti')));
  });
  await test('no page errors', async () => { assert.strictEqual(errs.length, 0, errs.join('; ')); });
  await browser.close(); srv.kill();
  console.log('\n' + passed + ' passed, ' + failed + ' failed'); process.exit(failed ? 1 : 0);
})();
