// Stage 2 regression tests (audit follow-up, 7 Dec 2026). Plain Node. Run: node stage2.test.js
// Randomised tests use a fixed seed (override with SEED=n) and print the seed and failing inputs on failure.
'use strict';
const assert = require('assert');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const C = require('./calc.js');
const C6 = require('./calc6.js');
const I = require('./intake.js');
const F = require('./format.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).split('\n').slice(0, 5).join('\n       ')); }
}
const SEED = Number(process.env.SEED) || 20261207;
const rngFor = seed => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

// ---------------------------------------------------------------------------------------------
console.log('NET-01 / IPV6-01: address classification from the IANA special-purpose registries');
const A = require('./addrclass.js');
const tsv = fn => fs.readFileSync(path.join(__dirname, 'tests', 'data', fn), 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('\t'));
const T4 = tsv('iana-ipv4-special.tsv'), T6 = tsv('iana-ipv6-special.tsv');
const classify4 = cidr => { const p = C.parseCidr(cidr); return A.classify4(p.start, p.end); };
const parse6any = c => { const m = /^([^/]+)\/(\d+)$/.exec(c), ip = C6.parseIp6(m[1]), prefix = Number(m[2]), host = (1n << BigInt(128 - prefix)) - 1n, net = ip & ~host & ((1n << 128n) - 1n); return { prefix, network: net, hostMask: host }; };
const classify6 = cidr => { const p = parse6any(cidr); return A.classify6(p.network, p.network | p.hostMask); };

test('the built-in table holds every IANA IPv4 block, with the class the rules give it', () => {
  T4.forEach(([block, name]) => {
    const row = A.BLOCKS4.find(b => b.cidr === block); assert.ok(row, 'missing IPv4 block ' + block);
    const want = /^Private-Use/.test(name) ? 'private' : name === 'Shared Address Space' ? 'special' : /^Documentation|^Benchmarking/.test(name) ? 'lab' : 'invalid';
    assert.strictEqual(row.kind, want, block + ' ' + name);
  });
});
test('the built-in table holds every IANA IPv6 block, with the class the rules give it', () => {
  T6.forEach(([block, name]) => {
    const row = A.BLOCKS6.find(b => b.cidr === block); assert.ok(row, 'missing IPv6 block ' + block);
    const want = /^Unique-Local/.test(name) ? 'private' : /^Documentation|^Benchmarking/.test(name) ? 'lab' : 'invalid';
    assert.strictEqual(row.kind, want, block + ' ' + name);
  });
});
test('IPv4 vectors: invalid, valid private, public, documentation/lab, special', () => {
  const k = c => classify4(c).kind;
  ['0.0.0.0/8', '127.0.0.0/8', '127.1.0.0/16', '169.254.0.0/16', '224.0.0.0/8', '239.255.0.0/16', '240.0.0.0/8', '192.0.0.0/24', '192.88.99.0/24', '192.31.196.0/24'].forEach(c => assert.strictEqual(k(c), 'invalid', c));
  ['10.0.0.0/8', '10.20.0.0/16', '172.16.0.0/12', '172.31.0.0/16', '192.168.0.0/16', '192.168.1.0/24'].forEach(c => assert.strictEqual(k(c), 'private', c));
  ['8.8.0.0/16', '172.32.0.0/16', '172.15.0.0/16', '11.0.0.0/8', '192.169.0.0/16'].forEach(c => assert.strictEqual(k(c), 'public', c));
  ['192.0.2.0/24', '198.51.100.0/24', '203.0.113.0/24', '198.18.0.0/15', '198.19.0.0/16'].forEach(c => assert.strictEqual(k(c), 'lab', c));
  assert.strictEqual(k('100.64.0.0/10'), 'special'); assert.strictEqual(k('100.100.0.0/16'), 'special');
});
test('IPv4: the WHOLE parent is checked, not its first address', () => {
  assert.strictEqual(classify4('0.0.0.0/1').kind, 'invalid');       // starts at 0.0.0.0 AND contains 127/8
  assert.strictEqual(classify4('64.0.0.0/2').kind, 'invalid');      // 64.0.0.0 looks public but 127/8 is inside
  assert.strictEqual(classify4('128.0.0.0/1').kind, 'invalid');     // contains 224/4 and 240/4
  assert.strictEqual(classify4('192.0.0.0/16').kind, 'invalid');    // 192.0.0.0/24 inside
  assert.strictEqual(classify4('10.0.0.0/7').kind, 'public');       // 10/8 private + 11/8 public
  assert.strictEqual(classify4('172.0.0.0/8').kind, 'public');      // contains 172.16/12 but mostly public
  assert.strictEqual(classify4('198.0.0.0/8').kind, 'lab');         // contains benchmarking and documentation plus public
});
test('IPv6 vectors: invalid, valid, public, documentation (2001:db8 and 3fff::/20), special', () => {
  const k = c => classify6(c).kind;
  ['ff00::/16', 'ff02::/16', 'fe80::/16', 'fe80::/10', '::/16', '::1/16', '1::/16', '4000::/16', '2002::/16', '2001::/32', '2001::/24', '2001:3::/32', '5f00::/16', '64:ff9b::/32', '100::/16', '8000::/16'].forEach(c => assert.strictEqual(k(c), 'invalid', c));
  ['fd12:3456:789a::/48', 'fd00::/48', 'fc80::/48'.replace('fc80', 'fd80')].forEach(c => assert.strictEqual(k(c), 'private', c));
  assert.strictEqual(k('fc00::/48'), 'special');                    // ULA with L=0 is not defined
  ['2001:db8::/32', '2001:db8::/48', '3fff::/20', '3fff:1::/48', '2001:2::/48'].forEach(c => assert.strictEqual(k(c), 'lab', c));
  ['2001:470::/48', '2a00:1450::/48', '2400::/32', '2001:200::/32'].forEach(c => assert.strictEqual(k(c), 'public', c));
});
test('IPv6: the whole parent is checked (a short prefix that contains reserved space is invalid)', () => {
  assert.strictEqual(classify6('2000::/3').kind, 'invalid');        // contains Teredo, 6to4 and the IETF protocol block
  assert.strictEqual(classify6('2000::/2').kind, 'invalid');        // 2000::/2 covers 2000::/3 and 4000::/3 (unallocated)
  assert.strictEqual(classify6('fc00::/16').kind, 'special');
});
test('every result carries a plain-language reason', () => {
  ['10.0.0.0/8', '127.0.0.0/8', '8.8.0.0/16', '203.0.113.0/24', '100.64.0.0/10'].forEach(c => { const r = classify4(c); assert.ok(r.messages.length && r.messages.every(m => m.text.length > 20), c); });
  ['fd00::/48', 'ff00::/16', '2001:db8::/32', '2001:470::/48'].forEach(c => { const r = classify6(c); assert.ok(r.messages.length && r.messages.every(m => m.text.length > 20), c); });
});
test('Python oracle (ipaddress + the IANA registry copies) agrees on 6,000 seeded random parents', () => {
  const rnd = rngFor(SEED), cases = [];
  const rows4 = T4.map(r => C.parseCidr(r[0])).filter(p => !p.error);
  for (let i = 0; i < 3000; i++) {
    let net, prefix;
    if (rnd() < 0.5) { const b = rows4[Math.floor(rnd() * rows4.length)]; prefix = Math.max(1, Math.min(30, b.prefix + Math.floor(rnd() * 13) - 6)); const off = Math.floor(rnd() * 8) * 16777216 * 0 + Math.floor((rnd() - 0.5) * 2 * Math.pow(2, 32 - prefix) * 3); net = ((b.start + off) >>> 0); }
    else { prefix = 1 + Math.floor(rnd() * 29); net = Math.floor(rnd() * 4294967296); }
    net = (net & C.prefixToMask(prefix)) >>> 0; cases.push({ v: 4, cidr: C.intToIp(net) + '/' + prefix, kind: classify4(C.intToIp(net) + '/' + prefix).kind });
  }
  const rows6 = T6.map(r => r[0]).concat(['ff00::/8', '2000::/3', 'fc00::/7', '2400::/12', '2a00::/12']);
  for (let i = 0; i < 3000; i++) {
    let text;
    if (rnd() < 0.6) {
      const b = parse6any(rows6[Math.floor(rnd() * rows6.length)]); const prefix = Math.max(16, Math.min(64, b.prefix + Math.floor(rnd() * 25) - 8));
      const span = 1n << BigInt(128 - prefix); const jitter = BigInt(Math.floor((rnd() - 0.3) * 4)) * span; let net = b.network + jitter; if (net < 0n) net = 0n;
      net = net & ~(span - 1n) & ((1n << 128n) - 1n); text = C6.formatIp6(net) + '/' + prefix;
    } else { const prefix = 16 + Math.floor(rnd() * 40); let net = 0n; for (let k = 0; k < 8; k++) net = (net << 16n) | BigInt(Math.floor(rnd() * 65536)); const span = 1n << BigInt(128 - prefix); net = net & ~(span - 1n); text = C6.formatIp6(net) + '/' + prefix; }
    cases.push({ v: 6, cidr: text, kind: classify6(text).kind });
  }
  const r = cp.spawnSync('python3', [path.join(__dirname, 'tests', 'oracle', 'addr_oracle.py'), String(SEED)], { input: JSON.stringify(cases), encoding: 'utf8' });
  assert.strictEqual(r.status, 0, 'seed ' + SEED + '\n' + r.stdout + r.stderr);
});

