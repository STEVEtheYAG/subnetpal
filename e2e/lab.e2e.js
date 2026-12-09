// Browser tests for the Lab FortiOS mock (SIM-01). Needs Playwright: node e2e/lab.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), assert = require('assert');
const I = require('../intake.js'), C = require('../calc.js'), F = require('../format.js');
const PORT = 8732; let passed = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 4).join('\n       ')); } };
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  const lab = async () => { const pg = await browser.newPage(); await pg.goto(`http://localhost:${PORT}/lab/index.html`); await pg.waitForTimeout(700); return pg; };
  const run = (pg, lines) => pg.evaluate(ls => { const c = window.__fm.cli; c.open && c.open(); return ls.map(l => [l, String(c.run(l) || '')]); }, lines);
  const last = out => out[out.length - 1][1];
  const iface = ['config system interface', 'edit "T1"', 'set vdom root', 'set ip 10.5.5.1 255.255.255.0', 'set interface port5', 'set vlanid 55', 'next', 'end'];
  const dhcp = (a, z) => ['config system dhcp server', 'edit 77', 'set interface "T1"', 'config ip-range', 'edit 1', 'set start-ip ' + a, 'set end-ip ' + z, 'next', 'end', 'set netmask 255.255.255.0', 'next'];

  await test('SIM-01: an unknown field is refused, labelled as a Lab restriction, and not stored', async () => {
    const pg = await lab(); const o = await run(pg, ['config system interface', 'edit "T2"', 'set bogusfield 7']);
    assert.ok(/command parse error before 'bogusfield'/.test(last(o)) && /SubnetPal Lab\] .*Lab restriction/.test(last(o)));
    const s = await run(pg, ['set ip 10.6.6.1 255.255.255.0', 'set interface port5', 'set vlanid 56', 'next', 'end', 'show system interface T2']);
    assert.ok(!/bogusfield/.test(last(s)) && /vlanid 56/.test(last(s))); await pg.close();
  });
  await test('SIM-01: real fields still work (no false rejections of what SubnetPal writes)', async () => {
    const pg = await lab(); for (const key of ['accountancy', 'clinic']) {
      const c = I.demoClient(key); c.ifName = 'port5'; const p = I.toProject(c), r = C.plan(p);
      const cli = F.toFortiOSRaw(r, p, 'port5').split('\n').map(l => l.trim()).filter(l => l && l[0] !== '#');
      const out = await run(pg, cli);
      const hits = out.filter(x => /\[SubnetPal Lab\]/.test(x[1]) && x[0] !== 'config system sdwan'); assert.deepStrictEqual(hits.map(h => h[0]), [], key);
      // Stage 2 CI: any other failure counts too (first-paste "entry not found" after a delete is expected).
      const fails = out.filter(x => /Command fail/.test(x[1]) && !/^delete /.test(x[0])); assert.deepStrictEqual(fails.map(h => h[0] + ' => ' + h[1].split('\n')[0]), [], key);
    } await pg.close();
  });
  await test('FGT-01: a dual WAN build pastes into the Lab; SD-WAN is not simulated but kept as text, zone route and zone policies are accepted', async () => {
    const pg = await lab(); const c = I.demoClient('clinic'); c.ifName = 'port5'; c.intake.dualWan = true; const p = I.toProject(c), r = C.plan(p);
    const cli = F.toFortiOSRaw(r, p, 'port5').split('\n').map(l => l.trim()).filter(l => l && l[0] !== '#');
    const out = await run(pg, cli), sk = out.find(x => x[0] === 'config system sdwan');
    assert.ok(sk && /SD-WAN is not simulated/.test(sk[1]) && /Lab restriction/.test(sk[1]));
    assert.ok(/set sdwan-zone "virtual-wan-link"/.test(last(await run(pg, ['show router static 101']))));
    assert.ok(/config system sdwan\n    set status enable\n    config members/.test(last(await run(pg, ['show full-configuration']))), 'the sdwan block is kept for Bob');
    assert.ok(/set dstintf "virtual-wan-link"/.test(last(await run(pg, ['show firewall policy 1001']))) || /virtual-wan-link/.test(last(await run(pg, ['show firewall policy']))));
    await pg.close();
  });
  await test('VPN-01: the IKEv2 + EAP remote access snippet pastes into the Lab with no failures (Lab only: not a FortiGate test)', async () => {
    const pg = await lab(); const c = I.demoClient('accountancy'); c.ifName = 'port5'; const p = I.toProject(c), r = C.plan(p);
    const cli = (F.toFortiOSRaw(r, p, 'port5') + '\nconfig user group\nedit "RemoteStaff"\nnext\nend\n' + F.toRemoteFortiOSRaw(r, p, 'port5')).split('\n').map(l => l.trim()).filter(l => l && l[0] !== '#');
    const out = await run(pg, cli), fails = out.filter(x => /Command fail|\[SubnetPal Lab\]/.test(x[1]) && !/^delete /.test(x[0]));
    assert.deepStrictEqual(fails.map(x => x[0]), []);
    const ph1 = last(await run(pg, ['show vpn ipsec phase1-interface SP_VPN'])); assert.ok(/set ike-version 2/.test(ph1) && /set eap enable/.test(ph1) && !/xauthtype/.test(ph1), ph1);
    await pg.close();
  });
  await test('SIM-01: a DHCP range outside its interface subnet is refused and not stored', async () => {
    const pg = await lab(); await run(pg, iface); const o = await run(pg, dhcp('10.9.9.10', '10.9.9.20'));
    assert.ok(/outside 10\.5\.5\.0\/24/.test(last(o)) && /not confirmed against a real FortiGate/.test(last(o)));
    await run(pg, ['end']); assert.ok(/entry not found/.test(last(await run(pg, ['show system dhcp server 77'])))); await pg.close();
  });
  await test('SIM-01: a DHCP range whose start is above its end is refused', async () => {
    const pg = await lab(); await run(pg, iface); assert.ok(/start-ip 10\.5\.5\.50 is greater than end-ip 10\.5\.5\.20/.test(last(await run(pg, dhcp('10.5.5.50', '10.5.5.20'))))); await pg.close();
  });
  await test('SIM-01: a DHCP range inside the subnet is accepted', async () => {
    const pg = await lab(); await run(pg, iface); assert.strictEqual(last(await run(pg, dhcp('10.5.5.10', '10.5.5.20'))), ''); await run(pg, ['end']);
    assert.ok(/start-ip 10\.5\.5\.10/.test(last(await run(pg, ['show system dhcp server 77'])))); await pg.close();
  });
  await test('SIM-01: ping answers only for the box\'s own address; everything else says "not simulated", never a fake reply', async () => {
    const pg = await lab(); await run(pg, iface); await run(pg, ['config system interface', 'edit "T1"', 'next', 'end']);
    const self = last(await run(pg, ['execute ping 10.5.5.1'])), other = last(await run(pg, ['execute ping 8.8.8.8']));
    assert.ok(/64 bytes from 10\.5\.5\.1/.test(self)); assert.ok(/not simulated/.test(other) && !/bytes from|packets received/.test(other)); await pg.close();
  });
  await browser.close(); srv.kill();
  console.log('\n' + passed + ' passed, ' + failed + ' failed'); process.exit(failed ? 1 : 0);
})();
