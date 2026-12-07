// Regression tests added by the 7 Dec 2026 audit. Plain Node, no dependencies. Run: node audit.test.js
// Expected values here are written by hand from outside sources (Fortinet's published tables, OWASP), never computed by the code under test.
'use strict';
const assert = require('assert');
const C = require('./calc.js');
const F = require('./format.js');
const I = require('./intake.js');
const W = require('./webcat.js');
const P = require('./policy.js');
const Store = require('./store.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).split('\n').slice(0, 4).join('\n       ')); }
}

// ---------------------------------------------------------------------------------------------
console.log('WEB-01: web-filter categories match Fortinet');
// Source: Fortinet FortiOS 7.6.4 Log Message Reference, "FortiGuard web filter categories" (docs.fortinet.com/document/fortigate/7.6.4/fortios-log-message-reference/755423).
const OFFICIAL = {
  1: 'Drug Abuse', 3: 'Hacking', 4: 'Illegal or Unethical', 6: 'Explicit Violence', 8: 'Other Adult Materials', 11: 'Gambling',
  12: 'Extremist Groups', 13: 'Nudity and Risque', 14: 'Pornography', 15: 'Dating', 16: 'Weapons (Sales)', 17: 'Advertising',
  18: 'Brokerage and Trading', 19: 'Freeware and Software Downloads', 20: 'Games', 23: 'Web-based Email', 24: 'File Sharing and Storage',
  25: 'Streaming Media and Download', 26: 'Malicious Websites', 28: 'Entertainment', 35: 'Medicine', 37: 'Social Networking',
  42: 'Shopping', 48: 'Personal Vehicles', 49: 'Business', 52: 'Information Technology', 53: 'Armed Forces', 54: 'Dynamic Content',
  57: 'Marijuana', 59: 'Proxy Avoidance', 61: 'Phishing', 62: 'Plagiarism', 72: 'Peer-to-peer File Sharing', 75: 'Internet Radio and TV',
  86: 'Spam URLs',
};
const OFFICIAL_ID = {}; Object.keys(OFFICIAL).forEach(k => { OFFICIAL_ID[OFFICIAL[k]] = Number(k); });

