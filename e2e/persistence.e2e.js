// Browser tests for saving, damaged data and backup/restore (audit DATA-01/02). Needs Playwright (not a repo dependency):
//   npm i --no-save playwright && npx playwright install chromium && node e2e/persistence.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), fs = require('fs'), assert = require('assert');
const PORT = 8731, URL = `http://localhost:${PORT}/`;
let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 4).join('\n       ')); } };

(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  const fresh = async (init) => {
    const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' }); const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (init) await page.addInitScript(init);
    await page.goto(URL); await page.waitForSelector('#home:not([hidden])', { timeout: 5000 }); page.errs = errs; page.ctx = ctx; return page;
  };
  const rename = async (page, name) => { await page.evaluate(n => { const s = window.SubnetPal.state; s.clients[s.current].name = n; }, name); };

  await test('a normal load has no save bar and no page errors', async () => {
    const p = await fresh(); assert.strictEqual(await p.$eval('#savebar', e => e.hidden), true); assert.strictEqual(p.errs.length, 0, p.errs.join('; ')); await p.ctx.close();
  });
  await test('when the browser refuses to save, a visible bar appears and offers a backup', async () => {
    const p = await fresh();
    await p.evaluate(() => { Storage.prototype.setItem = function () { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }; });
    await p.evaluate(() => document.querySelector('#homeNew').click()); await p.waitForTimeout(100);
    await p.evaluate(() => { const s = window.SubnetPal.state; s.clients[s.current].name = 'Edited'; window.dispatchEvent(new Event('pagehide')); });
    await p.waitForTimeout(400);
    assert.strictEqual(await p.$eval('#savebar', e => e.hidden), false); assert.ok(/Not saved/.test(await p.$eval('#savebar', e => e.textContent)));
    assert.ok(await p.$('#sbBackup')); await p.ctx.close();
  });
  await test('damaged stored data is kept as it was, flagged, and not overwritten by edits', async () => {
    const damaged = '{"current":"a","clients":{"a":{"name":"Ac';
    const p = await fresh(`try { if (!localStorage.getItem('seeded')) { localStorage.setItem('subnetpal.v2', ${JSON.stringify(damaged)}); localStorage.setItem('seeded', '1'); } } catch (e) {}`);
    assert.strictEqual(await p.$eval('#savebar', e => e.hidden), false); assert.ok(/damaged/i.test(await p.$eval('#savebar', e => e.textContent)));
    await rename(p, 'Work after damage'); await p.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await p.waitForTimeout(400);
    assert.strictEqual(await p.evaluate(() => localStorage.getItem('subnetpal.v2')), damaged); await p.ctx.close();
  });
  await test('data from a NEWER schema is flagged, kept as it was, and never overwritten by edits', async () => {
    const future = JSON.stringify({ schema: 99, current: 'a', clients: { a: { id: 'a', name: 'From the future' } } });
    const p = await fresh(`try { if (!localStorage.getItem('seeded')) { localStorage.setItem('subnetpal.v2', ${JSON.stringify(future)}); localStorage.setItem('seeded', '1'); } } catch (e) {}`);
    assert.ok(/newer SubnetPal/.test(await p.$eval('#savebar', e => e.textContent)));
    await rename(p, 'Edit after'); await p.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await p.waitForTimeout(400);
    assert.strictEqual(await p.evaluate(() => localStorage.getItem('subnetpal.v2')), future); await p.ctx.close();
  });
  await test('an older (unversioned) store is upgraded on open, a pre-upgrade copy is kept, and the job is intact', async () => {
    const old = JSON.stringify({ current: 'a', clients: { a: { id: 'a', name: 'Old job', intake: { counts: { staff: 7 } } } } });
    const p = await fresh(`try { if (!localStorage.getItem('seeded')) { localStorage.setItem('subnetpal.v2', ${JSON.stringify(old)}); localStorage.setItem('seeded', '1'); } } catch (e) {}`);
    assert.strictEqual(await p.$eval('#savebar', e => e.hidden), true);
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('subnetpal.v2')));
    assert.strictEqual(stored.schema, 2); assert.strictEqual(stored.clients.a.name, 'Old job'); assert.strictEqual(stored.clients.a.intake.counts.staff, 7);
    assert.strictEqual(await p.evaluate(() => localStorage.getItem('subnetpal.v2.preupgrade.1')), old); await p.ctx.close();
  });
  await test('"Start fresh" keeps a copy of the damaged data under its own key, then saving works', async () => {
    const damaged = 'garbage{';
    const p = await fresh(`try { if (!localStorage.getItem('seeded')) { localStorage.setItem('subnetpal.v2', ${JSON.stringify(damaged)}); localStorage.setItem('seeded', '1'); } } catch (e) {}`);
    await p.click('#sbFresh'); await p.waitForTimeout(300);
    const keys = await p.evaluate(() => Object.keys(localStorage).filter(k => k.indexOf('subnetpal.v2.damaged.') === 0));
    assert.strictEqual(keys.length, 1); assert.strictEqual(await p.evaluate(k => localStorage.getItem(k), keys[0]), damaged);
    assert.strictEqual(await p.$eval('#savebar', e => e.hidden), true);
    await rename(p, 'Fresh work'); await p.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await p.waitForTimeout(400);
    assert.ok(/Fresh work/.test(await p.evaluate(() => localStorage.getItem('subnetpal.v2')))); await p.ctx.close();
  });
  await test('backup file downloads, and restoring it into an empty browser brings the job back', async () => {
    const p = await fresh();
    await p.evaluate(() => { const s = window.SubnetPal.state; s.clients[s.current].name = 'Harbour Dental'; window.dispatchEvent(new Event('pagehide')); }); await p.waitForTimeout(400);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#btnBackup')]);
    const file = '/tmp/subnetpal-e2e-backup.json'; await dl.saveAs(file);
    const j = JSON.parse(fs.readFileSync(file, 'utf8')); assert.strictEqual(j.app, 'subnetpal'); assert.ok(Object.values(j.clients).some(c => c.name === 'Harbour Dental'));
    const q = await fresh(); await q.setInputFiles('#restoreFile', file); await q.waitForTimeout(500);
    assert.ok(/Restored 1 job/.test(await q.$eval('#restoreMsg', e => e.textContent)), await q.$eval('#restoreMsg', e => e.textContent));
    assert.ok(/Harbour Dental/.test(await q.$eval('#homeCur', e => e.textContent))); await p.ctx.close(); await q.ctx.close();
  });
  await test('a malformed backup is refused with a message and the existing jobs are untouched', async () => {
    const p = await fresh(); const before = await p.evaluate(() => JSON.stringify(window.SubnetPal.state.clients));
    fs.writeFileSync('/tmp/subnetpal-e2e-bad.json', '{"app":"subnetpal","schema":1,"clients":{"x":{"intake":5}}}');
    await p.setInputFiles('#restoreFile', '/tmp/subnetpal-e2e-bad.json'); await p.waitForTimeout(400);
    assert.ok(/Nothing was changed/.test(await p.$eval('#restoreMsg', e => e.textContent)));
    assert.strictEqual(await p.evaluate(() => JSON.stringify(window.SubnetPal.state.clients)), before); await p.ctx.close();
  });
  await test('UX-01: a tick is a labelled note, and a later change to the item shows "Changed since added"', async () => {
    const p = await fresh(); await p.evaluate(() => document.querySelector('#btnDemo2').click()); await p.waitForTimeout(300);
    const st = () => p.evaluate(() => Array.from(document.querySelectorAll('.donelab')).map(l => l.textContent.trim()));
    assert.ok((await st()).length > 0 && (await st()).every(t => t === 'Not added'), 'starts as Not added');
    const ticked = await p.evaluate(() => document.querySelector('.ncard[data-name]').dataset.name);
    await p.evaluate(() => { const b = document.querySelector('.ncard[data-name] .donechk'); b.checked = true; b.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.ok((await st()).includes('Marked as added (your note)'), 'ticked');
    await p.evaluate(nm => { const s = window.SubnetPal.state, c = s.clients[s.current]; c.networks.find(n => n.name === nm).vlan = 99; window.SubnetPal.recalc(); }, ticked);
    await p.waitForTimeout(200);
    const first = await p.evaluate(() => { const s = window.SubnetPal.state, c = s.clients[s.current]; return JSON.stringify(c.done); });
    assert.ok(/"v":2/.test(first), 'stored with a fingerprint: ' + first);
    const after = await st(); assert.ok(after.includes('Changed since added - re-apply'), 'shows changed: ' + after.join('|')); assert.ok(after.includes('Not added'), 'others unaffected');
    assert.strictEqual(p.errs.length, 0, p.errs.join('; ')); await p.ctx.close();
  });
  await test('UX-01: an old plain `true` tick is shown as "Ticked earlier - reconfirm", not as added', async () => {
    const p = await fresh(); await p.evaluate(() => document.querySelector('#btnDemo2').click()); await p.waitForTimeout(300);
    await p.evaluate(() => { const s = window.SubnetPal.state, c = s.clients[s.current]; c.done = { 'n:Management': true }; window.SubnetPal.recalc(); });
    await p.waitForTimeout(200);
    assert.ok((await p.evaluate(() => Array.from(document.querySelectorAll('.donelab')).map(l => l.textContent.trim()))).includes('Ticked earlier - reconfirm'));
    assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.ncard.done').length), 0); await p.ctx.close();
  });
  await browser.close(); srv.kill();
  console.log('\n' + passed + ' passed, ' + failed + ' failed'); process.exit(failed ? 1 : 0);
})();
