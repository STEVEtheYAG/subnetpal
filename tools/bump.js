// Bump the cache version everywhere it must match: sw.js CACHE, the Lab iframe ?v= in index.html, the Lab "build N" banner and the bob ?v= tags.
// Usage: node tools/bump.js 78
const fs = require('fs'), path = require('path'), n = Number(process.argv[2]);
if (!(n > 0)) { console.error('usage: node tools/bump.js <N>'); process.exit(1); }
const f = p => path.join(__dirname, '..', p);
const ed = (p, pairs) => { let s = fs.readFileSync(f(p), 'utf8'); pairs.forEach(([re, to]) => { s = s.replace(re, to); }); fs.writeFileSync(f(p), s); };
ed('sw.js', [[/subnetpal-v\d+/, 'subnetpal-v' + n]]);
ed('calc.test.js', [[/subnetpal-v\d+/g, 'subnetpal-v' + n]]);   // the cache-bump tests pin the current number
ed('index.html', [[/lab\/index\.html\?v=\d+/g, 'lab/index.html?v=' + n]]);
ed('lab/index.html', [[/SubnetPal Lab build \d+/, 'SubnetPal Lab build ' + n], [/bobcheck\.js\?v=\d+/, 'bobcheck.js?v=' + n], [/bob\.js\?v=\d+/, 'bob.js?v=' + n], [/planbar\.js\?v=\d+/, 'planbar.js?v=' + n]]);
console.log('bumped to', n);