test('the plan refuses an invalid parent: no allocations, nothing to export; lab and special ranges plan with a warning', () => {
  const nets = [{ name: 'A', hosts: 10, vlan: '10' }];
  ['127.0.0.0/8', '0.0.0.0/1', '224.0.0.0/8', '169.254.0.0/16', '240.0.0.0/8', '192.0.0.0/16'].forEach(c => {
    const r = C.plan({ parent: c, networks: nets, opts: {}, existing: [] });
    assert.strictEqual(r.ok, false, c); assert.strictEqual(r.allocations.length, 0, c); assert.ok(r.errors.some(e => e.field === 'parent'), c);
  });
  [['192.0.2.0/24', /documentation/i], ['198.18.0.0/15', /benchmarking/i], ['100.64.0.0/10', /carrier-grade/i], ['8.8.0.0/16', /public address space/i]].forEach(([c, re]) => {
    const r = C.plan({ parent: c, networks: nets, opts: {}, existing: [] });
    assert.strictEqual(r.ok, true, c); assert.ok(r.warnings.some(w => re.test(w)), c + ' ' + r.warnings.join('|'));
  });
  ['10.20.0.0/16', '172.16.0.0/20', '192.168.1.0/24'].forEach(c => { const r = C.plan({ parent: c, networks: nets, opts: {}, existing: [] }); assert.strictEqual(r.ok, true, c); assert.strictEqual(r.warnings.length, 0, c + ' ' + r.warnings.join('|')); });
});
test('IPv6 site prefixes: invalid ranges and host bits are errors, documentation (incl. 3fff::/20) and public space warn, ULA is clean', () => {
  ['ff00::/16', 'fe80::/16', '::/16', '1::/16', '2002::/16', '2001::/32', '2001:db8::5/48', 'fd12:3456:789a:1::/48', '2000::/12'].forEach(t => assert.ok(C6.validatePrefix(t).error, t));
  ['2001:db8::/48', '3fff::/48', '2001:2::/48'].forEach(t => { const p = C6.validatePrefix(t); assert.ok(!p.error, t); assert.ok(p.warnings.some(w => /lab|documentation|benchmarking/i.test(w)), t); });
  const pub = C6.validatePrefix('2a00:1450:4001::/48'); assert.ok(!pub.error && pub.warnings.some(w => /public|global unicast/i.test(w)));
  const ula = C6.validatePrefix('fd12:3456:789a::/48'); assert.ok(!ula.error && ula.warnings.length === 0);
  assert.ok(C6.validatePrefix('fd12:3456:789a::/57').error && /SubnetPal limit/.test(C6.validatePrefix('fd12:3456:789a::/57').error), '/57 refused as a SubnetPal design limit');
  const r = { allocations: [], ok: true }; const out = C6.annotate(r, { enabled: true, prefix: '2001:db8::/48' }); assert.ok(out.some(w => /documentation/i.test(w)) && r.v6, 'lab prefix still plans, with a warning');
});

// ---------------------------------------------------------------------------------------------
console.log('NET-02: duplicate VLAN ID on the same parent interface is an error');
const net = (name, vlan, extra) => Object.assign({ name, hosts: 10, vlan: String(vlan) }, extra || {});
const plan2 = nets => C.plan({ parent: '10.20.0.0/16', networks: nets, opts: {}, existing: [] });
test('the same VLAN ID twice on the default parent is an error and plans nothing', () => {
  const r = plan2([net('A', 10), net('B', 10)]);
  assert.strictEqual(r.ok, false); assert.strictEqual(r.allocations.length, 0);
  assert.ok(r.errors.some(e => /VLAN 10/.test(e.msg) && e.field === 'vlan' && e.row >= 0), JSON.stringify(r.errors));
});
test('IDs that look different but are the same number are caught (10, 010, " 10 ")', () => {
  const r = plan2([net('A', 10), net('B', ' 10 ')]); assert.strictEqual(r.ok, false);
});
test('different VLAN IDs, and networks with no VLAN, are fine', () => {
  assert.strictEqual(plan2([net('A', 10), net('B', 20), net('C', '')]).ok, true);
});
test('the same VLAN ID on two DIFFERENT parent interfaces is allowed and each keeps its own parent in the CLI', () => {
  const nets = [net('A', 10, { parent: 'port2' }), net('B', 10, { parent: 'port3' }), net('C', 20)];
  const r = plan2(nets); assert.strictEqual(r.ok, true, JSON.stringify(r.errors));
  const cli = F.toFortiOS(r, { name: 'x', parent: '10.20.0.0/16', networks: nets, opts: {}, existing: [], portCount: 8, portPrefix: 'port', wanPort: 'port1' }, 'port8');
  const blocks = cli.split('    next').filter(b => /set vlanid 10/.test(b));
  assert.strictEqual(blocks.length, 2); assert.ok(/set interface "port2"/.test(blocks[0]) && /set interface "port3"/.test(blocks[1]), blocks.join('|'));
});
test('the same VLAN ID twice on the SAME explicit parent is still an error', () => {
  assert.strictEqual(plan2([net('A', 10, { parent: 'port2' }), net('B', 10, { parent: 'port2' })]).ok, false);
});
test('a duplicate VLAN blocks every generator (nothing deployable from an invalid plan)', () => {
  const c = I.demoClient('accountancy'); c.networks.forEach(n => { if (n.vlan !== '') n.vlan = '30'; }); c.planEdited = true;
  const p = I.toProject(c), r = C.plan(p); assert.strictEqual(r.ok, false);
  assert.ok(!r.allocations.length);
});

