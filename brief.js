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
    const n = Prep.readNotes(clauses(text)), F = facts(text);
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
    ['adminWho', 'adminWhere'].forEach(k => { const a = F[k] && F[k].sentence; if (a && !by.admin.some(x => x.value === a)) by.admin.push({ label: 'Admin', value: a, hit: a, status: F[k].status }); });
    n.prove.forEach(a => by.prove.push({ label: 'Test', value: a, hit: a, status: st(a) }));
    const groups = GROUPS.map(g => ({ id: g.id, title: g.title, items: by[g.id] })).filter(g => g.items.length);
    const terms = []; groups.forEach(g => g.items.forEach(i => { if (i.hit && i.hit.length >= 3 && terms.indexOf(i.hit) < 0) terms.push(i.hit); }));
    const rv = Contract.review(c.fields, c.missing);
    const checklist = buildChecklist(c.fields, F);
    return { ok: true, groups, terms, fields: c.fields, missing: c.missing, questions: rv.questions, open: rv.open, checklist, summary: summarise(checklist), count: groups.reduce((s, g) => s + g.items.length, 0) };
  }

  // ---- Stage 3: the missing-information checklist ----
  // Four statuses, never a guess: confirmed (the brief states it), confirm (hedged or conflicting: needs the client), missing (not in the brief),
  // na (not needed for this job, or not assessable yet). A conflict is always 'confirm' with conflict:true, never 'confirmed'.
  const ST_LABEL = { confirmed: 'Confirmed', confirm: 'Requires confirmation', missing: 'Missing information', na: 'Not applicable' };
  const ST_ICON = { confirmed: '✓', confirm: '!', missing: '✕', na: '–' };
  const WANW = /\b(wan|internet|isp|line|lines|fib(?:re|er)|nbn|broadband|connection|uplink|circuit|link)\b/i;
  const VPNW = /\b(site.?to.?site|s2s|ipsec|vpn tunnel|tunnel|branch|head office|remote site|second site|other site|peer)\b/i;
  const IP4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b(?!\/\d)/;
  const SUBNET = /\b\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}\b|\b(?:remote|branch|site)\s+(?:lan|subnets?|networks?)\b[^.]{0,40}\b\d{1,3}(?:\.\d{1,3}){3}\b/i;
  const FACTS = {
    wanAddr: { all: [WANW, /\b(static(?:ally)?|dhcp|pppoe)\b/i], variant: s => (s.match(/\bstatic(?:ally)?\b|\bdhcp\b|\bpppoe\b/gi) || []).map(x => /^static/i.test(x) ? 'static' : x.toLowerCase()) },
    wanIp: { all: [WANW, /\bstatic\b/i, IP4] },
    isp: { all: [/\b(isp|telstra|optus|tpg|aussie broadband|iinet|vodafone|vocus|superloop|comcast|verizon|virgin|spectrum|at&t|nbn|fib(?:re|er)|dsl|cable|starlink|5g|lte|leased line|fixed wireless|ethernet)\b/i] },
    speed: { all: [/\b\d+(?:\.\d+)?\s*(?:\/\s*\d+(?:\.\d+)?\s*)?(?:mbps|gbps|mb\/s|gb\/s|mbit|gbit|meg)\b/i] },
    wan2: { all: [/\b(second|secondary|backup|fail-?over|dual|two (?:internet )?(?:lines|wans?|links)|wan ?2|primary|load.?balanc|active.?active|sd-wan)\b/i, /\b(fail-?over|backup|standby|load.?balanc|active.?active|both lines|primary)\b/i], variant: s => [/load.?balanc|active.?active|both lines/i.test(s) ? 'balance' : 'failover'] },
    vpnPeer: { all: [VPNW, /\b\d{1,3}(?:\.\d{1,3}){3}\b(?!\/\d)|\b(?:ddns|dynamic dns|fqdn)\b/i] },
    vpnSubnets: { all: [VPNW, SUBNET] },
    vpnAuth: { all: [VPNW, /\b(pre-?shared key|psk|certificates?|ikev2|eap)\b/i], variant: s => [/certificate|eap/i.test(s) ? 'cert' : 'psk'] },
    remoteAuth: { all: [/\b(mfa|2fa|multi-?factor|two-?factor|fortitoken|authenticator|otp|saml|sso|azure ad|entra|ldap|radius|active directory|local users?|certificates?|no mfa)\b/i, /\b(vpn|remote|forticlient|home|login|log in|sign.?in|staff)\b/i] },
    serverRoles: { all: [/\b(file server|print server|domain controller|dc|active directory|web server|mail server|exchange|database|sql|erp|xero|myob|nas|backup server|dns server|dhcp server|application server|app server|terminal server|rds|citrix|hyper-?v|vmware|esxi|pacs|ehr|emr)\b/i] },
    serverPorts: { all: [/\b(?:tcp|udp|ports?)\s*[:\/]?\s*\d{2,5}\b|\b\d{2,5}\/(?:tcp|udp)\b|\b(rdp|smb|cifs|https?|ssh|sftp|ftp|sql|mysql|smtp|imap|dns|ntp|ldap|kerberos|sip|dicom|hl7)\b/i, /\b(server|nas|reach|access|allow|open|expose|publish|port)\b/i] },
    vlanSupport: { all: [/\b(switch(?:es)?|access points?|aps?|wi-?fi)\b/i, /\b(vlans?|managed|802\.1q|trunk|unmanaged|ssids?|tagging)\b/i] },
    adminWho: { all: [/\b(admin|administrat|super_admin|managed service|msp)/i, /\b(engineer|it (?:manager|provider|support|team|staff|person|contractor)|msp|managed service|helpdesk|consultant|contractor|owner|office manager|practice manager|director|network team|will (?:manage|administer|administrate)|@)/i] },
    adminWhere: { all: [/\b(admin|administrat|super_admin|managed service|msp|trusted hosts?)/i, /\b(from|via|over|only|trusted hosts?|management (?:network|vlan|subnet)|mgmt|on-?site|remote(?:ly)?|vpn|\d{1,3}(?:\.\d{1,3}){3})\b/i] },
  };
  // text -> { key: { status:'stated'|'inferred', conflict, sentence } | null }
  function facts(text) {
    const ss = Contract.sentences(clauses(text)), out = {};
    Object.keys(FACTS).forEach(k => {
      const d = FACTS[k], hits = ss.filter(x => d.all.every(re => re.test(x)));
      if (!hits.length) { out[k] = null; return; }
      const firm = hits.find(x => !Contract.HEDGE_S.test(x));
      let conflict = false;
      if (d.variant) { const vs = hits.map(d.variant); conflict = vs.some((a, i) => vs.some((b, j) => i !== j && !a.some(x => b.indexOf(x) >= 0))); }
      out[k] = { status: firm ? 'stated' : 'inferred', conflict, sentence: (firm || hits[0]).slice(0, 200) };
    });
    return out;
  }
  const fstate = f => (f ? (f.conflict ? 'confirm' : f.status === 'stated' ? 'confirmed' : 'confirm') : 'missing');
  // what a field holds, for deciding which conditional items apply: true / false / null (not known, or in conflict)
  function need(fields, key, test) {
    const f = fields.find(x => x.key === key); if (!f || f.status !== 'stated') return null;   // hedged or conflicting answers decide nothing yet
    return test ? !!test(f.value) : !!f.value;
  }
  function buildChecklist(fields, F) {
    const out = [], by = k => fields.find(x => x.key === k);
    const add = (id, label, st, extra) => out.push(Object.assign({ id, label, status: st, conflict: false, reason: '', quote: '', key: '', blocks: '' }, extra));
    const fromField = (id, label, key, extra) => { const f = by(key); add(id, label, !f ? 'missing' : f.status === 'stated' ? 'confirmed' : 'confirm', Object.assign({ key, conflict: !!f && f.status === 'conflict', quote: f ? (f.sentence || '').slice(0, 160) : '' }, extra)); };
    const fromFact = (id, label, k, extra) => { const f = F[k]; add(id, label, fstate(f), Object.assign({ conflict: !!(f && f.conflict), quote: f ? f.sentence : '' }, extra)); };
    // applies: true -> assess; false/null -> not applicable, with the reason
    const cond = (applies, whyNot, waiting, fn) => { if (applies === true) fn(); else return [applies === false ? whyNot : waiting]; };
    const naItem = (id, label, reason) => add(id, label, 'na', { reason });
    const dual = need(fields, 'dualWan'), svpn = need(fields, 'siteVpn'), rem = need(fields, 'remote');
    const sw = by('serversWhere'), srv = !sw || sw.status !== 'stated' ? null : sw.value === 'onprem';
    const seg = ['guest', 'iot', 'cameras', 'pos', 'voice', 'printers'].some(k => need(fields, k) === true) || srv === true;

    // Internet
    fromField('dualWan', 'Internet lines (one or two)', 'dualWan', { reason: 'Decides single or dual WAN.' });
    fromField('internetType', 'Internet provider and line type', 'internetType');
    if (by('internetType')) { /* field wins */ } else if (F.isp) { out.pop(); fromFact('isp', 'Internet provider and line type', 'isp'); }
    fromFact('speed', 'Line speed', 'speed');
    fromFact('wanAddr', 'WAN addressing (static, DHCP or PPPoE)', 'wanAddr', { blocks: 'WAN', reason: 'Decides how the WAN port is set up.' });
    const wa = F.wanAddr && !F.wanAddr.conflict && F.wanAddr.status === 'stated' ? ((FACTS.wanAddr.variant(F.wanAddr.sentence).indexOf('static') >= 0) ? true : false) : null;
    if (wa === true) fromFact('wanIp', 'Static WAN address, mask and gateway', 'wanIp', { blocks: 'WAN' });
    else naItem('wanIp', 'Static WAN address, mask and gateway', wa === false ? 'WAN is DHCP or PPPoE, no static address needed.' : 'Only needed for a static WAN. Not assessed until WAN addressing is confirmed.');
    if (dual === true) fromFact('wan2', 'Second line: failover or load share, and its provider', 'wan2', { reason: 'Needed for dual WAN.' });
    else naItem('wan2', 'Second line: failover or load share, and its provider', dual === false ? 'One internet line, no second WAN.' : 'Only needed for dual WAN. Not assessed until the number of lines is confirmed.');
    // Site-to-site VPN
    fromField('siteVpn', 'Site-to-site VPN needed?', 'siteVpn');
    [['vpnPeer', 'VPN peer public IP or address'], ['vpnSubnets', 'Remote site subnets'], ['vpnAuth', 'VPN authentication (pre-shared key or certificate)']].forEach(([k, label]) => {
      if (svpn === true) fromFact(k, label, k, { blocks: 'Site-to-site VPN' });
      else naItem(k, label, svpn === false ? 'No site-to-site VPN.' : 'Only needed for a site-to-site VPN. Not assessed until that is confirmed.');
    });
    // Remote access
    fromField('remote', 'Remote access (staff VPN) needed?', 'remote');
    if (rem === true) fromFact('remoteAuth', 'Remote staff sign-in and MFA', 'remoteAuth', { blocks: 'Remote access VPN' });
    else naItem('remoteAuth', 'Remote staff sign-in and MFA', rem === false ? 'No remote access.' : 'Only needed for remote access. Not assessed until that is confirmed.');
    // Servers
    fromField('serversWhere', 'Servers on-site?', 'serversWhere');
    [['serverRoles', 'Server roles', ''], ['serverPorts', 'Server ports and services', '']].forEach(([k, label, blocks]) => {
      if (srv === true) fromFact(k, label, k, { blocks });
      else naItem(k, label, srv === false ? 'Cloud only, no on-site servers.' : 'Only needed with on-site servers. Not assessed until that is confirmed.');
    });
    // Switches, APs, admin
    if (seg) fromFact('vlanSupport', 'Switch and access point VLAN support', 'vlanSupport');
    else naItem('vlanSupport', 'Switch and access point VLAN support', 'No separate networks asked for, so VLAN support is not needed.');
    fromFact('adminWho', 'Who administers the firewall', 'adminWho');
    fromFact('adminWhere', 'Where admins connect from', 'adminWhere', { reason: 'Used for trusted hosts.' });
    return out;
  }
  function summarise(list) { const n = { confirmed: 0, confirm: 0, missing: 0, na: 0, conflict: 0 }; (list || []).forEach(i => { n[i.status]++; if (i.conflict) n.conflict++; }); n.outstanding = n.confirm + n.missing; return n; }

  // Checklist items still open -> client questions in the shape Contract.review makes. Skips items the user ticked on the review screen
  // (tickedKeys) and keys already open, so nothing is asked twice. Never fills a value: the answer is the client's.
  function outstanding(list, open, tickedKeys) {
    const have = {}; (open || []).forEach(o => { have[o.key] = true; }); (tickedKeys || []).forEach(k => { have[k] = true; });
    const out = [];
    (list || []).forEach(i => {
      if (i.status !== 'confirm' && i.status !== 'missing') return;
      const key = i.key || 'cl_' + i.id; if (have[key]) return; have[key] = true;
      const st = i.conflict ? 'conflict' : i.status === 'missing' ? 'missing' : 'inferred';
      const q = st === 'missing' ? i.label + ': the brief does not say.' + (i.reason ? ' ' + i.reason : '') : st === 'conflict' ? 'The brief gives conflicting information about ' + i.label.toLowerCase() + (i.quote ? ' (brief: "' + i.quote + '")' : '') + '. Which is right?' : 'Please confirm ' + i.label.toLowerCase() + (i.quote ? ' (brief: "' + i.quote + '")' : '') + '.';
      out.push({ key, label: i.label, status: st, value: '', alts: [], area: i.blocks || 'Networks and policies', material: false, needs: !!i.blocks, quote: i.quote, q });
    });
    return out;
  }
  // Merge new open items into the ones a job already has: one entry per key, and an answered (resolved) entry stays answered.
  function mergeOpen(prev, add) {
    const out = (prev || []).slice(), at = {}; out.forEach((o, i) => { at[o.key] = i; });
    (add || []).forEach(o => { if (at[o.key] === undefined) { at[o.key] = out.length; out.push(o); } });
    return out;
  }
  // Unanswered items that stop a valid config for an area: the CLI and Things to review say so.
  const incomplete = brief => ((brief && Array.isArray(brief.open) && brief.open) || []).filter(o => o && o.needs && !o.resolved);
  // area -> [labels] for unanswered items that stop a valid config. format.js leaves those parts out of the CLI.
  function withheld(brief) { const out = {}; incomplete(brief).forEach(o => { (out[o.area] = out[o.area] || []).push(o.label); }); return out; }
  const GENERATED = ['WAN', 'Remote access VPN'];   // areas the CLI covers; other areas (site-to-site VPN) are not generated at all
  function incompleteNote(brief) {
    const l = incomplete(brief); if (!l.length) return '';
    const areas = []; l.forEach(o => { if (areas.indexOf(o.area) < 0) areas.push(o.area); });
    const cut = areas.filter(x => GENERATED.indexOf(x) >= 0), other = areas.filter(x => GENERATED.indexOf(x) < 0);
    return 'INCOMPLETE: ' + areas.join(', ') + '. Still to ask the client: ' + l.map(o => o.label).join('; ') + '. Nothing was guessed. ' +
      (cut.length ? cut.join(' and ') + ' CLI is WITHHELD (left out) until answered; ' : '') + (other.length ? other.join(' and ') + ' is not generated by SubnetPal; ' : '') + 'networks, DHCP, addresses and policies are still generated.\n\n';
  }
  // Ticked review rows -> what the job keeps as confirmed, with the sentence each came from.
  const confirmed = fields => (fields || []).filter(f => f.checked).map(f => ({ key: f.key, label: f.label, value: f.display, status: f.status, quote: (f.sentence || '').slice(0, 160) }));

  // What the job keeps after the review screen: one c.brief with the confirmed items, assumptions, and every open question (review + checklist,
  // one entry per key, source sentence kept). rv = Contract.review(fields, missing). Pure, so the test runs the same code the app does.
  function record(res, fields, tickedKeys, prevOpen, rv) {
    const extra = res.checklist ? outstanding(res.checklist, rv.open, tickedKeys) : [], open = mergeOpen((prevOpen || []).concat(rv.open), extra), inferred = [];
    (res.groups || []).forEach(g => g.items.forEach(i => { if (!i.key && i.status === 'inferred') inferred.push(i.label + (i.value ? ': ' + i.value : '') + ' (Inferred, from the notes layout)'); }));
    return { brief: { v: 1, at: new Date().toISOString(), open, questions: open.filter(o => !o.resolved).map(o => o.q), assumptions: rv.assumptions.concat(inferred), confirmed: confirmed(fields) }, added: rv.open.concat(extra) };
  }
  // Notes-layout items -> headed sections for the one Prepare notes box. Confirmed requirements, assumptions and open questions are NOT copied
  // here: they stay on the job (c.brief) and Prepare shows them live, so there is one source for each.
  const NOTE_HEADS = ['Network and device requirements', 'Required traffic flows', 'Infrastructure and hardware', 'Administrative access', 'Tests to prove it works'];
  function notes(res) {
    if (!res || !res.ok) return '';
    const g = id => (res.groups.find(x => x.id === id) || { items: [] }).items;
    const sec = [
      [NOTE_HEADS[0], g('networks').map(i => i.label + (i.value ? ': ' + i.value : ''))],
      [NOTE_HEADS[1], g('flows').map(i => i.label + ': ' + i.value)],
      [NOTE_HEADS[2], g('wan').concat(g('vpn')).map(i => i.label + ' - ' + i.value)],
      [NOTE_HEADS[3], g('admin').map(i => i.value)],
      [NOTE_HEADS[4], g('prove').map(i => i.value)],
    ].filter(s => s[1].length);
    return sec.map(s => '## ' + s[0] + '\n' + s[1].join('\n')).join('\n\n');
  }
  // Add the notes once: if the box already has these headings it is left alone.
  function mergeNotes(existing, add) {
    const cur = String(existing || ''); if (!add) return cur;
    if (NOTE_HEADS.some(h => cur.indexOf('## ' + h) >= 0)) return cur;
    return (cur.trim() ? cur.replace(/\s+$/, '') + '\n\n' : '') + add;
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

  return { GROUPS, ST_LABEL, ST_ICON, NOTE_HEADS, scan, highlight, facts, outstanding, mergeOpen, incomplete, withheld, incompleteNote, confirmed, record, notes, mergeNotes };
}));
