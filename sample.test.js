// Sample client brief generator (sample.js).   node sample.test.js
'use strict';
const assert = require('assert'), fs = require('fs'), Sample = require('./sample.js'), Prep = require('./prepare.js');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok   ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };
const SEEDS = [1, 2, 3, 42, 99, 12345, 777777, 4000000000];

t('same size and seed give the same brief; a new seed differs', () => {
  assert.strictEqual(Sample.generate('medium', 5).text, Sample.generate('medium', 5).text);
  const set = new Set(SEEDS.map(s => Sample.generate('small', s).text)); assert.ok(set.size >= 6);
});
t('unknown size falls back to small; random seed works', () => {
  assert.strictEqual(Sample.generate('huge', 1).size, 'small');
  assert.ok(Sample.generate('large').text.length > 500);
});
t('sizes scale: staff, VLANs, remote users, WAN lines', () => {
  SEEDS.forEach(s => {
    const a = Sample.generate('small', s), b = Sample.generate('medium', s), c = Sample.generate('large', s);
    assert.ok(a.staff >= 8 && a.staff <= 22 && b.staff >= 45 && b.staff <= 140 && c.staff >= 220 && c.staff <= 520, 'staff ' + [a.staff, b.staff, c.staff]);
    assert.ok(a.vlans.length < c.vlans.length && c.vlans.length >= 9);
    assert.strictEqual(a.wanCount, 1); assert.strictEqual(c.wanCount, 2);
    assert.ok(a.remote <= 3 && c.remote >= 30);
    assert.ok(c.siteVpn);
  });
});
t('every brief has all the sections a real brief has', () => {
  ['small', 'medium', 'large'].forEach(z => SEEDS.forEach(s => {
    const x = Sample.generate(z, s).text;
    ['CLIENT BRIEF:', 'PEOPLE', 'DEVICES', 'SERVERS', 'ADMINS', 'NETWORK NEEDS', 'FLOWS', 'ADMIN\n', 'REMOTE VPN', 'DONE WHEN'].forEach(h => assert.ok(x.indexOf(h) >= 0, z + ' missing ' + h));
    assert.ok(/\(fictional\)/.test(x));
  }));
});
t('Prepare notes reader finds every VLAN, flow, WAN, remote and proof line', () => {
  ['small', 'medium', 'large'].forEach(z => SEEDS.forEach(s => {
    const b = Sample.generate(z, s), n = Prep.readNotes(b.text);
    assert.strictEqual(n.networks.length, b.vlans.length, z + ' networks');
    assert.ok(n.flows.length >= b.flows.length - 1, z + ' flows ' + n.flows.length + '/' + b.flows.length);
    assert.strictEqual(n.wanPort, 'port1'); assert.ok(n.remote > 0);
    assert.ok(n.prove.length >= 6); assert.ok(n.groups.length >= 3);
    assert.strictEqual(n.client, b.name);
  }));
});
t('VLAN ids are unique and Mgmt is VLAN 99', () => {
  ['small', 'medium', 'large'].forEach(z => SEEDS.forEach(s => {
    const ids = Sample.generate(z, s).vlans.map(v => v.id); assert.strictEqual(new Set(ids).size, ids.length); assert.ok(ids.indexOf(99) >= 0);
  }));
});
t('details fit the Prepare client card', () => {
  const d = Prep.normDetails(Sample.generate('small', 1).details);
  Prep.DETAIL_KEYS.forEach(k => assert.ok(d[k], k));
});
t('contract page: parties, VLAN table, signatures, labelled sample', () => {
  const h = Sample.contractHtml(Sample.generate('medium', 3));
  ['Parties', 'Networks (VLANs)', 'Traffic rules', 'Acceptance', 'Signatures', 'SAMPLE ONLY'].forEach(w => assert.ok(h.indexOf(w) >= 0, w));
});
t('contract page escapes everything', () => {
  const b = Sample.generate('small', 1); b.name = '<img src=x onerror=1>'; b.flows[0] = '<script>x</script>';
  const h = Sample.contractHtml(b); assert.ok(h.indexOf('<img') < 0 && h.indexOf('<script') < 0);
});
t('wired in: script tag, service worker asset, cache bumped, no lookbehind', () => {
  assert.ok(/<script src="sample\.js">/.test(fs.readFileSync('index.html', 'utf8')));
  const sw = fs.readFileSync('sw.js', 'utf8'); assert.ok(sw.indexOf("'./sample.js'") >= 0);
  assert.ok(+/subnetpal-v(\d+)/.exec(sw)[1] >= 92);
  assert.ok(!/\(\?<[=!]/.test(fs.readFileSync('sample.js', 'utf8')));
  ['welcomeSample', 'homeSample', 'sampleRegen', 'samplePrint', 'sampleUse', 'data-ssize="large"'].forEach(id => assert.ok(fs.readFileSync('index.html', 'utf8').indexOf(id) >= 0, id));
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