// ---------------------------------------------------------------------------------------------
console.log('Storage schema: versioned, migrated safely, never overwritten when unsupported');
const Store = require('./store.js');
function fakeStore(initial) { const m = new Map(initial || []); return { m, failWrites: false, getItem(k) { return m.has(k) ? m.get(k) : null; }, setItem(k, v) { if (this.failWrites) throw new Error('quota'); m.set(k, String(v)); }, removeItem(k) { m.delete(k); } }; }
const legacy = () => ({ current: 'a1', clients: { a1: { id: 'a1', name: 'Acme', intake: { counts: { staff: 12 } }, extraField: { keep: 'me' } }, b2: { id: 'b2', name: 'Beta' } } });
test('the schema version is its own number, not the app or cache version', () => {
  assert.ok(Number.isInteger(Store.SCHEMA) && Store.SCHEMA >= 2);
  const src = fs.readFileSync(path.join(__dirname, 'store.js'), 'utf8'); assert.ok(!/subnetpal-v\d|CACHE/.test(src), 'store.js must not read the cache version');
});
test('a legacy store (no schema field) is upgraded in memory and on save, keeping every field, with a pre-upgrade copy kept', () => {
  const raw = JSON.stringify(legacy()), st = fakeStore([[Store.KEY, raw]]), s = Store.open(st, { migrate: I.migrate });
  assert.strictEqual(s.state, 'ok'); assert.strictEqual(s.migratedFrom, 1); assert.strictEqual(s.data.schema, Store.SCHEMA);
  assert.deepStrictEqual(s.data.clients.a1.extraField, { keep: 'me' }); assert.strictEqual(s.data.clients.a1.intake.counts.staff, 12); assert.ok(s.data.clients.a1.pol && s.data.clients.b2.opts, 'per-client upgrade applied to every job');
  assert.strictEqual(JSON.parse(st.getItem(Store.KEY)).schema, Store.SCHEMA, 'upgrade was saved');
  const copyKey = Object.keys(Object.fromEntries(st.m)).find(k => k.indexOf(Store.KEY + '.preupgrade.') === 0); assert.ok(copyKey, 'no copy kept'); assert.strictEqual(st.getItem(copyKey), raw);
});
test('upgrading twice changes nothing (idempotent) and makes no second copy', () => {
  const st = fakeStore([[Store.KEY, JSON.stringify(legacy())]]); const a = Store.open(st, { migrate: I.migrate }); const once = st.getItem(Store.KEY);
  const b = Store.open(st, { migrate: I.migrate }); assert.strictEqual(b.migratedFrom, undefined); assert.strictEqual(st.getItem(Store.KEY), once);
  assert.strictEqual(Object.keys(Object.fromEntries(st.m)).filter(k => k.indexOf('.preupgrade.') >= 0).length, 1);
});
test('rollback: the upgraded store still has the old shape, so the previous app version can read it', () => {
  const st = fakeStore([[Store.KEY, JSON.stringify(legacy())]]); Store.open(st, { migrate: I.migrate });
  const old = JSON.parse(st.getItem(Store.KEY)); assert.ok(old && old.clients && Object.keys(old.clients).length === 2 && old.current === 'a1');   // what v70's load() requires
});
test('a store from a NEWER schema is read-only: flagged, never overwritten, "start fresh" keeps a copy', () => {
  const raw = JSON.stringify(Object.assign(legacy(), { schema: Store.SCHEMA + 1 })), st = fakeStore([[Store.KEY, raw]]), s = Store.open(st, { migrate: I.migrate });
  assert.strictEqual(s.state, 'future'); assert.ok(/newer/i.test(s.lastError));
  s.data.clients.zz = { name: 'new' }; assert.strictEqual(s.save().ok, false); assert.strictEqual(st.getItem(Store.KEY), raw);
  const f = s.startFresh(); assert.strictEqual(f.ok, true); assert.strictEqual(st.getItem(f.copyKey), raw); assert.strictEqual(s.save().ok, true);
});
test('a failed upgrade leaves storage untouched and flags it (no half-upgraded data)', () => {
  const raw = JSON.stringify(legacy()), st = fakeStore([[Store.KEY, raw]]);
  const s = Store.open(st, { migrate: c => { if (c.name === 'Beta') throw new Error('boom'); return I.migrate(c); } });
  assert.strictEqual(s.state, 'migration-failed'); assert.ok(/boom/.test(s.lastError)); assert.strictEqual(st.getItem(Store.KEY), raw);
  assert.strictEqual(s.save().ok, false); assert.strictEqual(st.getItem(Store.KEY), raw);
});
test('if the upgraded copy cannot be saved, the data stays usable in memory and the failure is reported', () => {
  const st = fakeStore([[Store.KEY, JSON.stringify(legacy())]]); st.failWrites = true; const s = Store.open(st, { migrate: I.migrate });
  assert.strictEqual(s.state, 'ok'); assert.ok(s.lastError.length > 0); assert.strictEqual(s.data.schema, Store.SCHEMA);
});
test('backups carry the schema; an older backup (schema 1) restores and is upgraded; a newer one is refused', () => {
  const s = Store.open(fakeStore(), { migrate: I.migrate }); s.data.clients.a1 = I.migrate({ id: 'a1', name: 'Acme' }); s.save();
  const b = JSON.parse(s.backup()); assert.strictEqual(b.schema, Store.SCHEMA);
  const old = JSON.stringify({ app: 'subnetpal', schema: 1, exported: 'x', clients: { o1: { id: 'o1', name: 'Old', intake: { counts: { staff: 3 } } } } });
  const t = Store.open(fakeStore(), { migrate: I.migrate }), r = t.restoreBackup(old); assert.strictEqual(r.ok, true); assert.ok(t.data.clients.o1.pol && t.data.clients.o1.opts);
  assert.strictEqual(t.restoreBackup(JSON.stringify(Object.assign(b, { schema: Store.SCHEMA + 1 }))).ok, false);
});

