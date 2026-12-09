// Stage 3: brief missing-information checklist. Plain Node. Run: node stage3.test.js
'use strict';
const assert = require('assert'), fs = require('fs');
const K = require('./contract.js'), B = require('./brief.js'), St = require('./store.js'), I = require('./intake.js');
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).split('\n').slice(0, 5).join('\n       ')); } }
const st = (res, id) => res.checklist.find(i => i.id === id).status;
const ids = (res, s) => res.checklist.filter(i => i.status === s).map(i => i.id);

const COMPLETE = 'Harbourline Studio, 12 staff. No guest wifi. No printers. No card payments. No VoIP phones. We have two internet lines, fibre 500/100 Mbps, static IP 198.51.100.10/30 gateway 198.51.100.9 on the primary, failover to 5G. Site-to-site VPN to the head office peer 203.0.113.5, remote subnet 10.2.0.0/24 with a pre-shared key. 3 remote staff use FortiClient with MFA. Servers on-site: a file server, rdp and smb. Admin is our MSP engineer, from the management VLAN only. The switches and access points support VLANs.';
const SIMPLE = 'Corner Cafe, 5 staff. No guest wifi. No printers. No card payments. No phones. One internet line, NBN fibre 100/20 Mbps, DHCP from the ISP. No site-to-site VPN. No remote staff. Cloud only, no servers. Admin is the owner, from the office only.';

