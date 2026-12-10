// First-use helpers (home.js): blank-job detection, Next order, step ticks.   node firstuse.test.js
'use strict';
const assert = require('assert'), Home = require('./home.js'), Intake = require('./intake.js');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok   ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

t('a fresh job is blank, a demo is not', () => {
  assert.ok(Home.isBlank(Intake.newClient('New client')));
  assert.ok(!Home.isBlank(Intake.demoClient('accountancy')));
  assert.ok(!Home.isBlank(Intake.demoClient('clinic')));
});
t('a named or staffed job is no longer blank', () => {
  const a = Intake.newClient('New client'); a.name = 'Acme'; assert.ok(!Home.isBlank(a));
  const b = Intake.newClient('New client'); b.intake.counts.staff = 5; assert.ok(!Home.isBlank(b));
  const c = Intake.newClient('New client'); c.intake.remote.on = true; assert.ok(!Home.isBlank(c));
  const d = Intake.newClient('New client'); d.prep = { text: 'notes' }; assert.ok(!Home.isBlank(d));
});
t('allBlank: only placeholders -> welcome; any real job -> job list', () => {
  const x = Intake.newClient('New client'), y = Intake.demoClient('clinic');
  assert.ok(Home.allBlank({ [x.id]: x }));
  assert.ok(!Home.allBlank({ [x.id]: x, [y.id]: y }));
  assert.ok(Home.allBlank({}));
});
t('nextTab follows the tab order and stops at the last tab', () => {
  assert.strictEqual(Home.nextTab('prepare'), 'plan');
  assert.strictEqual(Home.nextTab('plan'), 'diagram');
  assert.strictEqual(Home.nextTab('export'), 'lab');
  assert.strictEqual(Home.nextTab('lab'), null);
  assert.strictEqual(Home.nextTab('nope'), null);
});
t('step strip is Brief, Prepare, Network Plan, Policies, Export', () => {
  assert.strictEqual(Home.STEPS[2].label, 'Network Plan');
  assert.deepStrictEqual(Home.STEPS.map(s => s.id), ['brief', 'prepare', 'plan', 'policies', 'export']);
});
t('step ticks: brief from content, others from seen', () => {
  const c = Intake.newClient('New client');
  assert.ok(!Home.stepDone(c, 'brief') && !Home.stepDone(c, 'plan'));
  c.name = 'Acme'; c.seen = { plan: 1 };
  assert.ok(Home.stepDone(c, 'brief') && Home.stepDone(c, 'plan') && !Home.stepDone(c, 'export'));
  assert.ok(!Home.stepDone(null, 'plan'));
});
t('v84: [hidden] hides the Jobs header, and the welcome title is a real heading', () => {
  const css = require('fs').readFileSync(__dirname + '/style.css', 'utf8'), html = require('fs').readFileSync(__dirname + '/index.html', 'utf8');
  assert.ok(/\.homehead\[hidden\]\s*\{\s*display:\s*none/.test(css));
  assert.ok(/<section id="homeWelcome"[^>]*>\s*<h2>/.test(html));
  assert.ok(/\.welcome h2\s*\{[^}]*font-size:\s*22px/.test(css));
});

t('v86: spacing block present, six tab titles, planks not tapered', () => {
  const css = require('fs').readFileSync(__dirname + '/style.css', 'utf8'), html = require('fs').readFileSync(__dirname + '/index.html', 'utf8');
  assert.ok(/v86 spacing rework/.test(css) && /\.snk\{width:100%!important\}/.test(css));
  ['prepare', 'plan', 'diagram', 'policies', 'remote', 'export'].forEach(k => { assert.ok(new RegExp('#body-' + k + '::before\\{content:"').test(css), k); assert.ok(html.indexOf('id="body-' + k + '"') > 0, k); });
});

t('v88: System Settings pill holds the tools; yellow Playground tab wired', () => {
  const css = require('fs').readFileSync(__dirname + '/style.css', 'utf8'), html = require('fs').readFileSync(__dirname + '/index.html', 'utf8');
  const pop = html.slice(html.indexOf('id="syspop"'), html.indexOf('</header>'));
  ['themeBtn', 'tpop', 'btnSplit', 'btnInstall', 'btnBackup2', 'netpill'].forEach(i => assert.ok(pop.indexOf('id="' + i + '"') > 0, i));
  assert.ok(/<button id="labtab"[^>]*>\s*<span>Open FortiGate Playground<\/span>/.test(html) && /id="labclose"/.test(html));
  assert.ok(/\.labtab\s*\{[^}]*#facc15/.test(css) && /\.labtab:hover/.test(css) && /\.labtab:focus-visible/.test(css));
});

t('v89: Playground slide animation present and reduced-motion safe', () => {
  const css = require('fs').readFileSync(__dirname + '/style.css', 'utf8'), js = require('fs').readFileSync(__dirname + '/app.js', 'utf8');
  assert.ok(/@keyframes labin/.test(css) && /@keyframes labout/.test(css) && /prefers-reduced-motion: reduce\) \{ body\.labanim/.test(css));
  assert.ok(/labanim/.test(js) && /prefers-reduced-motion/.test(js));
});

t('v97: Delete empty jobs only lists untouched blank jobs', () => {
  const I = Intake, H = Home, fs = require('fs');
  const mk = (id, upd, f) => { const c = I.newClient('New client'); c.id = id; c.updated = upd; if (f) f(c); return c; };
  const cl = { a: mk('a', 1), b: mk('b', 2, c => { c.name = 'Acme'; }), c: mk('c', 3), d: mk('d', 4, c => { c.intake.counts.staff = 5; }) };
  assert.deepStrictEqual(H.blankIds(cl).sort(), ['a', 'c']);
  assert.deepStrictEqual(H.blankIds({ a: mk('a', 1), b: mk('b', 9), c: mk('c', 5) }).sort(), ['a', 'c']);
  assert.deepStrictEqual(H.blankIds({ a: mk('a', 1) }), []);
  assert.deepStrictEqual(H.blankIds({ a: mk('a', 1, c => { c.name = 'X'; }) }), []);
  assert.ok(/Firewall-PAL<\/span>/.test(fs.readFileSync(__dirname + '/index.html', 'utf8')));
  assert.ok(/id="homeClean"/.test(fs.readFileSync(__dirname + '/index.html', 'utf8')));
});

// v97: KPI chips and filter pills (pure parts)
(function () {
  const assert = require('assert'), Home = require('./home.js'), Policy = require('./policy.js');
  const k = Home.kpis({ a: { id: 'a', status: 'done', brief: { open: [1] } }, b: { id: 'b', brief: { open: [1, 2] } }, c: { id: 'c' } });
  assert.deepStrictEqual(k, { jobs: 3, current: 2, done: 1, open: 2 });
  assert.deepStrictEqual(Home.kpis({}), { jobs: 0, current: 0, done: 0, open: 0 });
  const n = Policy.filterCounts([{ action: 'accept', dst: 'internet' }, { action: 'accept', dst: 'x' }, { action: 'deny', dst: 'internal' }]);
  assert.deepStrictEqual(n, { all: 3, allow: 2, deny: 1, internet: 1 });
  assert.strictEqual(Policy.filterKind({ action: 'deny' }), 'deny');
  const css = require('fs').readFileSync(__dirname + '/style.css', 'utf8');
  assert.ok(css.includes('.kchip') && css.includes('.pill.on') && css.includes('data-f="missing"'));
  console.log('v97 chips and pills ok');
})();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