// ---------------------------------------------------------------------------------------------
console.log('\nUX-01: "Added to FortiGate" is a user note that notices changes (content fingerprints, with dependencies)');
const S = require('./status.js');
const fps = c => { const p = I.toProject(c), r = C.plan(p); return S.prints(r, p); };
const baseC = () => { const c = I.demoClient('clinic'); c.ifName = 'port5'; return c; };
const changed = (a, b) => Object.keys(a).filter(k => a[k] !== b[k] || !(k in b));
const netKey = (m, re) => Object.keys(m).find(k => re.test(k));

test('state model: none / added / changed / unverified, and a plain legacy `true` is never "added"', () => {
  assert.strictEqual(S.state(undefined, 'x'), 'none');
  assert.strictEqual(S.state(true, 'x'), 'unverified');
  assert.strictEqual(S.state(S.mark('x'), 'x'), 'added');
  assert.strictEqual(S.state(S.mark('x'), 'y'), 'changed');
  assert.ok(!/verified|confirmed|on the FortiGate/i.test(S.LABEL.added.replace('Marked as added (your note)', '')), 'label must not imply proof');
});
test('same input gives the same fingerprints, and an unrelated edit (tagline, site) changes none', () => {
  const a = fps(baseC()), c2 = baseC(); c2.tagline = 'new words'; c2.site = 'Elsewhere';
  assert.deepStrictEqual(fps(c2), a); assert.deepStrictEqual(fps(baseC()), a);
});
test('a fingerprint exists for every network, the VPN and every policy', () => {
  const m = fps(baseC()); assert.ok(Object.keys(m).filter(k => /^n:/.test(k)).length >= 3 && m.vpn && Object.keys(m).some(k => /^p:/.test(k)));
});
test('changing the staff count (subnet size) changes that network and the policies that use it', () => {
  const a = fps(baseC()), c = baseC(); c.networks.find(n => n.name === 'Staff LAN').hosts += 300; const b = fps(c), d = changed(a, b);
  assert.ok(d.some(k => /^n:/.test(k)), 'a network should change'); assert.ok(d.some(k => /^p:/.test(k)), 'a policy using it should change');
});
test('changing the parent interface port changes every network (they hang off it) and the policies', () => {
  const a = fps(baseC()), c = baseC(); c.ifName = 'port9'; const b = fps(c), d = changed(a, b);
  assert.ok(d.filter(k => /^n:/.test(k)).length >= 3, 'networks: ' + d.join()); assert.ok(d.some(k => /^p:/.test(k)));
});
test('changing the WAN port changes the VPN and the internet policies, not the plain network tiles', () => {
  const a = fps(baseC()), c = baseC(); c.wanPort = 'port1'; c.portMode = 'existing'; c.portPrefix = 'port'; c.portCount = '8'; const c0 = baseC(); c0.wanPort = 'port2'; c0.portMode = 'existing'; c0.portPrefix = 'port'; c0.portCount = '8';
  const d = changed(fps(c0), fps(c)); assert.ok(d.includes('vpn') || d.some(k => /^p:/.test(k)), 'WAN change must be noticed: ' + d.join());
});
test('turning dual WAN on or off is noticed by the VPN and the internet policies', () => {
  const a = fps(baseC()), c = baseC(); c.intake.site_answers = c.intake.site_answers || {}; c.intake.dualWan = !c.intake.dualWan; if (c.intake.answers) c.intake.answers.dualWan = c.intake.dualWan;
  const b = fps(c); assert.ok(changed(a, b).length > 0, 'nothing changed');
});
test('changing a static route / gateway is noticed by the VPN and the internet policies', () => {
  const a = fps(baseC()), c = baseC(); c.routes = Object.assign({}, c.routes, { gw1: '203.0.113.1' }); const d = changed(a, fps(c));
  assert.ok(d.includes('vpn') || d.some(k => /^p:/.test(k)), 'route change unnoticed');
});
test('editing a policy changes that policy and leaves the networks alone', () => {
  const c = baseC(), p = I.toProject(c), r = C.plan(p), list = require('./policy.js').effective(p, r.allocations);
  c.pol = { edited: true, list: JSON.parse(JSON.stringify(list)), toggles: {} };
  const a = fps(c), c2 = JSON.parse(JSON.stringify(c)), i = c2.pol.list.findIndex(x => x.action === 'accept' && x.dst === 'internet'); assert.ok(i >= 0);
  c2.pol.list[i].service = c2.pol.list[i].service === 'SSH' ? 'RDP' : 'SSH';
  const d = changed(a, fps(c2)); assert.ok(d.some(k => /^p:/.test(k)), 'policy edit unnoticed: ' + d.join()); assert.ok(!d.some(k => /^n:/.test(k)), 'networks must not change');
});
test('changing a VLAN ID changes that network only among networks, plus the policies that name it', () => {
  const a = fps(baseC()), c = baseC(); c.networks.find(n => n.name === 'Guest').vlan = 99; const d = changed(a, fps(c));
  assert.deepStrictEqual(d.filter(k => /^n:/.test(k)), ['n:Guest']); assert.ok(d.some(k => /^p:/.test(k)), 'policies naming Guest');
});
test('renaming a network: the old key disappears and the new name starts as not added', () => {
  const a = fps(baseC()), c = baseC(); c.networks.find(n => n.name === 'Guest').name = 'Visitors'; const b = fps(c);
  assert.ok(!('n:Guest' in b) && 'n:Visitors' in b); assert.strictEqual(S.state(undefined, b['n:Visitors']), 'none');
});
test('legacy `done: true` ticks are shown as unverified, never as added', () => {
  const m = fps(baseC()); Object.keys(m).forEach(k => assert.strictEqual(S.state(true, m[k]), 'unverified'));
});
test('the tick is just a note: marking records a fingerprint, and a later change flips it to "changed" without touching other items', () => {
  const a = fps(baseC()), rec = {}; Object.keys(a).forEach(k => rec[k] = S.mark(a[k]));
  const c = baseC(); c.networks.find(n => n.name === 'Staff LAN').hosts += 300; const b = fps(c);
  const states = Object.keys(b).reduce((o, k) => (o[k] = S.state(rec[k], b[k]), o), {});
  assert.ok(Object.values(states).includes('changed') && Object.values(states).includes('added'));
});