console.log('Stage 3: missing-information checklist');
test('a complete brief: every applicable item Confirmed, nothing outstanding', () => {
  const r = B.scan(COMPLETE);
  assert.deepStrictEqual(ids(r, 'missing').concat(ids(r, 'confirm')), [], 'outstanding: ' + ids(r, 'missing') + ' ' + ids(r, 'confirm'));
  assert.strictEqual(r.summary.outstanding, 0);
  assert.strictEqual(st(r, 'wanIp'), 'confirmed'); assert.strictEqual(st(r, 'vpnPeer'), 'confirmed'); assert.strictEqual(st(r, 'serverPorts'), 'confirmed');
});
test('an empty-ish brief: asks about scope and shows what is missing, never confirmed', () => {
  const r = B.scan('We need a new firewall for the office. 10 staff.');
  ['dualWan', 'siteVpn', 'remote', 'serversWhere', 'wanAddr', 'adminWho', 'adminWhere'].forEach(id => assert.strictEqual(st(r, id), 'missing', id));
  assert.ok(r.summary.outstanding >= 7);
  assert.ok(!ids(r, 'confirmed').some(id => ['wanAddr', 'dualWan', 'siteVpn', 'adminWho'].indexOf(id) >= 0));
});
test('a contradiction stays flagged and is never Confirmed', () => {
  const r = B.scan('Office, 10 staff. We use DHCP on the internet line. The internet line has a static IP from the ISP.');
  const it = r.checklist.find(i => i.id === 'wanAddr');
  assert.strictEqual(it.status, 'confirm'); assert.strictEqual(it.conflict, true);
  const q = B.outstanding(r.checklist, [], []).find(o => o.key === 'cl_wanAddr');
  assert.strictEqual(q.status, 'conflict'); assert.ok(/conflicting/.test(q.q));
  const r2 = B.scan('Office, 10 staff. Two internet lines for failover. Actually a single internet line only.');
  assert.ok(r2.fields.some(f => f.key === 'dualWan' && f.status === 'conflict'));
  assert.notStrictEqual(st(r2, 'dualWan'), 'confirmed'); assert.strictEqual(r2.checklist.find(i => i.id === 'dualWan').conflict, true);
});
test('a hedged statement needs confirmation, not Confirmed', () => {
  const r = B.scan('Office, 10 staff. We might need a site-to-site VPN to the second office.');
  assert.strictEqual(st(r, 'siteVpn'), 'confirm');
});
test('not applicable: no VPN, no remote, no servers, single WAN, DHCP', () => {
  const r = B.scan(SIMPLE);
  ['vpnPeer', 'vpnSubnets', 'vpnAuth', 'remoteAuth', 'serverRoles', 'serverPorts', 'wan2', 'wanIp'].forEach(id => assert.strictEqual(st(r, id), 'na', id));
  assert.strictEqual(r.summary.outstanding, 0, 'outstanding: ' + ids(r, 'missing') + ids(r, 'confirm'));
  assert.ok(r.checklist.every(i => i.status !== 'na' || i.reason), 'every N/A says why');
});
test('single WAN vs dual WAN: second-line details only when dual', () => {
  assert.strictEqual(st(B.scan('Office, 10 staff. One internet line.'), 'wan2'), 'na');
  const d = B.scan('Office, 10 staff. We have two internet lines.');
  assert.strictEqual(st(d, 'wan2'), 'missing');
  assert.strictEqual(st(B.scan('Office, 10 staff. Two internet lines, the second is a failover.'), 'wan2'), 'confirmed');
});
test('DHCP vs static WAN addressing', () => {
  const dh = B.scan('Office, 10 staff. One internet line, DHCP from the ISP.');
  assert.strictEqual(st(dh, 'wanAddr'), 'confirmed'); assert.strictEqual(st(dh, 'wanIp'), 'na');
  const sx = B.scan('Office, 10 staff. One internet line with a static IP.');
  assert.strictEqual(st(sx, 'wanIp'), 'missing');
  assert.strictEqual(st(B.scan('Office, 10 staff. The internet line has a static IP 198.51.100.10 from the ISP.'), 'wanIp'), 'confirmed');
});
test('conditional items depend on the project: VPN, remote access, servers', () => {
  const v = B.scan('Office, 10 staff. Site-to-site VPN to the branch.');
  assert.strictEqual(st(v, 'vpnPeer'), 'missing'); assert.strictEqual(st(v, 'remoteAuth'), 'na'); assert.strictEqual(st(v, 'serverRoles'), 'na');
  const rm = B.scan('Office, 10 staff. 4 remote staff use FortiClient.');
  assert.strictEqual(st(rm, 'remoteAuth'), 'missing'); assert.strictEqual(st(rm, 'vpnPeer'), 'na');
  const sv = B.scan('Office, 10 staff. We have an on-site file server.');
  assert.strictEqual(st(sv, 'serverRoles'), 'confirmed'); assert.strictEqual(st(sv, 'serverPorts'), 'missing');
});
test('statuses have words and icons, so colour is never the only signal', () => {
  assert.deepStrictEqual(Object.keys(B.ST_LABEL).sort(), ['confirm', 'confirmed', 'missing', 'na']);
  Object.keys(B.ST_LABEL).forEach(k => { assert.ok(B.ST_LABEL[k].length > 3 && B.ST_ICON[k]); });
  const app = fs.readFileSync(__dirname + '/app.js', 'utf8');
  assert.ok(/clst" aria-hidden="true">\$\{I\[i\.status\]\}/.test(app) && /clword">\$\{esc\(L\[i\.status\]\)\}/.test(app));
});