test('every category in the preset groups has the official id for its name', () => {
  W.flat().forEach(c => assert.strictEqual(OFFICIAL[c.id], c.l, `id ${c.id} is "${OFFICIAL[c.id]}" at Fortinet, but SubnetPal calls it "${c.l}"`));
});
test('every category in the per-policy picker has the official id for its name', () => {
  P.WEB_CATS.forEach(c => assert.strictEqual(OFFICIAL[c.id], c.l, `id ${c.id} is "${OFFICIAL[c.id]}" at Fortinet, but the picker calls it "${c.l}"`));
});
test('the groups hold the names they promise (so a wrong id cannot hide behind a right label)', () => {
  const names = id => W.GROUPS.find(g => g.id === id).cats.filter(c => c.id != null).map(c => c.l || c.name).sort();
  assert.deepStrictEqual(W.flat().filter(c => c.group === 'always').map(c => c.l).sort(), ['Malicious Websites', 'Phishing', 'Proxy Avoidance', 'Spam URLs']);
  assert.ok(W.flat().filter(c => c.group === 'most').map(c => c.l).includes('Pornography'));
  assert.ok(names('business').length === 4);
});
test('complete profiles: Staff blocks pornography, gambling, weapons, nudity; never touches email, file storage, business or IT sites', () => {
  ['office', 'school', 'clinic', 'retail'].forEach(ind => W.PRESET_IDS.forEach(preset => {
    const e = W.entries(W.presetGroups(preset, ind)), act = id => (e.find(x => x.id === id) || {}).action;
    [23, 24, 49, 52].forEach(id => assert.strictEqual(act(id), undefined, `${preset}/${ind} acts on ${OFFICIAL[id]}`));
    [26, 61, 59, 86, 14, 11, 16, 13, 8].forEach(id => assert.strictEqual(act(id), 'block', `${preset}/${ind} does not block ${OFFICIAL[id]}`));
  }));
});
test('exported CLI: every category id used is an official id and the "meant to be" note names it correctly', () => {
  ['accountancy', 'clinic'].forEach(key => {
    const c = I.demoClient(key), p = I.toProject(c), r = C.plan(p), raw = F.toFortiOSRaw(r, p, 'port5');
    const ids = (raw.match(/set category (\d+)/g) || []).map(s => Number(s.split(' ')[2]));
    assert.ok(ids.length > 0, 'no categories exported');
    ids.forEach(id => assert.ok(OFFICIAL[id], `exported category ${id} is not a known official id`));
    const note = (raw.match(/# Category IDs used below[^\n]*/) || [''])[0];
    ids.forEach(id => assert.ok(note.indexOf(`${id} ${OFFICIAL[id]}`) >= 0, `note does not say ${id} = ${OFFICIAL[id]}`));
  });
});

// ---------------------------------------------------------------------------------------------
console.log('SEC-01: user text cannot add or change CLI commands');
const PAYLOAD = 'x"\nexecute reboot\nconfig system admin\nset PWNED 1\n#';
const BAD_LINE = /^\s*(execute reboot|set PWNED|PWNED)/;
function allCli(c, cliOnly) {
  const p = I.toProject(c), r = C.plan(p), out = [];
  if (!r.ok) return null;
  const port = 'port5';
  [() => F.toFortiOSRaw(r, p, port), () => F.toFortiOS(r, p, port), () => (cliOnly ? '' : F.fortiNotes(r, p, port)), () => F.toPolicyFortiOSRaw(r, p, port), () => F.toPolicyFortiOS(r, p, port),
    () => F.toRemoteFortiOSRaw(r, p, port), () => F.toRemoteFortiOS(r, p, port), () => F.toRoutesFortiOS(r, p, port), () => (cliOnly ? '' : F.routesNotes(r, p, port)),
    () => F.cliForPaste(F.toFortiOSRaw(r, p, port))].forEach(f => { try { out.push(String(f())); } catch (e) { /* a generator may refuse bad input; that is fine */ } });
  return out.join('\n');
}
function leaves(obj, path, acc) {
  if (typeof obj === 'string') acc.push(path);
  else if (obj && typeof obj === 'object') Object.keys(obj).forEach(k => leaves(obj[k], path.concat([k]), acc));
  return acc;
}
function setAt(obj, path, v) { let o = obj; for (let i = 0; i < path.length - 1; i++) o = o[path[i]]; o[path[path.length - 1]] = v; }
test('hostile text in ANY string field of a client never produces an injected CLI line', () => {
  const bad = [];
  ['accountancy', 'clinic'].forEach(key => {
    const base = I.demoClient(key);
    leaves(base, [], []).forEach(path => {
      if (/^(id|current)$/.test(path[path.length - 1])) return;
      const c = JSON.parse(JSON.stringify(base)); setAt(c, path, PAYLOAD);
      let text; try { text = allCli(c); } catch (e) { return; }
      if (text && text.split(/\r\n|\r|\n/).some(l => BAD_LINE.test(l))) bad.push(key + ':' + path.join('.'));
    });
  });
  assert.deepStrictEqual(bad, [], 'fields that inject a CLI line: ' + bad.join(', '));
});
test('a double quote or backslash in ANY string field cannot break out of a quoted CLI value', () => {
  const bad = [], P2 = 'AAA" set PWNED 1 "BBB\\" ?';
  ['accountancy', 'clinic'].forEach(key => {
    const base = I.demoClient(key);
    leaves(base, [], []).forEach(path => {
      if (/^(id|current)$/.test(path[path.length - 1])) return;
      const c = JSON.parse(JSON.stringify(base)); setAt(c, path, P2);
      let text; try { text = allCli(c, true); } catch (e) { return; }
      if (!text) return;
      text.split(/\r\n|\r|\n/).filter(l => !/^\s*#/.test(l)).forEach(l => {
        if ((l.match(/"/g) || []).length % 2 || /PWNED/.test(l.replace(/"[^"]*"/g, ''))) bad.push(key + ':' + path.join('.'));
      });
    });
  });
  assert.deepStrictEqual(Array.from(new Set(bad)), [], 'fields that break out of quotes: ' + bad.join(', '));
});
test('hostile "Other" network names, policy names and VPN names are covered too', () => {
  const c = I.demoClient('clinic'); c.intake.others = [{ name: PAYLOAD, count: 5 }]; I.applyIntake(c);
  const text = allCli(c); assert.ok(text);
  assert.ok(!text.split(/\r\n|\r|\n/).some(l => BAD_LINE.test(l)));
});
test('control characters, quotes, backslashes and "?" are removed from quoted values; normal text is kept', () => {
  assert.strictEqual(F.q('Front desk (Level 2)'), '"Front desk (Level 2)"');
  const q = F.q('a"b\\c\nd\re\tf?g\u2028h');
  assert.ok(/^"[^"\\?\u0000-\u001f\u2028\u2029]*"$/.test(q), JSON.stringify(q));
});

console.log('SEC-02: CSV formula injection');
test('cells that start with = + - @ tab or CR are neutralised; plain values and numbers are untouched', () => {
  assert.strictEqual(F.csvCell('=cmd|calc!A1'), "'=cmd|calc!A1");
  assert.strictEqual(F.csvCell('+1+1'), "'+1+1"); assert.strictEqual(F.csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.strictEqual(F.csvCell('-2+3'), "'-2+3"); assert.strictEqual(F.csvCell('\t=1'), "'\t=1");
  assert.strictEqual(F.csvCell('10.0.0.0/24'), '10.0.0.0/24'); assert.strictEqual(F.csvCell(254), '254'); assert.strictEqual(F.csvCell('Guest, Wi-Fi'), '"Guest, Wi-Fi"');
});
test('the CSV export of a hostile network name has no formula cell', () => {
  const c = I.demoClient('clinic'); c.intake.others = [{ name: '=HYPERLINK("http://e.example","x")', count: 3 }]; I.applyIntake(c);
  const p = I.toProject(c), r = C.plan(p), csv = F.toCSV(r);
  const cells = []; csv.split('\n').forEach(line => { const re = /("([^"]|"")*"|[^,]*)(,|$)/g; let m; while ((m = re.exec(line)) && m[0] !== '') { cells.push(m[1].replace(/^"|"$/g, '').replace(/""/g, '"')); if (!m[3]) break; } });
  assert.ok(cells.some(x => /HYPERLINK/.test(x)), 'test did not find the hostile cell');
  cells.forEach(x => assert.ok(!/^[=+@\t\r]/.test(x) && !/^-(?!\d)/.test(x), 'formula cell: ' + x));
});

// ---------------------------------------------------------------------------------------------
console.log('DATA-01 / DATA-02: saving, corruption and backups');
function fakeStorage(opts) {
  opts = opts || {}; const m = new Map(opts.initial || []);
  return { m, failWrites: !!opts.failWrites, getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { if (this.failWrites) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } m.set(k, String(v)); }, removeItem(k) { m.delete(k); } };
}
const goodStore = () => ({ current: 'a1', clients: { a1: I.migrate(Object.assign(I.newClient('Acme'), { id: 'a1' })), b2: I.migrate(Object.assign(I.newClient('Beta'), { id: 'b2' })) } });
const openWith = (raw, extra) => { const s = fakeStorage(Object.assign({ initial: raw == null ? [] : [[Store.KEY, raw]] }, extra)); return { s, session: Store.open(s, { migrate: I.migrate }) }; };

test('a save that fails is reported, never silent, and keeps the data in memory', () => {
  const { s, session } = openWith(JSON.stringify(goodStore())); s.failWrites = true;
  session.data.clients.a1.name = 'Renamed';
  const r = session.save(); assert.strictEqual(r.ok, false); assert.ok(/quota/i.test(r.error));
  assert.strictEqual(session.lastError && session.lastError.length > 0, true); assert.strictEqual(session.data.clients.a1.name, 'Renamed');
  s.failWrites = false; assert.strictEqual(session.save().ok, true); assert.strictEqual(session.lastError, '');
  assert.strictEqual(JSON.parse(s.getItem(Store.KEY)).clients.a1.name, 'Renamed');
});
test('storage that is missing or unreadable is reported on open', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const session = Store.open(broken, {}); assert.strictEqual(session.state, 'unavailable'); assert.strictEqual(session.save().ok, false);
});
test('corrupt stored data is kept, flagged, and NOT overwritten by a later save', () => {
  const damaged = '{"current":"a1","clients":{"a1":{"name":"Ac';        // cut off mid-write
  const { s, session } = openWith(damaged);
  assert.strictEqual(session.state, 'corrupt'); assert.strictEqual(session.raw, damaged);
  session.data.clients.x = { name: 'new work' };
  const r = session.save(); assert.strictEqual(r.ok, false); assert.ok(/damaged|corrupt/i.test(r.error));
  assert.strictEqual(s.getItem(Store.KEY), damaged, 'the damaged data was overwritten');
});
test('"start fresh" first stores a copy of the damaged text, then clears', () => {
  const damaged = 'not json at all';
  const { s, session } = openWith(damaged);
  const r = session.startFresh(); assert.strictEqual(r.ok, true); assert.ok(r.copyKey && s.getItem(r.copyKey) === damaged, 'no copy of the damaged data');
  assert.strictEqual(session.state, 'ok'); assert.strictEqual(session.save().ok, true);
});
test('"start fresh" refuses to proceed when the copy cannot be written', () => {
  const { s, session } = openWith('{broken'); s.failWrites = true;
  const r = session.startFresh(); assert.strictEqual(r.ok, false); assert.strictEqual(session.state, 'corrupt'); assert.strictEqual(s.getItem(Store.KEY), '{broken');
});
test('valid JSON of the wrong shape counts as corrupt, not as an empty store', () => {
  ['[]', '"x"', '{"clients":[]}', '{"clients":{"a":5}}', 'null'].forEach(raw => {
    if (raw === 'null') { assert.strictEqual(openWith(raw).session.state, 'empty'); return; }
    assert.strictEqual(openWith(raw).session.state, 'corrupt', raw);
  });
});
test('an empty browser opens as empty and saves normally', () => {
  const { s, session } = openWith(null); assert.strictEqual(session.state, 'empty'); assert.strictEqual(session.save().ok, true); assert.ok(s.getItem(Store.KEY));
});
test('backwards compatibility: the stored shape written by v70 (no schema field) still loads unchanged', () => {
  const old = goodStore(); const { session } = openWith(JSON.stringify(old));
  assert.strictEqual(session.state, 'ok'); assert.deepStrictEqual(Object.keys(session.data.clients).sort(), ['a1', 'b2']); assert.strictEqual(session.data.current, 'a1');
});

test('backup round trip: export, wipe, restore gives the same clients', () => {
  const { session } = openWith(JSON.stringify(goodStore()));
  const text = session.backup(); const j = JSON.parse(text);
  assert.strictEqual(j.app, 'subnetpal'); assert.strictEqual(j.schema, Store.SCHEMA);   // was the literal 1 until the 7 Dec stage 2 schema change assert.ok(j.exported);
  const fresh = openWith(null).session; const r = fresh.restoreBackup(text);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.added, 2);
  assert.deepStrictEqual(Object.keys(fresh.data.clients).sort(), ['a1', 'b2']); assert.strictEqual(fresh.data.clients.a1.name, 'Acme');
});
test('restore never overwrites an existing job: a clashing id comes in as a copy', () => {
  const { session } = openWith(JSON.stringify(goodStore())); const text = session.backup();
  session.data.clients.a1.name = 'Changed after backup';
  const r = session.restoreBackup(text); assert.strictEqual(r.ok, true); assert.strictEqual(r.added, 2);
  assert.strictEqual(session.data.clients.a1.name, 'Changed after backup'); assert.strictEqual(Object.keys(session.data.clients).length, 4);
});
test('malformed backups are rejected with a reason and change nothing', () => {
  const { s, session } = openWith(JSON.stringify(goodStore())); const before = s.getItem(Store.KEY), mem = JSON.stringify(session.data);
  const good = JSON.parse(session.backup());
  const cases = {
    'not json': 'hello', 'truncated': session.backup().slice(0, 40), 'empty': '', 'array': '[]', 'wrong app': JSON.stringify(Object.assign({}, good, { app: 'other' })),
    'future schema': JSON.stringify(Object.assign({}, good, { schema: 99 })), 'no clients': JSON.stringify({ app: 'subnetpal', schema: 1 }),
    'clients is a list': JSON.stringify(Object.assign({}, good, { clients: [] })), 'client not an object': JSON.stringify(Object.assign({}, good, { clients: { z: 5 } })),
    'client without a name': JSON.stringify(Object.assign({}, good, { clients: { z: { intake: {} } } })),
    'intake wrong type': JSON.stringify(Object.assign({}, good, { clients: { z: { name: 'Z', intake: 'x' } } })),
    'proto pollution': '{"app":"subnetpal","schema":1,"clients":{"__proto__":{"name":"x"}}}',
    'too big': JSON.stringify(Object.assign({}, good, { pad: 'x'.repeat(6 * 1024 * 1024) })),
  };
  Object.keys(cases).forEach(k => {
    const r = session.restoreBackup(cases[k]); assert.strictEqual(r.ok, false, k); assert.ok(r.errors && r.errors.length, k);
    assert.strictEqual(JSON.stringify(session.data), mem, k + ': memory changed'); assert.strictEqual(s.getItem(Store.KEY), before, k + ': storage changed');
  });
  assert.strictEqual(({}).name, undefined, 'Object prototype was polluted');
});
test('a restore whose write fails is rolled back completely', () => {
  const { s, session } = openWith(JSON.stringify(goodStore())); const text = session.backup(); const before = JSON.stringify(session.data);
  delete session.data.clients.b2; session.save(); const mid = JSON.stringify(session.data); s.failWrites = true;
  const r = session.restoreBackup(text); assert.strictEqual(r.ok, false); assert.strictEqual(JSON.stringify(session.data), mid);
  assert.notStrictEqual(mid, before);
});
test('restored clients are brought up to date (migrate) so old backups keep working', () => {
  const { session } = openWith(null); const old = { app: 'subnetpal', schema: 1, exported: 'x', clients: { o1: { id: 'o1', name: 'Old', intake: { counts: { staff: 5 } } } } };
  const r = session.restoreBackup(JSON.stringify(old)); assert.strictEqual(r.ok, true);
  const c = session.data.clients.o1; assert.ok(c.pol && Array.isArray(c.pol.list) && c.opts && c.intake.counts.staff === 5);
});
test('a backup exported from a store with an old-style client still validates', () => {
  const { session } = openWith(JSON.stringify(goodStore())); assert.strictEqual(Store.parseBackup(session.backup()).ok, true);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
