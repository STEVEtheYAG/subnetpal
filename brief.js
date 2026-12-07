/* SubnetPal - Brief scraper: one pass over a brief or contract that pulls out what matters, in Bob's reading order
   (client, people and devices, networks, flows, internet, VPN, admin, prove it). Reuses Contract (prose) and Prep.readNotes (notes layout).
   Pure, no DOM, no storage: the text is never kept here. window.Brief / Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./contract.js'), require('./prepare.js'));
  else root.Brief = factory(root.Contract, root.Prep);
}(typeof self !== 'undefined' ? self : this, function (Contract, Prep) {
  'use strict';

  const GROUPS = [
    { id: 'client', title: 'Client and site' },
    { id: 'people', title: 'People and devices' },
    { id: 'networks', title: 'Networks (VLANs)' },
    { id: 'flows', title: 'Who reaches what' },
    { id: 'wan', title: 'Internet (WAN)' },
    { id: 'vpn', title: 'VPN' },
    { id: 'admin', title: 'Admin access' },
    { id: 'prove', title: 'Prove it' },
  ];
  const GROUP_OF = { name: 'client', site: 'client', industry: 'client', dualWan: 'wan', internetType: 'wan', remote: 'vpn', remoteCount: 'vpn', siteVpn: 'vpn' };

  // Prose paragraphs hold several statements on one line; readNotes reads one per line. Split at sentence ends and at ", but" / " but ".
  function clauses(text) {
    return String(text || '').replace(/([.!?])[ \t]+(?=[A-Z0-9"(])/g, '$1\n').replace(/,?[ \t]+but[ \t]+(?=[a-z])/gi, '.\n');
  }

  // text -> { ok, error?, groups:[{ id, title, items:[{ label, value, hit, key? }] }], terms:[string], fields:[contract fields], count }
  function scan(text) {
    const c = Contract.extract(text);
    if (!c.ok) return { ok: false, error: c.error.replace('contract text', 'brief').replace('.txt file', '.txt, .pdf or .docx file'), groups: [], terms: [], fields: [], count: 0 };
    const n = Prep.readNotes(clauses(text));
    const by = {}; GROUPS.forEach(g => { by[g.id] = []; });
    // BRIEF-01/02: every item carries Stated / Inferred / Conflict and the sentence it came from. Notes-layout items (VLANs, flows, admin, tests) are
    // never applied by Create; they are marked Inferred when their line is hedged.
    const st = line => (Contract.HEDGE_S.test(String(line || '')) ? 'inferred' : 'stated');
    c.fields.forEach(f => by[GROUP_OF[f.key] || 'people'].push({ key: f.key, label: f.label, value: f.display, hit: f.hit || '', status: f.status, sentence: f.sentence }));
    if (n.client && !c.fields.some(f => f.key === 'name')) by.client.push({ label: 'Client name', value: n.client, hit: n.client, status: 'stated' });
    n.networks.forEach(v => by.networks.push({ label: (v.vlan ? 'VLAN ' + v.vlan + ' ' : '') + v.name, value: v.size ? (v.size === 1 ? '1 device' : 'about ' + v.size + ' devices') : (v.members || ''), hit: v.name, status: st(v.raw || v.members) }));
    n.flows.forEach(f => by.flows.push({ label: f.who + ' → ' + f.what, value: f.how || 'allow', hit: f.raw || '', status: st(f.raw) }));
    if (n.wanPort) by.wan.push({ label: 'WAN port', value: n.wanPort, hit: n.wanPort, status: 'stated' });
    if (n.remote && !c.fields.some(f => f.key === 'remoteCount')) by.vpn.push({ label: 'Remote staff', value: String(n.remote), hit: '', status: 'inferred' });
    n.admin.forEach(a => by.admin.push({ label: 'Admin', value: a, hit: a, status: st(a) }));
    n.prove.forEach(a => by.prove.push({ label: 'Test', value: a, hit: a, status: st(a) }));
    const groups = GROUPS.map(g => ({ id: g.id, title: g.title, items: by[g.id] })).filter(g => g.items.length);
    const terms = []; groups.forEach(g => g.items.forEach(i => { if (i.hit && i.hit.length >= 3 && terms.indexOf(i.hit) < 0) terms.push(i.hit); }));
    const rv = Contract.review(c.fields, c.missing);
    return { ok: true, groups, terms, fields: c.fields, missing: c.missing, questions: rv.questions, open: rv.open, count: groups.reduce((s, g) => s + g.items.length, 0) };
  }

  // text + terms -> [{ t, mark }] segments, case-insensitive, overlaps merged, so the page can wrap the marks.
  function highlight(text, terms) {
    const s = String(text == null ? '' : text), low = s.toLowerCase(), rng = [];
    (terms || []).forEach(t => {
      const w = String(t || '').toLowerCase(); if (w.length < 3) return;
      let i = low.indexOf(w); while (i >= 0 && rng.length < 2000) { rng.push([i, i + w.length]); i = low.indexOf(w, i + w.length); }
    });
    rng.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged = []; rng.forEach(r => { const l = merged[merged.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else merged.push(r.slice()); });
    const out = []; let p = 0;
    merged.forEach(r => { if (r[0] > p) out.push({ t: s.slice(p, r[0]), mark: false }); out.push({ t: s.slice(r[0], r[1]), mark: true }); p = r[1]; });
    if (p < s.length) out.push({ t: s.slice(p), mark: false });
    return out;
  }

  return { GROUPS, scan, highlight };
}));