console.log('Stage 3: continue with outstanding questions');
// The same steps the Create button runs, without the DOM: review rows -> Contract.apply -> Brief.record.
function create(text, untick) {
  const res = B.scan(text), fields = res.fields.map(f => Object.assign({}, f)); fields.forEach(f => { if (untick && untick.indexOf(f.key) >= 0) f.checked = false; });
  const c = I.newClient('New client'), items = fields.filter(f => f.checked).map(f => ({ key: f.key, value: f.value }));
  K.apply(c, items); const rv = K.review(fields, res.missing);
  const rec = B.record(res, fields, items.map(i => i.key), [], rv); c.brief = rec.brief; c.prep = { text: B.mergeNotes('', B.notes(res)) };
  return { c, res, rec };
}
test('an incomplete brief makes a draft job and every unresolved item becomes a client question, once', () => {
  const { c, res } = create('We need a new firewall. 10 staff. We have two internet lines. Site-to-site VPN to the head office. 3 remote staff.');
  const keys = c.brief.open.map(o => o.key);
  assert.strictEqual(new Set(keys).size, keys.length, 'no duplicate questions: ' + keys);
  ['cl_vpnPeer', 'cl_vpnSubnets', 'cl_vpnAuth', 'cl_remoteAuth', 'cl_wanAddr', 'cl_wan2', 'cl_adminWho'].forEach(k => assert.ok(keys.indexOf(k) >= 0, 'missing question ' + k));
  assert.ok(c.brief.open.every(o => o.q && !o.resolved));
  assert.strictEqual(c.brief.questions.length, c.brief.open.length);
  assert.ok(res.summary.outstanding > 0);
});
test('unanswered questions are not turned into configuration defaults', () => {
  const { c } = create('Office, 10 staff.');
  assert.strictEqual(c.intake.dualWan, I.newClient('x').intake.dualWan, 'dual WAN untouched');
  assert.strictEqual(c.intake.siteVpn, I.newClient('x').intake.siteVpn, 'site VPN untouched');
  assert.deepStrictEqual(c.intake.remote, I.newClient('x').intake.remote, 'remote untouched');
});
test('source passages, confirmed requirements, assumptions and contradictions are kept', () => {
  const { c } = create('Office, 10 staff. Two internet lines for failover. Actually a single internet line only. Maybe 5 remote staff.');
  const con = c.brief.open.find(o => o.key === 'dualWan'); assert.ok(con && con.status === 'conflict' && con.quote && con.alts.length, 'contradiction with both passages');
  assert.ok(c.brief.confirmed.some(x => x.key === 'staff' && x.quote), 'confirmed item keeps its sentence');
  assert.ok(c.brief.open.some(o => o.status === 'inferred' && o.quote) || c.brief.assumptions.length, 'hedged item kept');
});
test('missing information that blocks a valid config flags that output INCOMPLETE; answering clears it', () => {
  const { c } = create('Office, 10 staff. Site-to-site VPN to the head office. 3 remote staff.');
  const inc = B.incomplete(c.brief); assert.ok(inc.length >= 3);
  const note = B.incompleteNote(c.brief); assert.ok(/^INCOMPLETE: /.test(note) && /Site-to-site VPN/.test(note) && /Nothing was guessed/.test(note));
  assert.ok(/WITHHELD/.test(note) && /not generated by SubnetPal/.test(note));
  c.brief.open.forEach(o => { o.resolved = '2026-12-07'; });
  assert.strictEqual(B.incompleteNote(c.brief), '');
  assert.strictEqual(B.incompleteNote({ open: [] }), ''); assert.strictEqual(B.incompleteNote(null), '');
});
test('a complete brief creates a job with no open questions and no INCOMPLETE note', () => {
  const { c } = create(COMPLETE);
  assert.strictEqual(c.brief.open.length, 0, JSON.stringify(c.brief.open.map(o => o.key)));
  assert.strictEqual(B.incompleteNote(c.brief), '');
});
test('save and reopen: the job with outstanding questions survives a JSON round trip and still validates', () => {
  const { c } = create('Office, 10 staff. Site-to-site VPN to the head office.');
  const back = JSON.parse(JSON.stringify({ v: 1, clients: { a: c } })).clients.a;
  assert.deepStrictEqual(back.brief, c.brief); assert.strictEqual(back.prep.text, c.prep.text);
  assert.deepStrictEqual(St.clientErrors(back), St.clientErrors(c));
  assert.ok(B.incomplete(back.brief).length >= 1);
});
test('resolving questions does not create duplicates, and an answered question stays answered', () => {
  const { c, res } = create('Office, 10 staff. Site-to-site VPN to the head office.');
  const n = c.brief.open.length, one = c.brief.open.find(o => o.key === 'cl_vpnPeer'); one.resolved = '2026-12-07T01:00:00Z';
  // the same brief read again (or the same items offered again) adds nothing and does not reopen the answered one
  const again = B.mergeOpen(c.brief.open, B.outstanding(res.checklist, [], []));
  assert.strictEqual(again.length, n); assert.ok(again.find(o => o.key === 'cl_vpnPeer').resolved);
  assert.strictEqual(B.mergeOpen(again, again).length, n);
  // a question already open from the review is not asked a second time by the checklist
  const rv = K.review(res.fields, res.missing), extra = B.outstanding(res.checklist, rv.open, []);
  assert.ok(extra.every(o => !rv.open.some(x => x.key === o.key)), 'checklist repeats a review question');
  // a field the user ticked is not asked again
  assert.ok(!B.outstanding(res.checklist, [], ['siteVpn', 'dualWan', 'remote']).some(o => ['siteVpn', 'dualWan', 'remote'].indexOf(o.key) >= 0));
});

