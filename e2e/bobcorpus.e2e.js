// Bob corpus: full SubnetPal builds pasted into the Lab mock, then checked by Bob. A good build may
// only leave the findings tests/lib/corpus.js expects (the hand steps). Needs Playwright: node e2e/bobcorpus.e2e.js
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), assert = require('assert');
const K = require('../tests/lib/corpus.js');
const builds = K.builds(require('../intake.js'), require('../calc.js'), require('../calc6.js'), require('../format.js'));
const PORT = 8733; let passed = 0, failed = 0;
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  for (const b of builds) {
    try {
      assert.deepStrictEqual(b.errors, []);
      const pg = await browser.newPage(); await pg.goto(`http://localhost:${PORT}/lab/index.html`); await pg.waitForTimeout(700);
      await pg.addScriptTag({ url: `http://localhost:${PORT}/tests/lib/corpus.js` });
      const out = await pg.evaluate(ls => window.Corpus.paste(ls), b.lines);
      assert.deepStrictEqual(out.refused, [], 'lines the Lab refused');
      assert.deepStrictEqual(K.unexpected(b.name, out.findings), [], 'false alarms');
      await pg.close(); passed++;
    } catch (e) { failed++; console.log('  FAIL ' + b.name + '\n' + String(e.message || e)); }
  }
  await browser.close(); srv.kill();
  console.log(passed + ' passed, ' + failed + ' failed'); process.exit(failed ? 1 : 0);
})();
