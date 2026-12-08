// Browser test for the Stage 3 brief checklist: complete and incomplete briefs, Continue with outstanding questions, Prepare panel, Settled.
// SHOTS=/some/dir saves screenshots.   npm i --no-save playwright && npx playwright install chromium && node e2e/checklist.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), assert = require('assert');
const PORT = 8734, URL = `http://localhost:${PORT}/`, SHOTS = process.env.SHOTS || '';
let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 4).join('\n       ')); } };
const COMPLETE = 'Harbourline Studio, 12 staff. No guest wifi. No printers. No card payments. No VoIP phones. We have two internet lines, fibre 500/100 Mbps, static IP 198.51.100.10/30 gateway 198.51.100.9 on the primary, failover to 5G. Site-to-site VPN to the head office peer 203.0.113.5, remote subnet 10.2.0.0/24 with a pre-shared key. 3 remote staff use FortiClient with MFA. Servers on-site: a file server, rdp and smb. Admin is our MSP engineer, from the management VLAN only. The switches and access points support VLANs.';
const INCOMPLETE = 'Harbourline Studio, 12 staff. Two internet lines. Site-to-site VPN to the head office. 3 remote staff use FortiClient. Servers on-site.\nVLAN 20 Servers: Xero server, NAS. Size for 6\nStaff -> Servers: allow SMB, RDP';

(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1200, height: 1500 }, deviceScaleFactor: 1 }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  const shot = async (n, sel) => { if (SHOTS) await (sel ? p.locator(sel) : p).screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const scan = async t => { await p.click('#homeNew:visible, #welcomeStart:visible'); await p.fill('#briefText', t); await p.click('#briefScan'); await p.waitForSelector('#briefOut:not([hidden])'); };
  await p.goto(URL); await p.waitForSelector('#home:not([hidden])');

  await scan(COMPLETE);
  await test('complete brief: nothing outstanding, button says Create job from brief', async () => {
    const txt = await p.textContent('.checklist');
    assert.ok(/0 to confirm, 0 missing/.test(txt), txt.slice(0, 200)); assert.ok(/Nothing outstanding/.test(txt));
    assert.strictEqual((await p.textContent('#briefCreate')).trim(), 'Create job from brief');
    assert.strictEqual(await p.locator('.cl-missing, .cl-confirm').count(), 0);
  });
  await shot('complete-brief', '#briefOut');
  await p.click('#btnHome'); 
  await scan(INCOMPLETE);
  await test('incomplete brief: missing items shown with icon + words, N/A explained, Continue button', async () => {
    assert.ok(await p.locator('.cl-missing').count() >= 6);
    const first = await p.locator('.cl-missing').first();
    assert.ok(/✕/.test(await first.textContent()) && /Missing information/.test(await first.textContent()));
    assert.ok(/Not applicable/.test(await p.locator('.cl-na').first().textContent()));
    assert.ok(/Continue with outstanding questions \(\d+\)/.test(await p.textContent('#briefCreate')));
    assert.ok(!/Move forward anyway/.test(await p.textContent('body')));
  });
  await shot('incomplete-brief', '#briefOut');
  await p.click('#briefCreate'); await p.waitForSelector('#brief', { state: 'hidden' });
  const job = () => p.evaluate(() => { const s = window.SubnetPal.state; return s.clients[s.current]; });
  await test('Continue makes a draft job: questions kept once, nothing defaulted, notes under headings', async () => {
    const c = await job(), keys = c.brief.open.map(o => o.key);
    assert.strictEqual(new Set(keys).size, keys.length); assert.ok(keys.indexOf('cl_vpnPeer') >= 0 && keys.indexOf('cl_remoteAuth') >= 0);
    assert.ok(c.brief.open.every(o => !o.resolved && o.q));
    assert.ok(/## Required traffic flows/.test(c.prep.text) && /## Network and device requirements/.test(c.prep.text));
  });
  await test('warnings: Things to review names the incomplete parts and the CLI says INCOMPLETE', async () => {
    assert.ok(/Brief incomplete: .*Site-to-site VPN/.test(await p.textContent('#warn')));
    await p.evaluate(() => window.SubnetPal.show('export'));
    assert.ok(/INCOMPLETE: .*WITHHELD/.test(await p.textContent('#notes-forti')));
  });
  await shot('things-to-review', '#warn');
  await p.evaluate(() => window.SubnetPal.show('prepare'));
  await test('Prepare shows the three brief sections; Settled resolves without duplicates', async () => {
    const box = p.locator('#prepbrief'); await box.waitFor();
    const t = await box.textContent();
    ['Confirmed client requirements', 'Assumptions requiring confirmation', 'Outstanding client questions'].forEach(h => assert.ok(t.indexOf(h) >= 0, h));
    const before = (await job()).brief.open.length;
    await p.click('#prepbrief [data-briefok="cl_vpnPeer"]');
    const c = await job(); assert.strictEqual(c.brief.open.length, before); assert.ok(c.brief.open.find(o => o.key === 'cl_vpnPeer').resolved);
    assert.ok(!(await p.textContent('#warn')).includes('VPN peer public IP'));
  });
  await shot('prepare-from-brief', '#prepbrief');
  await test('no page errors', async () => { assert.strictEqual(errs.length, 0, errs.join('; ')); });
  await browser.close(); srv.kill();
  console.log('\n' + passed + ' passed, ' + failed + ' failed'); process.exit(failed ? 1 : 0);
})();