console.log('Stage 3: unanswered items withhold the affected CLI');
test('unanswered WAN addressing / remote sign-in: that CLI is not generated; the rest still is; answering restores it', () => {
  const C = require('./calc.js'), F = require('./format.js');
  const gen = resolveAll => {
    const { c } = create('Office, 10 staff. One internet line. 3 remote staff use FortiClient.'); if (resolveAll) c.brief.open.forEach(o => { o.resolved = 'x'; });
    I.migrate(c); I.applyIntake(c); c.ifName = 'port5'; const p = I.toProject(c); p.withheld = B.withheld(c.brief); const r = C.plan(p); assert.ok(r.ok);
    return { p, main: F.toFortiOS(r, p, 'port5'), notes: F.fortiNotes(r, p, 'port5'), remote: F.toRemoteFortiOS(r, p, 'port5'), rnotes: F.remoteNotes(r, p, 'port5'), routes: F.toRoutesFortiOS(r, p), raw: F.toFortiOSRaw(r, p, 'port5') };
  };
  const w = gen(false), ok = gen(true);
  assert.ok(w.p.withheld.WAN && w.p.withheld['Remote access VPN'], JSON.stringify(w.p.withheld));
  // withheld: no WAN stanza, no remote VPN, no routes; the networks are still there
  assert.ok(!/set role wan/.test(w.main), 'WAN interface must not be generated');
  assert.strictEqual(w.remote.trim(), '', 'remote access CLI must not be generated');
  assert.ok(!/config vpn ipsec|PSK_CHANGE_ME/.test(w.remote + w.main));
  assert.ok(/WITHHELD, NOT GENERATED: WAN/.test(w.notes) && /WITHHELD, NOT GENERATED: Remote access VPN/.test(w.rnotes) && /WITHHELD, NOT GENERATED/.test(F.routesNotes(require('./calc.js').plan(w.p), w.p)));
  assert.ok(/set role lan/.test(w.main) && /config system interface/.test(w.main) && /config firewall address/.test(w.main), 'unaffected planning and CLI continue');
  // answered: the same project generates both
  assert.ok(/set role wan/.test(ok.main) && /config vpn ipsec phase1-interface/.test(ok.remote));
  assert.ok(!/WITHHELD/.test(ok.raw + ok.remote));
});
console.log('Stage 3: Prepare notes');
test('notes are grouped under the requested headings, once, in the one notes box', () => {
  const r = B.scan('Harbourline Dental, 12 staff.\nVLAN 20 Servers: Xero server, NAS. Size for 6\nStaff -> Servers: allow SMB, RDP\nTwo internet lines. Admin is our MSP engineer, from the management VLAN only.');
  const t = B.notes(r);
  const heads = t.split('\n').filter(l => /^## /.test(l)).map(l => l.slice(3));
  assert.deepStrictEqual(heads, B.NOTE_HEADS.filter(h => heads.indexOf(h) >= 0));
  ['Network and device requirements', 'Required traffic flows', 'Infrastructure and hardware', 'Administrative access'].forEach(h => assert.ok(heads.indexOf(h) >= 0, h));
  const once = B.mergeNotes('', t); assert.strictEqual(B.mergeNotes(once, t), once, 'running it twice does not duplicate');
  assert.ok(B.mergeNotes('my own notes', t).startsWith('my own notes\n\n## '));
  assert.strictEqual(B.mergeNotes('keep', ''), 'keep');
});
test('notes do not copy the questions, assumptions or confirmed list (one source: c.brief)', () => {
  const { c } = create('Office, 10 staff. Maybe 5 remote staff. Site-to-site VPN to the head office.');
  ['Outstanding client questions', 'Assumptions requiring confirmation', 'Confirmed client requirements'].forEach(h => assert.ok(c.prep.text.indexOf(h) < 0, h));
  const app = fs.readFileSync(__dirname + '/app.js', 'utf8');
  ['Confirmed client requirements', 'Assumptions requiring confirmation', 'Outstanding client questions'].forEach(h => assert.ok(app.indexOf(h) > 0, 'Prepare shows ' + h));
});
test('the notes read back through Prep.readNotes without inventing items', () => {
  const Prep = require('./prepare.js'), r = B.scan('Harbourline Dental, 12 staff.\nVLAN 20 Servers: Xero server, NAS. Size for 6\nStaff -> Servers: allow SMB, RDP\nTwo internet lines. Admin is our MSP engineer, from the management VLAN only.');
  const f = Prep.readNotes(B.mergeNotes('', B.notes(r)));
  assert.ok(f.networks.some(n => n.vlan === '20') && f.flows.length >= 1 && f.admin.length >= 1);
  assert.ok(!f.devices.some(d => /internet|vpn|remote/i.test(d.name)), 'infrastructure lines must not become devices');
});

console.log('Stage 3: wiring');
test('the button, the Settled flow and the CLI/review warnings are wired', () => {
  const app = fs.readFileSync(__dirname + '/app.js', 'utf8'), html = fs.readFileSync(__dirname + '/index.html', 'utf8');
  assert.ok(/Continue with outstanding questions/.test(app) && !/Move forward anyway/.test(app + html));
  assert.ok(/Brief\.record\(/.test(app) && /Brief\.mergeNotes\(/.test(app) && /Brief\.incompleteNote\(/.test(app) && /Brief\.incomplete\(/.test(app));
  assert.ok(/id="prepbrief"/.test(html) && /<script src="brief\.js">/.test(html));
  assert.ok(/stage3\.test\.js/.test(fs.readFileSync(__dirname + '/.github/workflows/' + fs.readdirSync(__dirname + '/.github/workflows')[0], 'utf8')));
});
console.log('Stage 3: remote staff count carries into the job');
const rem = t => { const r = B.scan(t), f = k => r.fields.find(x => x.key === k); return { on: f('remote'), n: f('remoteCount') }; };
const created = t => { const c = I.newClient('x'); K.apply(c, B.scan(t).fields.filter(f => f.checked)); return c.intake.remote; };
test('every way of saying how many are on the VPN turns remote access on with that number', () => {
  ['11 users on FortiClient. Split tunnel: only the Servers VLAN goes through the tunnel.', '11 VPN users need the file server.', '11 FortiClient users.', '11 staff need VPN access.',
    '11 people connect from home.', 'Remote users: 11.', 'We need VPN for 11 staff.', '11 remote staff.', 'Eleven staff work from home.'].forEach(line => {
    const t = 'Corner Cafe, 40 staff. ' + line, x = rem(t);
    assert.deepStrictEqual([x.n && x.n.value, x.n && x.n.status, x.on && x.on.value, x.on && x.on.status], [11, 'stated', true, 'stated'], line);
    const r = created(t); assert.deepStrictEqual([r.on, String(r.count)], [true, '11'], line);
  });
});
test('every sample brief, any size, keeps its remote staff number', () => {
  const S = require('./sample.js');
  ['small', 'medium', 'large'].forEach(size => { for (let i = 0; i < 40; i++) { const b = S.generate(size), r = created(b.text); assert.deepStrictEqual([r.on, Number(r.count)], [true, b.remote], b.name); } });
});
test('no number is invented: headcount, site-to-site, hedged and contradicted wording', () => {
  ['25 staff and we need a VPN.', 'Site-to-site VPN for 12 users at the branch.', '12 staff use the site-to-site VPN.'].forEach(t => assert.strictEqual(rem(t).n, undefined, t));
  assert.strictEqual(rem('11 users may connect over the VPN later.').n.status, 'inferred');
  assert.strictEqual(rem('No VPN. 11 users on FortiClient.').n.status, 'conflict');
});
test('the "remote access is off" panel can really be hidden', () => {
  assert.ok(/\.remoteoff\[hidden\]\s*\{\s*display:\s*none/.test(fs.readFileSync(__dirname + '/style.css', 'utf8')));
});
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
