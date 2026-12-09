// Browser test for friendlier first use: welcome, demo, step strip, Next, error link, remote button, lab intro, explanations default.
//   npm i --no-save playwright && npx playwright install chromium && node e2e/firstuse.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), assert = require('assert');
const PORT = 8736, URL = `http://localhost:${PORT}/`;
let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 3).join('\n       ')); } };

(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1200, height: 1400 } }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForSelector('#home:not([hidden])');

  await test('fresh install: welcome shows, job list hidden, Start a real job opens the brief screen', async () => {
    assert.ok(await p.isVisible('#homeWelcome'));
    assert.ok(!(await p.isVisible('#homeCur')));
    assert.ok(/offline|device/i.test(await p.textContent('#homeWelcome')));
    await p.click('#welcomeStart'); assert.ok(await p.isVisible('#brief'));
    await p.click('#briefBlank'); assert.ok(!(await p.isVisible('#home')));
    await p.click('#btnHome'); assert.ok(await p.isVisible('#homeWelcome'));
  });
  await test('top bar: Home, Client select, View brief (disabled until a brief exists), Client info; Firewall-PAL brand', async () => {
    await p.click('#btnHome'); await p.click('#homeNew:visible, #welcomeStart:visible'); await p.click('#briefBlank');
    const ids = await p.$$eval('header.top > *', els => els.map(e => e.id).filter(Boolean));
    assert.deepStrictEqual(ids.slice(0, 4), ['btnHome', 'topClientSel', 'btnViewBrief', 'sideTab']);
    assert.ok(await p.isDisabled('#btnViewBrief'));
    assert.ok(/Firewall-PAL/.test(await p.title()) && /Firewall-PAL/.test(await p.textContent('.brand')));
    assert.ok(await p.locator('#topClientSel option').count() >= 1);
    await p.click('#btnHome');
  });
  await test('System Settings pill opens; Playground tab slides out and opens the split view', async () => {
    await p.click('#sysset > summary'); assert.ok(await p.isVisible('#themeBtn') && await p.isVisible('#btnSplit'));
    await p.keyboard.press('Escape'); assert.ok(!(await p.isVisible('#themeBtn')));
    const box0 = await p.locator('#labtab').boundingBox(); assert.ok(box0.x > 1200 - 30, 'tucked away');
    await p.hover('#labtab'); await p.waitForTimeout(400);
    const box1 = await p.locator('#labtab').boundingBox(); assert.ok(box1.x < 1200 - 100, 'slid out');
    await p.click('#labtab'); await p.waitForTimeout(60);
    const mid = await p.locator('#labsplit').boundingBox(); await p.waitForTimeout(450);
    const full = await p.locator('#labsplit').boundingBox(); assert.ok(mid.width < full.width - 20, 'sliding in: ' + mid.width + ' vs ' + full.width);
    assert.ok(await p.evaluate(() => document.body.classList.contains('split')) && await p.isVisible('#labsplit'));
    await p.click('#labclose'); await p.waitForTimeout(450); assert.ok(!(await p.isVisible('#labsplit')));
  });
  await test('explanations are on for a first-time user', async () => {
    assert.ok(await p.evaluate(() => document.body.classList.contains('showexp')));
  });
  await test('Try the demo loads a job and leaves Home', async () => {
    await p.click('#welcomeDemo'); await p.waitForSelector('#home', { state: 'hidden' });
    assert.ok(/Demo|accountancy|Acme|Ltd|LLP|&/i.test(await p.inputValue('#i-name')) || (await p.inputValue('#i-name')).length > 0);
    await p.click('#btnHome');
    assert.ok(!(await p.isVisible('#homeWelcome')), 'welcome hidden once a real job exists');
    assert.ok(await p.isVisible('#homeCur'));
    await p.click('#homeCur .jobmain');
  });
  await test('step strip shows 5 steps, Brief ticked, Plan current', async () => {
    assert.strictEqual(await p.locator('#steps [data-step]').count(), 5);
    assert.ok(await p.locator('#steps [data-step="brief"].done').count());
    assert.ok(await p.locator('#steps [data-step="plan"].on').count());
  });
  await test('Next goes tab by tab and ticks the step left behind', async () => {
    await p.click('.rtabs [data-tab="prepare"]');
    await p.click('#body-prepare [data-next]');
    assert.ok(await p.locator('#sec-plan.open').count());
    assert.ok(await p.locator('#steps [data-step="prepare"].done').count());
    await p.click('#body-plan [data-next]'); assert.ok(await p.locator('#sec-diagram.open').count());
    assert.strictEqual(await p.locator('#body-lab [data-next]').count(), 0);
  });
  await test('v91: Lab button is gone from the desktop rail but stays below 1100px; KPIs only on Plan; policies show From/To networks', async () => {
    assert.ok(!(await p.isVisible('.rtabs [data-tab="lab"]')), 'Lab rail button hidden at 1200px');
    await p.setViewportSize({ width: 1050, height: 1400 }); assert.ok(await p.isVisible('.rtabs [data-tab="lab"]'), 'Lab tab kept below 1100px');
    await p.setViewportSize({ width: 1200, height: 1400 });
    await p.click('.rtabs [data-tab="plan"]'); assert.ok(await p.isVisible('#kpis'), 'KPIs on Plan');
    for (const t of ['prepare', 'diagram', 'policies', 'remote', 'export']) { await p.click(`.rtabs [data-tab="${t}"]`); assert.ok(!(await p.isVisible('#kpis')), 'no KPIs on ' + t); }
    await p.click('.rtabs [data-tab="policies"]');
    const aff = await p.locator('#snake .paff').first().textContent(); assert.ok(/From/.test(aff) && /To/.test(aff) && /\/\d+/.test(aff), aff);
  });
  await test('Lab intro line is visible', async () => {
    await p.evaluate(() => document.querySelector('.rtabs [data-tab="lab"]').click());
    assert.ok(/Nothing here touches a real device/.test(await p.textContent('#body-lab .labintro')));
  });
  await test('Export: lock-out warning and pre-flight checklist visible before the Copy button', async () => {
    await p.click('.rtabs [data-tab="export"]');
    assert.ok(await p.isVisible('#body-export .lockout'));
    assert.ok(await p.isVisible('#preflight li'));
    assert.ok(await p.isVisible('[data-copy="forti"]'));
    const y = async s => (await p.locator(s).first().boundingBox()).y;
    assert.ok(await y('#preflight') < await y('[data-copy="forti"]'));
  });
  await test('Remote: turn-on button switches remote access on', async () => {
    await p.click('.rtabs [data-tab="remote"]');
    await p.evaluate(() => { const cb = document.querySelector('#rem-on'); if (cb.checked) { cb.checked = false; cb.dispatchEvent(new Event('input', { bubbles: true })); } });
    await p.click('#remoteTurnOn');
    assert.ok(await p.isChecked('#rem-on') && await p.isVisible('#rem-count'), 'opens Client info at the remote staff count');
    await p.click('#btnBack'); await p.waitForSelector('#remoteon:not([hidden])');
    assert.ok(!(await p.isVisible('#remoteoff')), 'the "off" panel goes away once remote access is on');
  });
  await test('error link scrolls to the Things to review box', async () => {
    await p.click('#btnHome'); await p.click('#homeNew'); await p.click('#briefBlank');
    assert.ok(await p.isVisible('#side') && !(await p.isVisible('#right')), 'Client info is a page');
    await p.evaluate(() => { document.querySelector('#more').open = true; });
    await p.fill('#i-parent', '127.0.0.0/8'); await p.dispatchEvent('#i-parent', 'input');
    await p.click('#btnBack'); assert.ok(await p.isVisible('#right'));
    await p.click('.rtabs [data-tab="export"]');
    const link = p.locator('#body-export [data-toerr]').first();
    await link.waitFor({ timeout: 3000 }); await link.click();
    await p.waitForSelector('#warn .banner.flash', { timeout: 3000 });
  });
  await test('home-range clash warning shows on Plan and Remote only, not every tab', async () => {
    await p.evaluate(() => document.querySelector('#btnDemo').click());
    await p.waitForSelector('.rtabs [data-tab="plan"]');
    const has = async tab => { await p.click('.rtabs [data-tab="' + tab + '"]'); return /Remote-worker clash/.test(await p.textContent('#warn')); };
    assert.ok(await has('plan'), 'plan shows it');
    assert.ok(await has('remote'), 'remote shows it');
    for (const t of ['prepare', 'diagram', 'policies', 'export']) assert.ok(!(await has(t)), t + ' must not show it');
  });
  await test('explanation choice is remembered (Hide stays hidden after reload)', async () => {
    await p.click('[data-showexp] >> nth=0'); assert.ok(!(await p.evaluate(() => document.body.classList.contains('showexp'))));
    await p.reload(); await p.waitForSelector('#home:not([hidden])');
    assert.ok(!(await p.evaluate(() => document.body.classList.contains('showexp'))));
  });
  await test('v91: Home Delete job asks first, then removes the job; home and Client info scroll to the bottom', async () => {
    await p.click('#btnHome'); const n0 = await p.locator('#homeCur .job').count(); assert.ok(n0 >= 1);
    const hs = await p.evaluate(() => { const h = document.getElementById('home'); return getComputedStyle(h).overflowY; }); assert.ok(/auto|scroll/.test(hs), hs);
    p.once('dialog', d => d.dismiss()); await p.click('#homeCur [data-deljob]'); assert.strictEqual(await p.locator('#homeCur .job').count(), n0, 'cancelled');
    p.once('dialog', d => d.accept()); await p.click('#homeCur [data-deljob]'); assert.strictEqual(await p.locator('#homeCur .job').count(), n0 - 1 > 0 ? n0 - 1 : 1, 'deleted');
  });
  await test('v97: blank job made by New job is dropped on leaving; Delete empty jobs keeps real jobs and asks first', async () => {
    await p.click('#btnHome');
    await p.evaluate(() => { const st = window.SubnetPal.state; ['q1', 'q2'].forEach((id, i) => { st.clients[id] = { id, name: 'New client', site: '', updated: 5 + i, intake: { counts: {} } }; }); });
    await p.evaluate(() => document.getElementById('btnHome').click());
    const total = await p.evaluate(() => Object.keys(window.SubnetPal.state.clients).length);
    await p.click('#homeNew'); await p.click('#briefBlank'); await p.click('#btnHome');
    assert.strictEqual(await p.evaluate(() => Object.keys(window.SubnetPal.state.clients).length), total, 'untouched new job dropped');
    assert.ok(await p.locator('#homeClean:visible').count() > 0, 'button shown');
    p.once('dialog', d => d.dismiss()); await p.click('#homeClean');
    assert.ok(await p.evaluate(() => !!window.SubnetPal.state.clients.q1), 'cancel keeps');
    p.once('dialog', d => d.accept()); await p.click('#homeClean');
    assert.ok(await p.evaluate(() => !window.SubnetPal.state.clients.q1 && !window.SubnetPal.state.clients.q2), 'blank removed');
    assert.ok(await p.evaluate(() => Object.keys(window.SubnetPal.state.clients).length) >= 1);
  });
  await test('no page errors', async () => { assert.deepStrictEqual(errs, []); });

  await browser.close(); srv.kill();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
