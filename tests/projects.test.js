// End-to-end project workflows (Stage 2 CI). Plain Node, no browser: node tests/projects.test.js
// Six projects (incl. one IPv4-only) go through plan -> CLI -> Bob -> handover -> independent policy matrix -> save/reload/modify/backup/restore,
// plus cross-module dependency checks and seeded random intakes (SEED=n to replay; the seed is printed on failure).
'use strict';
const assert = require('assert');
const path = require('path');
const R = p => require(path.join(__dirname, '..', p));
const C = R('calc.js'), C6 = R('calc6.js'), I = R('intake.js'), F = R('format.js'), Store = R('store.js'), Bob = R('bobcheck.js'), Routes = R('routes.js'), St = R('status.js'), K = R('contract.js');
const { policies, addrs, verdict } = require('./lib/matrix.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).split('\n').slice(0, 5).join('\n       ')); }
}
const SEED = Number(process.env.SEED) || 20261207;
const rngFor = seed => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
const fakeStorage = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

const PROJECTS = {
  'small office (staff + guest + mgmt)': () => I.sampleClient('Office 20 staff + guest'),
  'clinic (restricted devices, dual WAN / SD-WAN)': () => I.demoClient('clinic'),
  'growing org with existing ranges': () => { const c = I.newClient('Growco'); c.site = 'HQ'; c.intake.expansion = 'big'; c.intake.existing = '10.20.0.0/16\n10.21.0.0/16\n192.168.1.0/24'; Object.assign(c.intake.counts, { staff: 120, servers: 6, guest: 40, voice: 120, printers: 8 }); Object.assign(c.intake.req, { servers: true, guest: true, voice: true, printers: true }); return I.applyIntake(c); },
  'multi-site + remote access': () => { const c = I.demoClient('accountancy'); c.intake.siteVpn = true; c.intake.remote = { on: true, count: 20, reach: null }; c.intake.existing = '10.20.0.0/16\n192.168.1.0/24'; return I.applyIntake(c); },
  'dual-stack IPv4 + IPv6': () => { const c = I.demoClient('accountancy'); c.v6 = { enabled: true, prefix: C6.generateUla(() => 0.42) }; return I.applyIntake(c); },
  'IPv4-only (IPv6 switched off)': () => { const c = I.demoClient('accountancy'); c.v6 = { enabled: false, prefix: '' }; return I.applyIntake(c); },
};
const build = make => { const c = make(); I.migrate(c); I.applyIntake(c); c.ifName = 'port5'; const p = I.toProject(c), r = C.plan(p); if (r.ok && c.v6 && c.v6.enabled) C6.annotate(r, c.v6); return { c, p, r }; };
const ifOf = (cli, a) => { const m = cli.match(new RegExp('edit "([^"]+)"\\n(?:(?!    next)[\\s\\S])*?set ip ' + a.gateway.replace(/\./g, '\\.') + ' ')); return m && m[1]; };
const host = a => C.intToIp(C.ipToInt(a.network) + 10);

