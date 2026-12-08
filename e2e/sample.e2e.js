// Browser test: Generate a sample brief on Home, three sizes, Regenerate, print layout, Use this brief fills Prepare.
//   node e2e/sample.e2e.js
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
  const open = async () => { await p.click('#welcomeSample:visible, #homeSample:visible'); await p.waitForSelector('#sample:not([hidden])'); };
  await test('welcome button opens the sample page with a contract', async () => { await open(); assert.ok((await p.textContent('#sampleDoc')).includes('SAMPLE ONLY')); });
  await test('size buttons switch size and Regenerate changes the client', async () => {
    const staff = async () => +(await p.textContent('#sampleDoc .cmeta')).length;
    await p.click('[data-ssize=large]'); assert.ok((await p.textContent('#sampleDoc .cmeta')).includes('Large Business'));
    await p.click('[data-ssize=medium]'); assert.ok((await p.textContent('#sampleDoc .cmeta')).includes('Medium Business'));
    const seen = new Set(); for (let i = 0; i < 6; i++) { await p.click('#sampleRegen'); seen.add(await p.textContent('#sampleDoc h2 + table')); }
    assert.ok(seen.size > 1);
  });
  await test('print view shows only the contract', async () => {
    await p.emulateMedia({ media: 'print' });
    assert.ok(await p.isVisible('#sampleDoc .contract')); assert.ok(!(await p.isVisible('.top')));
    await p.emulateMedia({ media: 'screen' });
  });
  await test('Use this brief creates the job and opens Prepare with the notes', async () => {
    await p.click('[data-ssize=large]'); await p.click('#sampleUse');
    await p.waitForSelector('#sec-prepare.open');
    const notes = await p.inputValue('#prepText').catch(() => null);
    assert.ok(notes === null || notes.includes('CLIENT BRIEF:'), 'notes');
    assert.ok(!(await p.isVisible('#sample')));
  });
  await test('Use this brief fills Client info, the Prepare details and the plan', async () => {
    await p.click('#btnHome'); await p.waitForSelector('#home:not([hidden])'); await p.click('#homeSample'); await p.click('[data-ssize=medium]');
    await p.click('#sampleUse'); await p.waitForSelector('#sec-prepare.open'); await p.waitForTimeout(600);
    const st = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('subnetpal.v2')), d = s.data || s, c = d.clients[d.current]; return { name: c.name, site: c.site, det: c.details, it: c.intake, ports: c.portCount, wan: c.wanPort, mode: c.portMode }; });
    assert.ok(st.name && st.site, 'name/site');
    ['contact', 'phone', 'email', 'address', 'date', 'engineer'].forEach(k => assert.ok(st.det && st.det[k], 'detail ' + k));
    assert.ok(+st.it.counts.staff >= 45, 'staff ' + st.it.counts.staff);
    assert.ok(st.it.remote.on && +st.it.remote.count >= 5, 'remote');
    assert.ok(st.it.req.servers && st.it.req.guest && st.it.req.printers, 'req flags');
    assert.ok(st.ports >= 8 && st.wan === 'port1' && st.mode === 'existing', 'ports');
    assert.strictEqual(await p.inputValue('#i-name'), st.name, 'i-name ' + st.name);
    assert.strictEqual(await p.inputValue('#i-wanport'), 'port1', 'wanport');
    assert.ok(+(await p.inputValue('#i-ports')) >= 8);
  });
  await test('after Use this brief the Plan has networks, Policies has rules, Prepare shows nothing left to send', async () => {
    const nets = await p.evaluate(() => document.querySelectorAll('#cards .ncard').length);
    assert.ok(nets >= 4, 'plan tiles ' + nets);
    await p.click('[data-tab=policies]'); await p.waitForSelector('#sec-policies.open');
    const pols = await p.evaluate(() => document.querySelectorAll('#pollist .pdelx').length);
    assert.ok(pols >= 4, 'policies ' + pols);
    const left = await p.evaluate(() => [...document.querySelectorAll('#prepsteps [data-act="net"]')].length);
    assert.strictEqual(left, 0, 'networks still waiting for Send to build');
    assert.ok(!(await p.isVisible('#prepsteps [data-act="remote"]')), 'remote still waiting');
  });
  await test('Back returns to Home', async () => { await p.click('#btnHome'); await p.waitForSelector('#home:not([hidden])'); await p.click('#homeSample'); await p.click('#sampleBack'); await p.waitForSelector('#home:not([hidden])'); });
  await test('no page errors', async () => assert.deepStrictEqual(errs, []));
  await browser.close(); srv.kill();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
