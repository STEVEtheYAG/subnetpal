/* SubnetPal service worker: precache everything, serve cache-first, refresh in the background.
   Bump CACHE when you deploy changes so installed copies pick them up. */
const CACHE = 'subnetpal-v107';
const ASSETS = [
  './', './index.html', './style.css', './theme.js', './briefview.js', './app.js', './addrclass.js', './calc.js', './calc6.js', './access.js', './contract.js', './docread.js', './vendor/pdf.min.mjs', './vendor/pdf.worker.min.mjs', './webcat.js','./cards.js','./suggest.js','./intake.js', './store.js','./groups.js', './remote.js', './routes.js', './policy.js', './prepare.js', './draw.js','./format.js', './guide.js', './status.js', './report.js', './topology.js', './lab.js', './home.js', './sample.js', './brief.js', './lab/index.html', './lab/bob.js', './lab/sdwan.js', './lab/planbar.js', './bobcheck.js', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));   // 'reload': skip the browser's HTTP cache, so a new version never precaches old files
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      const hit = await cache.match(req, { ignoreSearch: true });
      const refresh = fetch(req).then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
      if (hit) { e.waitUntil(refresh); return hit; }
      const res = await refresh;
      if (res) return res;
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    })
  );
});
