// Brief viewer store and wiring (briefview.js).   node briefview.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const BriefView = require('./briefview.js');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL ' + name + ': ' + e.message); } };
const fake = () => { const u = { made: [], gone: [], createObjectURL(b) { u.made.push(b); return 'blob:' + u.made.length; }, revokeObjectURL(x) { u.gone.push(x); } }; return u; };
const file = name => ({ name, size: 4, slice: (a, b, type) => ({ type }) });

test('a PDF gets a viewer URL typed as PDF', () => {
  const u = fake(), s = BriefView.create(u);
  s.set('a', { file: file('c.pdf'), kind: 'pdf', text: 'hello' });
  assert.deepStrictEqual(s.get('a'), { name: 'c.pdf', url: 'blob:1', text: 'hello' });
  assert.strictEqual(u.made[0].type, 'application/pdf');
});
test('Word, text and pasted briefs keep text only', () => {
  const u = fake(), s = BriefView.create(u);
  s.set('a', { file: file('c.docx'), kind: 'docx', text: 'word' });
  s.set('b', { text: 'pasted' });
  assert.strictEqual(s.get('a').url, ''); assert.strictEqual(s.get('b').text, 'pasted'); assert.strictEqual(u.made.length, 0);
});
test('jobs are separate, and replacing or dropping releases the URL', () => {
  const u = fake(), s = BriefView.create(u);
  s.set('a', { file: file('1.pdf'), kind: 'pdf' });
  assert.strictEqual(s.get('b'), null);
  s.set('a', { file: file('2.pdf'), kind: 'pdf' }); s.drop('a');
  assert.deepStrictEqual(u.gone, ['blob:1', 'blob:2']); assert.strictEqual(s.get('a'), null);
});
test('nothing to show stores nothing', () => { const s = BriefView.create(fake()); s.set('a', { text: '  ' }); assert.strictEqual(s.get('a'), null); });
test('the store never touches web storage', () => assert.ok(!/localStorage|sessionStorage|indexedDB/.test(read('briefview.js'))));
test('popout is in the page, loaded and cached offline', () => {
  const html = read('index.html'), app = read('app.js');
  ['id="briefdlg"', 'id="briefframe"', 'id="briefopen"', 'id="briefdown"', 'src="briefview.js"'].forEach(x => assert.ok(html.includes(x), x));
  assert.ok(read('sw.js').includes("'./briefview.js'"));
  const body = app.slice(app.indexOf('function viewBrief('), app.indexOf('function selectClient('));
  assert.ok(body.includes('showModal') && !body.includes('data-tab="prepare"'), 'opens a popout, not Prepare');
});
test('the button state is painted at startup, not only on job switch', () => assert.ok(read('app.js').includes('renderClientSel(); renderIntake(); recalc(); paintBriefBtn();\n') && read('app.js').split('recalc(); paintBriefBtn();').length >= 3));
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