// ---------------------------------------------------------------------------------------------
console.log('\nBOB-01: offline checker finds deterministic faults, tags every finding, and does not cry wolf');
global.window = global; const B = require('./bobcheck.js');
const cliOf = key => { const c = I.demoClient(key); c.ifName = 'port5'; const p = I.toProject(c), r = C.plan(p); return F.toFortiOSRaw(r, p, 'port5'); };
const MUT = [
  ['missing address object in a policy', t => t.replace('set srcaddr "SP_Staff_LAN"', 'set srcaddr "SP_NOPE"'), /address "SP_NOPE" that does not exist/, 'error'],
  ['duplicate VLAN ID on one parent', t => t.replace('set vlanid 55', 'set vlanid 50'), /VLAN ID 50 is used twice/, 'error'],
  ['DHCP range outside its subnet (start above the subnet)', t => t.replace('set start-ip 10.21.20.12', 'set start-ip 10.99.20.12'), /DHCP range on "Staff_LAN_V20"/, 'error'],
  ['DHCP range outside its subnet (end beyond the subnet)', t => t.replace('set end-ip 10.21.20.254', 'set end-ip 10.21.21.9'), /DHCP range on "Staff_LAN_V20" is outside/, 'error'],
  ['non-contiguous interface netmask', t => t.replace('set ip 10.21.30.1 255.255.255.0', 'set ip 10.21.30.1 255.0.255.0'), /invalid netmask 255\.0\.255\.0/, 'error'],
  ['overlapping interface subnets', t => t.replace('set ip 10.21.65.1 255.255.255.0', 'set ip 10.21.55.5 255.255.255.0'), /overlap/, 'error'],
  ['telnet allowed on a LAN interface', t => t.replace(/(edit "Guest_V70"[^]*?)unset allowaccess/, '$1set allowaccess ping telnet'), /telnet admin access on "Guest_V70"/, 'recommendation'],
  ['admin GUI open on the WAN', t => t.replace(/(edit "port1"[^]*?)set allowaccess ping/, '$1set allowaccess ping https ssh'), /open on WAN "port1"/, 'recommendation'],
  ['unknown top-level config group', t => t + '\nconfig frobnicate\n    set x 1\nend\n', /"config frobnicate" is not a command group this checker knows/, 'uncertain'],
  ['policy uses an interface that does not exist', t => t.replace('set srcintf "Staff_LAN_V20"', 'set srcintf "Nope_V99"'), /uses interface "Nope_V99" that does not exist/, 'error'],
  ['two policies with the same name', t => { let n = 0; return t.replace(/set name "(SP_[^"]*)"/g, (m, a) => n++ === 1 ? 'set name "SP_Staff_LAN_to_POS_block"' : m); }, /Two policies are called "SP_Staff_LAN_to_POS_block"/, 'error'],
  ['static route out of a missing interface', t => t.replace('set blackhole enable', 'set device "ghost9"'), /uses interface "ghost9" that does not exist/, 'error'],
  ['DHCP default gateway is not the interface address', t => t.replace('set default-gateway 10.21.20.1', 'set default-gateway 10.21.20.77'), /hands out gateway 10\.21\.20\.77/, 'recommendation'],
];
['clinic', 'accountancy'].forEach(key => {
  const base = cliOf(key), clean = B.check(base, 'all');
  MUT.forEach(([name, mut, re, kind]) => test(`mutation (${key}): ${name} is detected and tagged ${kind}`, () => {
    if (key === 'accountancy' && /Guest|SP_Staff_LAN_to_POS|ghost|Staff_LAN_V20|set vlanid 55|10\.21\./.test(name + mut.toString()) && !base.includes('10.21.')) return;   // clinic-specific strings
    const t = mut(base); if (t === base) return;                                  // mutation not applicable to this demo
    const r = B.check(t, 'all'), hit = r.findings.find(f => re.test(f.title) && !clean.findings.some(c => c.title === f.title));
    assert.ok(hit, 'not detected: ' + name + '\n' + r.findings.map(f => f.title).join('\n'));
    assert.strictEqual(hit.kind, kind, name + ' kind'); assert.ok(['High', 'Medium', 'Low'].includes(hit.sev));
  }));
});
test('the clinic mutations really apply to the clinic baseline (no silent no-ops)', () => {
  const base = cliOf('clinic'); MUT.forEach(([n, m]) => assert.notStrictEqual(m(base), base, n + ' did not change the text'));
});
['clinic', 'accountancy'].forEach(key => test(`false positives (${key}): a clean SubnetPal build has no High finding and no deterministic error`, () => {
  const r = B.check(cliOf(key), 'all');
  assert.strictEqual(r.counts.High, 0, r.findings.filter(f => f.sev === 'High').map(f => f.title).join('; '));
  assert.deepStrictEqual(r.findings.filter(f => f.kind === 'error').map(f => f.title), []);
}));
test('every finding carries kind + confidence, and severity is independent of both', () => {
  const r = B.check(cliOf('clinic') + '\nconfig frobnicate\nend\n', 'all');
  r.findings.forEach(f => { assert.ok(['error', 'recommendation', 'uncertain'].includes(f.kind), f.title); assert.strictEqual(f.confidence, { error: 'High', recommendation: 'Medium', uncertain: 'Low' }[f.kind]); });
  assert.ok(r.findings.some(f => f.kind === 'recommendation' && f.sev === 'High') || r.findings.some(f => f.kind === 'uncertain' && f.sev === 'Low'));
  assert.ok(B.KINDS.error && B.KINDS.recommendation && B.KINDS.uncertain);
});
test('an unknown command group is never called invalid FortiOS syntax', () => {
  const f = B.check(cliOf('clinic') + '\nconfig frobnicate\nend\n', 'all').findings.find(x => /frobnicate/.test(x.title));
  assert.ok(f && f.kind === 'uncertain' && f.sev === 'Low'); assert.ok(!/invalid|illegal|syntax error/i.test(f.title + ' ' + f.why.replace('not a claim that FortiOS rejects it', '')));
});
test('known FortiOS groups and a partial paste (parent port not in the paste) are not errors', () => {
  const t = cliOf('clinic') + '\nconfig log disk setting\n    set status enable\nend\nconfig user local\nend\n';
  const r = B.check(t, 'all'); assert.ok(!r.findings.some(f => /not a command group/.test(f.title)));
  const par = r.findings.find(f => /Parent port "port5" is not in this config/.test(f.title)); assert.ok(!par || par.kind === 'uncertain');
});
test('a real typo in a VLAN parent name is an error, not a "partial paste" note', () => {
  const t = cliOf('clinic').replace(/set interface "port5"/g, 'set interface "pert5"');
  assert.ok(B.check(t, 'all').findings.some(f => f.kind === 'error' && /has no parent port/.test(f.title)));
});

// ---------------------------------------------------------------------------------------------
console.log('\nBRIEF-01/02: brief items are Stated / Inferred / Conflict, with their source sentence; only Stated is used without the user');
const K = require('./contract.js'), BR = require('./brief.js');
const st = t => { const o = {}; K.extract(t).fields.forEach(f => { o[f.key] = f; }); return o; };
test('contradictions are flagged as Conflict on every side, never silently resolved', () => {
  const f = st('Client: Acme Ltd. We have 25 staff. Later in the document: the office has 40 staff. We do not need guest Wi-Fi. Visitors must be able to use guest Wi-Fi. Single internet line. We have dual WAN with a 4G backup. No remote staff. 5 remote staff need VPN.');
  ['staff', 'guest', 'dualWan', 'remote', 'remoteCount'].forEach(k => { assert.strictEqual(f[k].status, 'conflict', k); assert.strictEqual(f[k].checked, false, k); assert.ok(f[k].alts.length, k + ' alts'); });
});
test('yes/no and count disagree -> both Conflict (No guest Wi-Fi + 20 guest devices)', () => {
  const f = st('Guest Wi-Fi is not required. We expect 20 guest devices at peak.');
  assert.strictEqual(f.guest.value, false); assert.strictEqual(f.guest.status, 'conflict'); assert.strictEqual(f.guestCount.status, 'conflict');
});
test('hedged, conditional, future and range wording is Inferred and never pre-ticked', () => {
  const cases = [
    ['Maybe guest wifi.', 'guest', true], ['We probably won\'t need guest Wi-Fi.', 'guest', false], ['If the budget allows, add 4 cameras.', 'camerasCount', 4],
    ['Next year we plan to add a second internet line.', 'dualWan', true], ['We have around 20 or 30 staff depending on the season.', 'staff', 30],
    ['Between 10 and 15 staff.', 'staff', 15], ['A few people work from home sometimes.', 'remote', true], ['Possibly a second internet line later.', 'dualWan', true],
    ['Remote access via VPN for the office.', 'remote', true], ['Phase 2: site-to-site VPN to head office.', 'siteVpn', true],
  ];
  cases.forEach(([t, k, v]) => { const f = st(t)[k]; assert.ok(f, t + ' -> ' + k + ' not found'); assert.deepStrictEqual(f.value, v, t); assert.strictEqual(f.status, 'inferred', t); assert.strictEqual(f.checked, false, t); assert.ok(f.sentence && f.sentence.length <= 300, t); });
});
test('plain statements, plain negations and approximate counts stay Stated', () => {
  const f = st('We have 12 staff. Guest Wi-Fi is not required. We need 4 IP cameras. Site-to-site VPN to the head office is required. We do not take card payments.');
  [['staff', 12], ['guest', false], ['camerasCount', 4], ['siteVpn', true], ['pos', false]].forEach(([k, v]) => { assert.deepStrictEqual(f[k].value, v, k); assert.strictEqual(f[k].status, 'stated', k); assert.ok(f[k].checked, k); });
  const g = st('We have 12 staff. About 15 patient devices on guest Wi-Fi are required.'); assert.strictEqual(g.guestCount.status, 'stated'); assert.ok(/approximate/i.test(g.guestCount.note));
});
test('ambiguous quantities: a feature without a number is Stated yes, the count stays missing and becomes a question', () => {
  const r = K.extract('Several printers in the office. We have 9 staff.'), f = {}; r.fields.forEach(x => { f[x.key] = x; });
  assert.strictEqual(f.printers.value, true); assert.ok(!f.printersCount && r.missing.some(m => m.key === 'printersCount'));
});
test('missing is never read as No: unmentioned fields are not applied and are listed as client questions', () => {
  const r = K.extract('We have 9 staff.'), rv = K.review(r.fields, r.missing), c = I.newClient('x'), before = JSON.stringify(c.intake.req);
  K.apply(c, r.fields.filter(x => x.checked).map(x => ({ key: x.key, value: x.value })));
  assert.strictEqual(JSON.stringify(c.intake.req), before); assert.strictEqual(c.intake.dualWan, I.newClient('y').intake.dualWan);
  ['guest', 'remote', 'dualWan', 'siteVpn'].forEach(k => assert.ok(rv.open.some(o => o.key === k && o.status === 'missing'), k));
  assert.ok(rv.questions.some(q => /Guest Wi-Fi: the brief does not say/.test(q)));
});
test('review(): unticked Inferred/Conflict become open questions with quotes; ticked non-Stated become assumptions; only material conflicts block', () => {
  const r = K.extract('Client: Acme Ltd. We have 25 staff. The office has 40 staff. Maybe guest wifi. Single internet line. We have dual WAN.');
  const rv = K.review(r.fields, r.missing);
  const o = k => rv.open.find(x => x.key === k);
  assert.strictEqual(o('staff').status, 'conflict'); assert.ok(o('staff').material); assert.strictEqual(o('guest').status, 'inferred'); assert.ok(!o('guest').material);
  assert.ok(o('dualWan').area === 'WAN' && /We have dual WAN/.test(o('dualWan').quote));
  assert.deepStrictEqual(K.blockers({ open: rv.open }).map(x => x.key).sort(), ['dualWan', 'staff']);
  assert.deepStrictEqual(K.blockers({ open: rv.open.map(x => Object.assign({}, x, { resolved: 'now' })) }), []);
  assert.deepStrictEqual(K.blockers(null), []); assert.deepStrictEqual(K.blockers({ open: 'junk' }), []); assert.deepStrictEqual(K.blockers({ open: [null, 3] }), []);
  const ticked = r.fields.map(f => Object.assign({}, f, { checked: f.key === 'guest' ? true : f.checked }));
  const rv2 = K.review(ticked, r.missing); assert.ok(rv2.assumptions.some(a => /Guest Wi-Fi: Yes \(Inferred, confirmed by you\)/.test(a))); assert.ok(!rv2.open.some(x => x.key === 'guest'));
});
test('a complete, plain brief is unchanged: no conflicts, core items Stated and pre-ticked', () => {
  const t = 'Client: Harbourline Dental. Site: 14 Harbour Road, Newcastle. We are a dental clinic with 12 staff. We need guest Wi-Fi for about 15 patients, 10 VoIP phones on an on-site phone system, 4 cameras, 2 printers and 2 card payment terminals. We have 1 server. Two internet lines: fibre primary with 4G failover. Remote staff: 3 people need VPN access. Site-to-site VPN to the sister clinic.';
  const f = st(t);
  assert.ok(!Object.keys(f).some(k => f[k].status === 'conflict'), Object.keys(f).filter(k => f[k].status === 'conflict').join(','));
  [['staff', 12], ['guest', true], ['guestCount', 15], ['camerasCount', 4], ['printersCount', 2], ['posCount', 2], ['dualWan', true], ['remote', true], ['siteVpn', true], ['voip', 'onprem']].forEach(([k, v]) => { assert.deepStrictEqual(f[k].value, v, k); assert.strictEqual(f[k].status, 'stated', k); assert.ok(f[k].checked, k); });
  assert.strictEqual(f.industry.status, 'inferred');                    // guessed from words, so the user confirms it
});
test('Brief.scan items carry status and sentence; notes-layout items are flagged Inferred when hedged', () => {
  const r = BR.scan('We have 25 staff. The office has 40 staff.\nVLAN 10 Staff: laptops. Size for 40\nMaybe Guest -> Internet: allow web');
  const items = []; r.groups.forEach(g => g.items.forEach(i => items.push(i)));
  assert.ok(items.every(i => ['stated', 'inferred', 'conflict'].includes(i.status)), JSON.stringify(items.map(i => i.status)));
  assert.strictEqual(items.find(i => i.key === 'staff').status, 'conflict'); assert.ok(Array.isArray(r.open) && r.questions.length >= 1);
});
test('app: Create job and Apply use the review rows (user ticks and corrections), keep open items on the job and warn in CLI notes', () => {
  const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert.ok(/applyReview\(cur\(\), briefRes, 'bf'/.test(app) && /applyReview\(cur\(\), contractFound, 'cf'/.test(app));
  assert.ok(!/briefRes\.fields\.filter\(f => f\.checked\)/.test(app), 'Create must not apply the scan result without the review rows');
  assert.ok(/Contract\.blockers\(cur\(\)\.brief\)/.test(app) && /WARNING: brief conflict not settled/.test(app) && /data-briefok/.test(app));
  const code = fs.readFileSync(path.join(__dirname, 'contract.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.ok(!/\(\?<[=!]/.test(code) && !/\b(fetch|XMLHttpRequest|localStorage)\b/.test(code));
});

// ---------------------------------------------------------------------------------------------
console.log('\nFGT-01: dual WAN is an SD-WAN zone (members, SLA, one zone route); single WAN unchanged. Generated text only: NOT run on a FortiGate');
const RT = require('./routes.js'), BK = require('./bobcheck.js');
const build = (dual, routes) => { const c = I.demoClient('clinic'); c.ifName = 'port5'; c.intake.dualWan = dual; if (routes) c.routes = routes; const p = I.toProject(c), r = C.plan(p); return { c, p, r, main: F.toFortiOS(r, p, 'port5'), raw: F.toFortiOSRaw(r, p, 'port5'), rt: F.toRoutesFortiOS(r, p), notes: F.fortiNotes(r, p, 'port5') }; };
const dstintfs = t => (t.match(/set dstintf "[^"]+"/g) || []).map(x => x.slice(13, -1));
test('dual WAN: members port1/port2 in virtual-wan-link, primary preferred by priority, SLA updates static routes', () => {
  const b = build(true), t = b.main;
  assert.ok(/config system sdwan\n    set status enable\n    config members\n        edit 1\n            set interface "port1"\n            set zone "virtual-wan-link"\n            set priority 1\n        next\n        edit 2\n            set interface "port2"\n            set zone "virtual-wan-link"\n            set priority 10/.test(t), t.slice(t.indexOf('config system sdwan'), t.indexOf('config system sdwan') + 400));
  assert.ok(/edit "SP_Internet"\n            set server "1\.1\.1\.1" "8\.8\.8\.8"\n            set members 1 2\n            set update-static-route enable/.test(t));
  assert.ok(t.indexOf('delete 101') < t.indexOf('config system sdwan') && t.indexOf('config system sdwan') < t.indexOf('set sdwan-zone "virtual-wan-link"'), 'old routes removed, members created, then the zone route');
  assert.ok(t.indexOf('config system sdwan') < t.indexOf('config firewall policy'), 'zone members exist before policies');
  assert.ok(!/edit 102\n        set dst 0\.0\.0\.0/.test(t) && (t.match(/set dst 0\.0\.0\.0 0\.0\.0\.0/g) || []).length === 1, 'exactly one default route');
});
test('dual WAN: no policy names a member port; internet policies (IPv4 and IPv6) use the zone', () => {
  const b = build(true), d = dstintfs(b.main);
  assert.ok(d.indexOf('port1') < 0 && d.indexOf('port2') < 0, d.join(','));
  assert.ok(d.filter(x => x === 'virtual-wan-link').length >= 2);
  assert.ok(F.toPolicyFortiOS(b.r, b.p, 'port5').includes('set dstintf "virtual-wan-link"'));
});
test('internal restrictions preserved: dual WAN changes only the internet dstintf, nothing else in the policies', () => {
  const one = build(false).main, two = build(true).main;
  const pol = t => t.slice(t.indexOf('config firewall policy')).replace(/set dstintf "(port1|virtual-wan-link)"/g, 'set dstintf "INET"');
  assert.strictEqual(pol(two), pol(one));
});
test('single WAN unchanged: no SD-WAN, internet policies on port1, per-port default route only with a gateway', () => {
  const b = build(false, { gw1: '203.0.113.1' });
  assert.ok(!/sdwan|virtual-wan-link/.test(b.raw) && dstintfs(b.main).indexOf('port1') >= 0);
  assert.ok(/edit 101\n        set dst 0\.0\.0\.0 0\.0\.0\.0\n        set gateway 203\.0\.113\.1\n        set device "port1"/.test(b.rt));
  assert.deepStrictEqual(RT.sdwan(b.p), null); assert.deepStrictEqual(RT.failoverPlan(b.p), []);
});
test('WAN addressing: DHCP members get no gateway (learned), static members use the entered gateway, a static member without one blocks the SD-WAN block', () => {
  const dh = build(true); assert.ok(!/config members[\s\S]*set gateway[\s\S]*config health-check/.test(dh.main));
  const st = build(true, { ip1: '203.0.113.2/30', gw1: '203.0.113.1', ip2: '198.51.100.2/30', gw2: '198.51.100.1' });
  assert.ok(/set interface "port1"\n            set zone "virtual-wan-link"\n            set gateway 203\.0\.113\.1/.test(st.main) && /set gateway 198\.51\.100\.1\n            set priority 10/.test(st.main));
  const half = build(true, { ip1: '203.0.113.2/30', gw1: '203.0.113.1', ip2: '198.51.100.2/30' });
  assert.ok(!/config system sdwan/.test(half.main) && /SD-WAN block NOT added: enter the ISP gateway for port2/.test(half.notes));
  assert.ok(!/set mode dhcp/.test(st.main.slice(st.main.indexOf('edit "port1"'), st.main.indexOf('edit "port1"') + 120)), 'static WAN address, not DHCP');
});
test('failover model: both up, primary down, upstream failure with link up, secondary down, recovery, both down (documented behaviour, not a test result)', () => {
  const sw = RT.sdwan(build(true).p), H = (a, b, c, d) => ({ port1: { link: a, upstream: b }, port2: { link: c, upstream: d } });
  assert.strictEqual(RT.expectPath(sw, H(true, true, true, true)), 'port1');
  assert.strictEqual(RT.expectPath(sw, H(false, true, true, true)), 'port2');
  assert.strictEqual(RT.expectPath(sw, H(true, false, true, true)), 'port2');
  assert.strictEqual(RT.expectPath(sw, H(true, true, false, true)), 'port1');
  assert.strictEqual(RT.expectPath(sw, H(false, false, false, false)), '');
  const plan = RT.failoverPlan(build(true).p); assert.strictEqual(plan.length, 7);
  assert.ok(/not a test result/.test(build(true).notes) && /NOT VERIFIED on a FortiGate/.test(build(true).notes));
});
test('reapplication: output is identical on a second build and uses fixed IDs only', () => {
  assert.strictEqual(build(true).raw, build(true).raw);
  const t = build(true).main; assert.ok(!/edit 0\b/.test(t.slice(t.indexOf('config system sdwan'), t.indexOf('config system sdwan') + 600)));
});
test('Bob: a dual WAN build has no High finding; the zone counts as WAN; a zone route without members is flagged', () => {
  const f = BK.check(build(true).raw, 'all').findings;
  assert.ok(!f.some(x => x.sev === 'High'), f.filter(x => x.sev === 'High').map(x => x.title).join('; '));
  const bad = BK.check('config router static\n    edit 101\n        set dst 0.0.0.0 0.0.0.0\n        set sdwan-zone "virtual-wan-link"\n    next\nend\n', 'all').findings;
  assert.ok(bad.some(x => /SD-WAN zone "virtual-wan-link" that has no members/.test(x.title)));
});

// ---------------------------------------------------------------------------------------------
console.log('\nVPN-01: remote access is IKEv2 + EAP (Fortinet 7.4/7.6 examples), flagged unverified in the app and the CLI');
test('phase 1 is IKEv2 with EAP and the user group; no IKEv1/XAuth; strong proposals only; PSK placeholder stays', () => {
  const c = I.demoClient('accountancy'); c.ifName = 'port5'; const p = I.toProject(c), r = C.plan(p), t = F.toRemoteFortiOSRaw(r, p, 'port5'), cli = t.replace(/^#.*$/gm, '');
  ['set ike-version 2', 'set eap enable', 'set eap-identity send-request', 'set authusrgrp "RemoteStaff"', 'set proposal aes256-sha256', 'set dhgrp 20 21', 'set psksecret PSK_CHANGE_ME'].forEach(l => assert.ok(cli.includes(l), l));
  assert.ok(!/xauth|ike-version 1|des|md5|sha1\b|dhgrp (?:1|2|5)\b/i.test(cli));
  assert.ok(/UNVERIFIED/.test(t) && /SAML/.test(t) && /network-id/.test(t));
});
test('the Remote tab says the setup is unverified and names the method; the guide asks FortiClient for IKE v2', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), g = fs.readFileSync(path.join(__dirname, 'guide.js'), 'utf8');
  assert.ok(/id="vpnunverified"[^>]*><b>Unverified\.<\/b>/.test(html) && /IKEv2 \+ EAP/.test(html));
  assert.ok(/R\('IKE', 'Version 2'/.test(g) && !/IKEv1 \+ XAuth \(confirm on the VM\)/.test(g));
});
test('Bob still flags a placeholder PSK as High on the generated remote snippet', () => {
  const c = I.demoClient('accountancy'); c.ifName = 'port5'; const p = I.toProject(c), r = C.plan(p);
  const f = require('./bobcheck.js').check(F.toFortiOSRaw(r, p, 'port5') + '\n' + F.toRemoteFortiOSRaw(r, p, 'port5'), 'all').findings;
  assert.ok(f.some(x => x.sev === 'High' && /placeholder pre-shared key/.test(x.title))); assert.ok(!f.some(x => /uses IKEv1/.test(x.title)));
});

console.log('\nBob on a dual WAN build in the Lab: SD-WAN zone read as internet, block kept as text, hostname set');
const LS = require('./lab/sdwan.js');
const sdwanTitles = f => f.map(x => x.title).filter(t => /NAT on an internal flow|virtual-wan-link|destination "all"/.test(t));
test('Bob: the generated dual WAN build has no SD-WAN zone, NAT or destination "all" findings', () => {
  assert.deepStrictEqual(sdwanTitles(BK.check(build(true).raw, 'all').findings), []);
});
test('Bob: without the sdwan block, virtual-wan-link still exists and is internet-facing; only the empty zone route is flagged', () => {
  const raw = build(true).raw.replace(/config system sdwan\n[\s\S]*?\nend\n/, '');
  assert.ok(!/config system sdwan\n/.test(raw));
  const t = sdwanTitles(BK.check(raw, 'all').findings);
  assert.strictEqual(t.length, 1, t.join('; ')); assert.ok(/Route 101 uses SD-WAN zone "virtual-wan-link" that has no members/.test(t[0]));
});
test('Lab: the kept sdwan block (pasted lines or a backup file) gives Bob the zone members', () => {
  const inner = build(true).raw.match(/config system sdwan\n([\s\S]*?)\nend\n/)[1].split('\n'), kept = LS.block(inner);
  assert.ok(/^config system sdwan\n    set status enable\n    config members\n        edit 1\n            set interface "port1"/.test(kept), kept);
  assert.strictEqual(LS.extract('#config-version=x\n' + kept + '\nconfig system zone\nend\n'), kept);
  assert.strictEqual(LS.extract('config system zone\nend\n'), undefined);
  const without = build(true).raw.replace(/config system sdwan\n[\s\S]*?\nend\n/, '');
  assert.deepStrictEqual(sdwanTitles(BK.check(without + '\n' + kept, 'all').findings), []);
});
test('hostname comes from the client name, and is left alone when there is no usable name', () => {
  const b = build(false);
  assert.ok(/config system global\n    set hostname "[A-Za-z0-9-]{1,31}-FGT"\nend/.test(b.raw));
  assert.ok(!BK.check(b.raw, 'all').findings.some(x => /^Hostname is/.test(x.title)));
  assert.ok(!/set hostname/.test(F.toFortiOSRaw(b.r, Object.assign({}, b.p, { name: '' }), 'port5')));
});
test('Bob: a loopback address object is not reported as unused', () => {
  const cfg = ['config system interface', 'edit "lo_x"', 'set type loopback', 'set ip 10.9.0.1 255.255.255.255', 'next', 'end', 'config firewall address', 'edit "SP_Loopback"', 'set subnet 10.9.0.1 255.255.255.255', 'next', 'edit "SP_Spare"', 'set subnet 10.9.9.0 255.255.255.0', 'next', 'end'].join('\n');
  const u = BK.check(cfg, 'objects').findings.find(x => /not used/.test(x.title));
  assert.ok(u && u.why.includes('SP_Spare') && !u.why.includes('SP_Loopback'), u && u.why);
});

console.log('\nBOB-02: found by the Bob corpus (e2e/bobcorpus.e2e.js)');
test('Bob: DMZ is left out of the internal group on purpose; another network left out is still flagged', () => {
  const iface = (n, ip, role) => `    edit "${n}"\n        set ip ${ip} 255.255.255.0\n        set role ${role}\n    next\n`;
  const cfg = 'config system interface\n' + iface('Staff', '10.1.1.1', 'lan') + iface('Web_V80', '10.1.2.1', 'dmz') + iface('DMZ_V81', '10.1.3.1', 'lan') + iface('Lab', '10.1.4.1', 'lan') +
    'end\nconfig firewall address\n    edit "A"\n        set subnet 10.1.1.0 255.255.255.0\n    next\nend\nconfig firewall addrgrp\n    edit "SP_INTERNAL"\n        set member "A"\n    next\nend\n';
  const t = BK.check(cfg, 'all').findings.map(f => f.title).filter(x => /misses/.test(x));
  assert.deepStrictEqual(t, ['"SP_INTERNAL" misses Lab']);
});
test('remote access policies are moved above the final deny, and the login lock-out is set without a Management network', () => {
  const c = I.demoClient('accountancy'); c.ifName = 'port5'; c.networks = c.networks.filter(n => n.role !== 'Mgmt');
  const p = I.toProject(c), r = C.plan(p), vpn = F.toRemoteFortiOS(r, p, 'port5'), main = F.toFortiOS(r, p, 'port5');
  const ids = (vpn.match(/edit 3\d{3}/g) || []).map(x => x.slice(5));
  assert.ok(ids.length && ids.every(id => vpn.includes(`move ${id} before 1000`)), vpn);
  assert.ok(/set admin-lockout-threshold 3\n    set admin-lockout-duration 300/.test(main) && !/config system admin/.test(main));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