console.log('Project workflows');
Object.keys(PROJECTS).forEach(name => {
  test(name + ': plan, CLI, Bob, handover, policy matrix, persistence', () => {
    const { c, p, r } = build(PROJECTS[name]);
    assert.ok(r.ok, 'plan: ' + (r.errors && r.errors[0] && r.errors[0].msg));
    const raw = F.toFortiOSRaw(r, p, 'port5'), cli = F.toFortiOS(r, p, 'port5');
    assert.ok(cli.split('\n').length > 20 && !/undefined|NaN|\[object/.test(raw.replace(/set role undefined/g, '')), 'CLI looks broken');
    const v6 = /config ipv6|srcaddr6/.test(raw);
    if (c.v6 && c.v6.enabled) assert.ok(v6, 'dual-stack has IPv6 lines'); else assert.ok(!v6, 'IPv4-only must have no IPv6 lines');
    const bob = Bob.check(raw, 'all');
    assert.strictEqual(bob.counts.High, 0, 'Bob High: ' + bob.findings.filter(f => f.sev === 'High').map(f => f.title).join('; '));
    assert.ok(F.toHandoverDoc(r, p).length > 200);
    if (c.intake.remote && c.intake.remote.on) assert.ok(/set ike-version 2/.test(F.toRemoteFortiOSRaw(r, p, 'port5')));
    // independent matrix: guest never reaches staff; guest reaches the internet over HTTPS
    const g = r.allocations.find(a => /guest/i.test(a.name)), s = r.allocations.find(a => /staff/i.test(a.name));
    if (g && s) {
      const P = policies(raw), A = addrs(raw), inet = Routes.inetIf(p);
      assert.ok(!/^accept/.test(verdict(P, A, ifOf(raw, g), ifOf(raw, s), host(g), host(s), 'HTTPS')), 'guest -> staff must not be accepted');
      assert.ok(/^accept/.test(verdict(P, A, ifOf(raw, g), inet, host(g), '8.8.8.8', 'HTTPS')), 'guest -> internet HTTPS via ' + inet);
    }
    // save, reload, modify, backup, restore
    const st = fakeStorage(), s1 = Store.open(st, { migrate: I.migrate }); s1.data.clients[c.id] = c; s1.data.current = c.id; assert.ok(s1.save().ok);
    const s2 = Store.open(st, { migrate: I.migrate }), c2 = s2.data.clients[c.id];
    assert.strictEqual(JSON.stringify(c2), JSON.stringify(c), 'reload identical');
    const bk = s2.backup(); c2.intake.counts.staff = Number(c2.intake.counts.staff || 0) + 40; I.applyIntake(c2); assert.ok(s2.save().ok && C.plan(I.toProject(c2)).ok);
    const s3 = Store.open(fakeStorage(), { migrate: I.migrate }); assert.ok(s3.restoreBackup(bk).ok);
    const c3 = s3.data.clients[c.id]; assert.strictEqual(C.plan(I.toProject(c3)).allocations.map(a => a.cidr).join(), r.allocations.map(a => a.cidr).join(), 'restore replans the same');
  });
});

console.log('\nCross-module dependencies');
test('turning on dual WAN marks every internet policy and the VPN as changed since added', () => {
  const one = build(() => I.demoClient('accountancy')), c2 = JSON.parse(JSON.stringify(one.c)); c2.intake.dualWan = true;
  const p2 = I.toProject(c2), r2 = C.plan(p2), a = St.prints(one.r, one.p), b = St.prints(r2, p2);
  const pols = Object.keys(a).filter(k => /^p:/.test(k)); assert.ok(pols.length);
  // every internet policy must change (its dstintf becomes the SD-WAN zone). Internal ones may change too: port2 becomes a WAN port, so LAN ports can shift.
  pols.filter(k => / to internet$/.test(k)).forEach(k => assert.notStrictEqual(a[k], b[k], k));
  assert.notStrictEqual(a.vpn, b.vpn);
});
test('a brief conflict left open shows up as a blocker for the CLI notes; settling it clears it', () => {
  const r = K.extract('We have 12 staff. Single internet line. We have dual WAN with a 4G backup.'), rv = K.review(r.fields, r.missing);
  const brief = { open: rv.open }; assert.deepStrictEqual(K.blockers(brief).map(o => o.area), ['WAN']);
  brief.open.forEach(o => { o.resolved = 'x'; }); assert.deepStrictEqual(K.blockers(brief), []);
});

console.log('\nSecurity');
test('hostile names and notes cannot break out of the generated CLI', () => {
  const { r, p } = build(() => { const c = I.demoClient('accountancy'); c.name = 'Evil"\nexecute factoryreset'; c.networks.forEach((n, i) => { if (i === 0) n.name = 'Bad"\nconfig system admin'; }); c.planEdited = true; return c; });
  const raw = F.toFortiOSRaw(r, p, 'port5');
  assert.ok(!/^\s*execute factoryreset/m.test(raw) && !/^\s*config system admin\s*$/m.test(raw.replace(/config system admin\n    edit "admin"/g, '')), 'injected line reached the CLI');
});

console.log('\nSeeded random intakes (seed ' + SEED + ')');
test('200 random intakes plan without overlap, inside the parent, and produce a CLI Bob finds no High in', () => {
  const rnd = rngFor(SEED), n = k => Math.floor(rnd() * k);
  for (let i = 0; i < 200; i++) {
    const c = I.newClient('R' + i), cnt = c.intake.counts, req = c.intake.req;
    cnt.staff = 1 + n(300); ['guest', 'voice', 'printers', 'cameras', 'servers', 'iot', 'pos'].forEach(k => { if (rnd() < 0.5) { req[k] = true; cnt[k] = 1 + n(80); } });
    c.intake.dualWan = rnd() < 0.3; if (rnd() < 0.3) c.intake.remote = { on: true, count: 1 + n(50), reach: null };
    if (rnd() < 0.5) c.v6 = { enabled: false, prefix: '' };
    I.applyIntake(c); c.ifName = 'port5';
    const p = I.toProject(c), r = C.plan(p), ctx = 'seed ' + SEED + ' case ' + i + ' ' + JSON.stringify({ cnt, dual: c.intake.dualWan });
    assert.ok(r.ok, ctx + ' plan: ' + (r.errors && r.errors[0] && r.errors[0].msg));
    const al = r.allocations.slice().sort((a, b) => C.ipToInt(a.network) - C.ipToInt(b.network));
    al.forEach((a, k) => {
      const s = C.ipToInt(a.network), e = s + Math.pow(2, 32 - a.prefix) - 1, ps = C.parseCidr(r.parent.cidr);
      assert.ok(s >= ps.start && e <= ps.end, ctx + ' outside parent ' + a.cidr);
      if (k) { const b = al[k - 1], be = C.ipToInt(b.network) + Math.pow(2, 32 - b.prefix) - 1; assert.ok(s > be, ctx + ' overlap ' + b.cidr + ' ' + a.cidr); }
    });
    if (i % 10 === 0) { const bob = Bob.check(F.toFortiOSRaw(r, p, 'port5'), 'all'); assert.strictEqual(bob.counts.High, 0, ctx + ' Bob High: ' + bob.findings.filter(f => f.sev === 'High').map(f => f.title).join('; ')); }
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) console.log('Replay with SEED=' + SEED);
process.exit(failed ? 1 : 0);
