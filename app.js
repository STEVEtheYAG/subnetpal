(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const color = i => `hsl(${(i * 47 + 205) % 360} 62% 58%)`;
  const rng = Fmt.rng;
  const SECTIONS = ['prepare', 'plan', 'diagram', 'policies', 'remote', 'export', 'lab'];
  const isPhone = () => matchMedia('(max-width: 899px)').matches;

  // ---------- storage ----------
  // Storage session (store.js): saves are checked and reported, damaged data is kept and never overwritten, backups are validated.
  let session;
  try { session = Store.open(window.localStorage, { migrate: Intake.migrate }); } catch (e) { session = Store.open({ getItem() { throw e; }, setItem() { throw e; } }, {}); }
  const store = session.data;           // restore / start-fresh change it in place, so this stays the live object
  function load() { renderSaveBar(); }
  let saveT;
  function save() { clearTimeout(saveT); saveT = setTimeout(saveNow, 250); }
  function saveNow() {
    const was = session.lastError, r = session.save();
    if (r.ok && !persistAsked) { persistAsked = true; try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* not available */ } }
    if (was !== session.lastError) renderSaveBar();
    return r;
  }
  let persistAsked = false;
  // The bar stays up until a save works (or, for damaged data, until the person decides). It always offers a backup file.
  function renderSaveBar() {
    const bar = $('#savebar'); if (!bar) return;
    const bad = ['corrupt', 'unavailable', 'future', 'migration-failed'].indexOf(session.state) >= 0 || !!session.lastError;
    bar.hidden = !bad; if (!bad) return;
    const dmg = ['corrupt', 'future', 'migration-failed'].indexOf(session.state) >= 0;
    const title = { corrupt: 'Saved data is damaged.', future: 'Saved data is from a newer SubnetPal.', 'migration-failed': 'Saved data could not be upgraded.' }[session.state] || 'Not saved.';
    bar.innerHTML = `<b>${title}</b> ${esc(session.lastError || 'The browser is not allowing saves.')} ` +
      (dmg ? '<button type="button" class="btn sm" id="sbRaw">Download the saved data</button><button type="button" class="btn sm" id="sbFresh">Start fresh (keeps a copy)</button>'
        : '<button type="button" class="btn sm" id="sbBackup">Download a backup now</button><button type="button" class="btn sm" id="sbRetry">Try saving again</button>');
    const on = (id, f) => { const b = $(id, bar); if (b) b.addEventListener('click', f); };
    on('#sbRaw', () => downloadFile('subnetpal-saved-data.txt', session.raw || '', 'text/plain'));
    on('#sbFresh', () => { const r = session.startFresh(); if (r.ok) { toast('Started fresh. The damaged copy is kept on this device.', 3500); ensureClient(); selectClient(store.current); showHome(true); } renderSaveBar(); });
    on('#sbBackup', () => backupNow());
    on('#sbRetry', () => { saveNow(); renderSaveBar(); if (!session.lastError) toast('Saved.'); });
  }
  function downloadFile(name, text, mime) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime || 'application/json' })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function backupNow() {
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    downloadFile(`subnetpal-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`, session.backup());
    try { localStorage.setItem('subnetpal.lastbackup', String(Date.now())); } catch (e) { /* just not remembered */ }
    toast('Backup file downloaded. Keep it somewhere safe.', 3000); renderBackupInfo();
  }
  function renderBackupInfo() {
    const el = $('#backupInfo'); if (!el) return; let t = null; try { t = Number(localStorage.getItem('subnetpal.lastbackup')); } catch (e) { /* ignore */ }
    el.textContent = t ? 'Last backup file made on this device: ' + new Date(t).toLocaleString('en-GB') + '.' : 'No backup file made yet on this device.';
  }
  function bindBackup() {
    $('#btnBackup').addEventListener('click', backupNow);
    const f = $('#restoreFile');
    $('#btnRestore').addEventListener('click', () => f.click());
    f.addEventListener('change', () => {
      const file = f.files && f.files[0]; f.value = ''; if (!file) return;
      const msg = $('#restoreMsg'); msg.textContent = '';
      if (file.size > 5 * 1024 * 1024) { msg.textContent = 'That file is too large to be a SubnetPal backup. Nothing was changed.'; return; }
      file.text().then(text => {
        const r = session.restoreBackup(text);
        if (!r.ok) { msg.textContent = r.errors.slice(0, 4).join(' ') + ' Nothing was changed.'; renderSaveBar(); return; }
        msg.textContent = `Restored ${r.added} job${r.added === 1 ? '' : 's'}. Existing jobs were not replaced.`; renderHome(); renderClientSel(); renderSaveBar();
      }).catch(() => { msg.textContent = 'The file could not be read. Nothing was changed.'; });
    });
    renderBackupInfo();
  }
  const cur = () => store.clients[store.current];
  const project = () => { const p = Intake.toProject(cur()); p.withheld = Brief.withheld(cur().brief); return p; };   // unanswered brief items that stop a valid config: those CLI parts are left out
  // "Added to FortiGate" ticks: stored on the client as done{key:true}. Keys are stable names (network name, 'vpn', policy name), not list positions, so they survive reordering.
  const doneKeyNet = k => k === '__vpn' ? 'vpn' : 'n:' + k;
  const doneKeyPol = p => 'p:' + Policy.policyName(p);
  // Fingerprints of what each item generates now (UX-01). Memoised on the plan object, which is rebuilt on every change.
  let fpMemo = null, fpFor = null;
  const nowPrints = () => { if (!result) return {}; if (fpFor !== result) { try { fpMemo = Status.prints(result, project()); } catch (e) { fpMemo = {}; } fpFor = result; } return fpMemo; };
  const doneState = k => { const c = cur(); return Status.state(c && c.done && c.done[k], nowPrints()[k]); };
  const isDone = k => doneState(k) !== 'none';
  function setDone(k, on) { const c = cur(); if (!c.done) c.done = {}; if (on) c.done[k] = Status.mark(nowPrints()[k] || ''); else delete c.done[k]; save(); }
  const stCls = k => { const st = doneState(k); return st === 'added' ? ' done' : st === 'changed' || st === 'unverified' ? ' stale' : ''; };
  const doneBox = k => { const st = doneState(k); return `<label class="donelab st-${st}" title="${esc(Status.HINT[st])}"><input type="checkbox" class="donechk" data-done="${esc(k)}"${st === 'added' ? ' checked' : ''}><span>${esc(Status.LABEL[st])}</span></label>`; };

  // ---------- state ----------
  let result = null;
  let openSec = 'plan';
  let outView = 'forti';

  // ---------- toast ----------
  let toastT;
  // Error links: "Fix the problem at the top" scrolls to the Things to review box and highlights it.
  const FIXLINK = '<a href="#warn" class="errlink" data-toerr>Fix the problem at the top</a>';
  function goErr() {
    const w = $('#warn'); if (!w) return;
    w.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    const b = w.querySelector('.banner') || w; b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 1800);
  }
  function setPre(el, t, none) { if (t) el.textContent = t; else el.innerHTML = none; }
  document.addEventListener('click', e => { if (e.target.closest('[data-toerr]')) { e.preventDefault(); goErr(); } });
  function toast(msg, ms) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 1600);
  }

  // ---------- clients ----------
  function renderClientSel() {
    const list = Object.values(store.clients).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    $('#topClientSel').innerHTML = list.map(c => `<option value="${esc(c.id)}"${c.id === store.current ? ' selected' : ''}>${esc(c.name || 'New client')}${c.site ? ' · ' + esc(c.site) : ''}</option>`).join('');
    $('#samples').innerHTML = Object.keys(Intake.SAMPLES).map(k => `<button class="btn sm" type="button" data-sample="${esc(k)}">+ ${esc(k)}</button>`).join('');
  }
  // View client contract/brief: a popout over the current tab. The file or text lives in memory only (briefview.js); after a reload only the kept items remain.
  const briefDocs = BriefView.create(URL);
  let briefPick = null, contractPick = null;   // the file last read on the Brief screen / contract box, kept until it is applied
  const briefItems = b => !!(b && (b.confirmed && b.confirmed.length || b.assumptions && b.assumptions.length || b.open && b.open.length));
  function paintBriefBtn() {
    const c = cur(), has = !!(c && (briefItems(c.brief) || briefDocs.get(c.id)));
    const btn = $('#btnViewBrief'); if (!btn) return;
    btn.disabled = !has; btn.title = has ? 'Show the client brief or contract' : 'No brief on this job yet';
  }
  function keptText(c) {
    const b = c.brief || {}, out = [];
    [['Confirmed', b.confirmed], ['Assumptions', b.assumptions], ['Open questions', b.open]].forEach(([h, l]) => {
      if (l && l.length) out.push(h, ...l.map(x => typeof x === 'string' ? '- ' + x : '- ' + [x.label, h === 'Open questions' ? x.q : x.value].filter(Boolean).join(': ')), '');
    });
    const notes = c.prep && c.prep.text; if (notes) out.push('Notes', notes);
    return out.join('\n');
  }
  function paintBriefDlg(asText) {
    const c = cur(), d = briefDocs.get(c.id), pdf = !!(d && d.url) && !asText;
    $('#brieftitle').textContent = (d && d.name) || (c.name || 'Client') + ' brief';
    $('#briefframe').hidden = !pdf; $('#briefbody').hidden = pdf;
    if (pdf) { if ($('#briefframe').getAttribute('src') !== d.url) $('#briefframe').src = d.url; } else if (!d || !d.url) $('#briefframe').removeAttribute('src');
    $('#briefopen').hidden = $('#briefdown').hidden = !(d && d.url);
    if (d && d.url) { $('#briefopen').href = $('#briefdown').href = d.url; $('#briefdown').download = d.name || 'brief.pdf'; }
    const sw = $('#briefswitch'); sw.hidden = !(d && d.url && d.text.trim()); sw.textContent = asText ? 'Show PDF' : 'Show text'; sw.dataset.text = asText ? '1' : '';
    $('#briefnote').hidden = !!d;
    $('#briefpre').textContent = pdf ? '' : (d ? d.text : keptText(c));
  }
  function viewBrief() {
    paintBriefDlg(false);
    const dlg = $('#briefdlg'); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function bindBriefDlg() {
    const dlg = $('#briefdlg'), close = () => { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); };
    $('#briefclose').addEventListener('click', close);
    dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
    $('#briefswitch').addEventListener('click', e => paintBriefDlg(!e.target.dataset.text));
    $('#briefattach').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const id = cur().id;
      try {
        const kind = DocRead.kind(new Uint8Array(await f.arrayBuffer()), f.name);
        const text = kind === 'pdf' && f.size <= DocRead.MAX_BYTES ? '' : await briefFileText(f);
        briefDocs.set(id, { file: f, kind, text }); paintBriefDlg(false);
      } catch (err) { toast((err && err.message) || 'The file could not be read.', 3500); }
      e.target.value = '';
    });
  }
  function selectClient(id) {
    if (id !== freshId) dropFresh();
    store.current = id;
    const c = cur();
    Intake.migrate(c);
    Intake.applyIntake(c);
    renderClientSel(); renderIntake(); recalc(); paintBriefBtn();
  }
  let freshId = null;   // the blank job made by New / Start blank in this visit; dropped again if you leave it untouched
  function dropFresh() {
    const id = freshId; freshId = null;
    const c = id && store.clients[id];
    if (!c || !Home.isBlank(c) || Object.keys(store.clients).length < 2) return;
    delete store.clients[id];
    const l = Object.values(store.clients).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    if (store.current === id) selectClient(l[0].id); else renderClientSel();
    save();
  }
  function addClient(c) {
    c.updated = Date.now(); store.clients[c.id] = c; selectClient(c.id);
  }
  function bindClients() {
    $('#topClientSel').addEventListener('change', e => selectClient(e.target.value));
    $('#btnNew').addEventListener('click', () => {
      const nc = Intake.newClient('New client'); addClient(nc); freshId = nc.id;
      setSideCollapsed(false); const n = $('#i-name'); n.focus(); n.select();
    });
    $('#btnDup').addEventListener('click', () => {
      const copy = JSON.parse(JSON.stringify(cur())); copy.id = Math.random().toString(36).slice(2, 9); copy.name = (copy.name || 'Client') + ' (copy)';
      addClient(copy);
    });
    $('#btnDel').addEventListener('click', () => {
      const c = cur(); if (!c || !confirm(`Delete "${c.name || 'this client'}"? This cannot be undone.`)) return;
      delete store.clients[c.id];
      const left = Object.values(store.clients).sort((a, b) => (b.updated || 0) - (a.updated || 0));
      if (left.length) selectClient(left[0].id); else addClient(Intake.newClient('New client'));
      save();
    });
    // Demo clients (made-up): a whole intake in one tap. Each adds a new client, so nothing you have is overwritten.
    $('#btnDemo').addEventListener('click', () => { addClient(Intake.demoClient('accountancy')); setSideCollapsed(true, true); toast('Demo loaded'); });
    $('#btnDemo2').addEventListener('click', () => { addClient(Intake.demoClient('clinic')); setSideCollapsed(true, true); toast('Demo loaded'); });
    $('#samples').addEventListener('click', e => { const b = e.target.closest('[data-sample]'); if (b) addClient(Intake.sampleClient(b.dataset.sample)); });
  }


  // ---------- home (jobs) ----------
  let briefRes = null;
  function showHome(on) {
    if (on) dropFresh();
    $('#home').hidden = !on; $('#brief').hidden = true; $('#sample').hidden = true; document.body.classList.remove('onsample');
    document.body.classList.toggle('onhome', on);
    briefReset(); if (on) renderHome();
  }
  // New job: the brief screen. Scanning and highlighting are in brief.js; the text is cleared on leaving.
  function briefReset() { briefRes = null; briefPick = null; $('#briefText').value = ''; $('#briefFile').value = ''; $('#briefOut').hidden = true; $('#briefMsg').textContent = ''; }
  function showBrief() { briefReset(); $('#home').hidden = true; $('#brief').hidden = false; document.body.classList.add('onhome'); $('#briefText').focus(); }
  function enterSetup(addNew) {
    if (addNew) { const c = Intake.newClient('New client'); addClient(c); freshId = c.id; }
    showHome(false); setSideCollapsed(false); const n = $('#i-name'); n.focus(); n.select();
  }
  async function briefFileText(f) {
    if (f.size > DocRead.MAX_BYTES) throw new Error('That file is over 25 MB. Paste just the relevant parts.');
    const bytes = new Uint8Array(await f.arrayBuffer()), kind = DocRead.kind(bytes, f.name);
    if (kind === 'doc') throw new Error(DocRead.OLD_DOC_MSG);
    if (kind === 'unknown') throw new Error('That file type is not supported. Choose a .pdf, .docx or .txt file, or paste the text.');
    if (kind === 'docx') return DocRead.docxText(bytes);
    if (kind === 'pdf') return pdfText(bytes);
    if (f.size > 2 * 1024 * 1024) throw new Error('That file is over 2 MB. Paste just the relevant parts.');
    return new TextDecoder('utf-8').decode(bytes);
  }
  function renderBrief() {
    const r = briefRes, m = $('#briefMsg'); $('#briefOut').hidden = !(r && r.ok);
    if (!r) return;
    if (!r.ok) { m.textContent = r.error; return; }
    m.textContent = r.count ? '' : 'Nothing recognisable found. Check the text, or start without a brief.';
    $('#briefMarked').innerHTML = Brief.highlight($('#briefText').value, r.terms).map(x => x.mark ? `<mark>${esc(x.t)}</mark>` : esc(x.t)).join('');
    $('#briefN').textContent = r.count;
    const n = { stated: 0, inferred: 0, conflict: 0 }; r.fields.forEach(f => { n[f.status]++; });
    const sm = r.summary;
    $('#briefCreate').textContent = sm.outstanding ? `Continue with outstanding questions (${sm.outstanding})` : 'Create job from brief';
    $('#briefFound').innerHTML = checklistHtml(r) + `<p class="hint">${n.stated} stated, ${n.inferred} inferred, ${n.conflict} in conflict. Stated items are ticked. Tick an Inferred or Conflict item only after you have checked it (correct the value first). Unticked items are not used for the build and are kept with the job as client questions.</p>` +
      r.groups.map(g => `<h4>${esc(g.title)}</h4>` + g.items.map(i => {
        const f = i.key && r.fields.find(x => x.key === i.key);
        if (f) return cfRow(f, 'bf');
        return `<div class="crow st-${i.status}"><div class="crowhead"><b>${esc(i.label)}</b>${i.value ? ': ' + esc(i.value) : ''}${badge('sbadge-' + i.status, Contract.STATUS_LABEL[i.status])}</div><p class="cnote">Read from the notes layout. Not applied here: add it on the Prepare tab.</p></div>`;
      }).join('')).join('') +
      (r.missing.length ? `<p class="hint">Not in the brief (left blank, not read as No): ${esc(r.missing.map(m => m.label).join(', '))}.</p>` : '');
  }
  // The missing-information checklist: icon + words + colour, so no status relies on colour alone.
  function checklistHtml(r) {
    const sm = r.summary, L = Brief.ST_LABEL, I = Brief.ST_ICON;
    const row = i => `<li class="cl cl-${i.status}"><span class="clst" aria-hidden="true">${I[i.status]}</span> <b>${esc(i.label)}</b> <span class="clword">${esc(L[i.status])}${i.conflict ? ' (conflict)' : ''}</span>${i.quote ? ` <i class="clq">"${esc(i.quote)}"</i>` : ''}${i.reason && i.status !== 'confirmed' ? ` <span class="hint">${esc(i.reason)}</span>` : ''}</li>`;
    const order = ['missing', 'confirm', 'confirmed', 'na'];
    const cnt = { all: r.checklist.length, confirmed: sm.confirmed, confirm: sm.confirm, missing: sm.missing, na: sm.na };
    const pill = (f, l) => `<button type="button" class="pill${f === 'all' ? ' on' : ''}" data-clf="${f}" aria-pressed="${f === 'all'}">${l} <span class="pn">${cnt[f]}</span></button>`;
    return `<div class="checklist" data-f="all"><h4>Is the brief ready to build from?</h4><p class="hint">${sm.confirmed} confirmed, ${sm.confirm} to confirm${sm.conflict ? ` (${sm.conflict} in conflict)` : ''}, ${sm.missing} missing, ${sm.na} not applicable. Only what this job needs is asked for. ` +
      (sm.outstanding ? 'You can continue anyway: unanswered items become client questions and nothing is guessed.' : 'Nothing outstanding.') + `</p><div class="pills" role="group" aria-label="Filter checklist">${pill('all', 'All')}${pill('missing', 'Missing')}${pill('confirm', 'To confirm')}${pill('confirmed', 'Confirmed')}${pill('na', 'Not applicable')}</div><ul class="cllist">${order.map(st => r.checklist.filter(i => i.status === st).map(row).join('')).join('')}</ul></div>`;
  }
  // Read the review rows (data-bf / data-cf), apply ticked ones, keep the rest as open client questions. Returns { done, open } or { bad }.
  function applyReview(c, res, attr, box) {
    const items = [], bad = [], fields = res.fields.map(f => Object.assign({}, f));
    fields.forEach(f => {
      const row = box.querySelector(`[data-${attr}="${f.key}"]`); if (!row) return;
      f.checked = row.checked; if (!f.checked) return;
      const v = Contract.clean(f.key, row.closest('.crow').querySelector('[data-cv]').value);
      if (v === null) { bad.push(f.label); return; }
      if (v !== f.value) { f.value = v; f.display = Contract.fmt(Contract.BY_KEY[f.key], v); }
      items.push({ key: f.key, value: v });
    });
    if (bad.length) return { bad };
    const done = Contract.apply(c, items), rv = Contract.review(fields, res.missing);
    const prev = (c.brief && c.brief.open || []).filter(o => !rv.open.some(x => x.key === o.key) && !items.some(x => x.key === o.key));
    const rec = Brief.record(res, fields, items.map(i => i.key), prev, rv);
    c.brief = rec.brief;
    return { done, open: rec.added };
  }
  function renderHome() {
    const g = Home.group(store.clients);
    const row = c => `<div class="job"><button type="button" class="jobmain" data-open="${esc(c.id)}"><b>${esc(c.name || 'New client')}</b><span>${c.site ? esc(c.site) + ' · ' : ''}${Home.isDone(c) ? 'Completed ' + new Date(c.completed || c.updated || 0).toLocaleDateString() : 'Updated ' + new Date(c.updated || 0).toLocaleDateString()}</span></button><button type="button" class="btn sm" data-toggle="${esc(c.id)}">${Home.isDone(c) ? 'Reopen' : 'Mark complete'}</button><button type="button" class="btn sm danger" data-deljob="${esc(c.id)}" aria-label="Delete job ${esc(c.name || 'New client')}">Delete job</button></div>`;
    $('#homeCur').innerHTML = g.current.map(row).join('') || '<p class="hint">No current jobs. Press New job.</p>';
    $('#homeDone').innerHTML = g.done.map(row).join('') || '<p class="hint">Nothing completed yet.</p>';
    $('#homeCurN').textContent = g.current.length; $('#homeDoneN').textContent = g.done.length;
    const blank = Home.allBlank(store.clients);   // fresh install: only the untouched placeholder job
    const nb = Home.blankIds(store.clients).length; $('#homeClean').hidden = blank || !nb; $('#homeClean').textContent = `Delete empty jobs (${nb})`;
    const k = Home.kpis(store.clients), kc = (n, l, cls) => `<span class="kchip ${cls || ''}"><b>${n}</b> ${l}</span>`;
    $('#homeKpis').innerHTML = kc(k.jobs, 'jobs') + kc(k.current, 'current') + kc(k.done, 'completed') + kc(k.open, 'open questions', k.open ? 'warn' : '');
    $('#homeKpis').hidden = blank;
    $('#homeWelcome').hidden = !blank; $('#homeJobsHead').hidden = blank; $$('#home [data-jobs]').forEach(x => { x.hidden = blank; });
  }
  // Sample brief: a made-up client at Small, Medium or Large size (sample.js). Shown as a printable contract; Use this brief fills Prepare.
  let sampleSize = 'small', sampleBrief = null;
  function sampleMake() {
    sampleBrief = Sample.generate(sampleSize);
    $('#sampleDoc').innerHTML = Sample.contractHtml(sampleBrief);
    $$('#sample [data-ssize]').forEach(b => { const on = b.dataset.ssize === sampleSize; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function showSample() { $('#home').hidden = true; $('#brief').hidden = true; $('#sample').hidden = false; document.body.classList.add('onhome', 'onsample'); sampleMake(); window.scrollTo(0, 0); }
  function useSample() {
    const b = sampleBrief; if (!b) return;
    const c = Intake.newClient(b.name); c.site = b.site;
    addClient(c);
    c.details = Prep.normDetails(b.details);
    prep().text = b.text.slice(0, 40000);
    // Fill Client info like Create from a brief: scanned answers (no conflicts), then the notes' networks, ports, WAN port and remote users.
    const res = Brief.scan(b.text);
    if (res && res.ok) Contract.apply(c, res.fields.filter(f => f.status !== 'conflict').map(f => ({ key: f.key, value: f.value })));
    c.name = b.name; c.site = b.site;
    const found = Prep.readNotes(b.text);
    found.networks.forEach(n => { sendNet(n); });
    const it = c.intake;
    it.counts.staff = String(b.staff);
    it.remote = Object.assign({ reach: null }, it.remote, { on: b.remote > 0, count: String(b.remote) });
    c.portMode = 'existing'; c.portCount = b.size === 'small' ? 8 : b.size === 'medium' ? 16 : 24; c.portPrefix = 'port'; c.wanPort = found.wanPort || 'port1';
    Intake.applyIntake(c); touch(); renderIntake(); renderClientSel(); recalc();
    showHome(false); setSideCollapsed(true, true); setOpen('prepare', true);
    toast('Sample job created. Client info and the plan are filled in. Check Prepare, then Policies.', 3500);
  }
  function bindHome() {
    $('#welcomeSample').addEventListener('click', showSample);
    $('#homeSample').addEventListener('click', showSample);
    $('#sampleBack').addEventListener('click', () => showHome(true));
    $('#sample').addEventListener('click', e => { const s = e.target.closest('[data-ssize]'); if (s) { sampleSize = s.dataset.ssize; sampleMake(); } });
    $('#sampleRegen').addEventListener('click', sampleMake);
    $('#samplePrint').addEventListener('click', () => window.print());
    $('#sampleUse').addEventListener('click', useSample);
    $('#btnHome').addEventListener('click', () => showHome(true));
    $('#btnViewBrief').addEventListener('click', viewBrief); bindBriefDlg();
    $('#homeNew').addEventListener('click', showBrief);
    $('#homeClean').addEventListener('click', () => {
      const ids = Home.blankIds(store.clients); if (!ids.length) return;
      if (!confirm(`Delete ${ids.length} empty "New client" job${ids.length === 1 ? '' : 's'}? Jobs with any details are kept. This cannot be undone.`)) return;
      ids.forEach(id => { delete store.clients[id]; });
      if (!store.clients[store.current]) store.current = Object.keys(store.clients)[0];
      save(); selectClient(store.current); renderHome(); renderClientSel(); toast(`${ids.length} empty job${ids.length === 1 ? '' : 's'} deleted`);
    });
    $('#welcomeStart').addEventListener('click', showBrief);
    $('#welcomeDemo').addEventListener('click', () => { addClient(Intake.demoClient('accountancy')); setSideCollapsed(true, true); showHome(false); toast('Demo loaded. Use Next to walk through each step.', 3500); });
    $('#briefBlank').addEventListener('click', () => enterSetup(true));
    $('#briefScan').addEventListener('click', () => { briefRes = Brief.scan($('#briefText').value); renderBrief(); });
    $('#briefFile').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try { $('#briefMsg').textContent = 'Reading the file on this device...'; briefPick = null; const text = await briefFileText(f); briefPick = { file: f, kind: DocRead.kind(new Uint8Array(await f.slice(0, 4096).arrayBuffer()), f.name), text }; $('#briefText').value = text; briefRes = Brief.scan($('#briefText').value); renderBrief(); }
      catch (err) { e.target.value = ''; $('#briefMsg').textContent = (err && err.message) || 'The file could not be read. Paste the text instead.'; }
    });
    $('#briefCreate').addEventListener('click', () => {
      if (!briefRes || !briefRes.ok) return;
      const probe = applyReview(Intake.newClient('x'), briefRes, 'bf', $('#briefFound'));
      if (probe.bad) { $('#briefMsg').textContent = 'Fix these values first: ' + probe.bad.join(', ') + '.'; return; }
      const text = $('#briefText').value;
      addClient(Intake.newClient('New client'));
      const { done, open } = applyReview(cur(), briefRes, 'bf', $('#briefFound'));
      briefDocs.set(cur().id, { file: briefPick && briefPick.file, kind: briefPick && briefPick.kind, text }); paintBriefBtn();
      const pr = prep(); pr.text = Brief.mergeNotes(pr.text, Brief.notes(briefRes)).slice(0, 40000);
      Intake.applyIntake(cur()); touch(); renderIntake(); renderClientSel(); recalc();
      const nc = open.filter(o => o.status === 'conflict').length;
      showHome(false); setSideCollapsed(true, true); toast(`Draft job created. ${done.length} field${done.length === 1 ? '' : 's'} filled from the brief.${open.length ? ` ${open.length} open question${open.length === 1 ? '' : 's'}${nc ? ` (${nc} conflict${nc === 1 ? '' : 's'})` : ''} kept under Things to review.` : ''}`);
    });
    $('#home').addEventListener('click', e => {
      const o = e.target.closest('[data-open]'), t = e.target.closest('[data-toggle]'), d = e.target.closest('[data-deljob]');
      if (d) {
        const c = store.clients[d.dataset.deljob]; if (!c || !confirm(`Delete "${c.name || 'New client'}"? This cannot be undone.`)) return;
        delete store.clients[c.id]; briefDocs.drop(c.id);
        const left = Object.values(store.clients).sort((x, y) => (y.updated || 0) - (x.updated || 0));
        if (left.length) { if (store.current === c.id) selectClient(left[0].id); } else addClient(Intake.newClient('New client'));
        save(); renderHome(); renderClientSel(); toast('Job deleted');
      } else if (o) { selectClient(o.dataset.open); showHome(false); }
      else if (t) { const c = store.clients[t.dataset.toggle]; if (c) { Home.setDone(c, !Home.isDone(c)); save(); renderHome(); renderClientSel(); } }
    });
    $('#btnComplete').addEventListener('click', () => { const c = cur(); if (!c) return; Home.setDone(c, true); save(); toast('Moved to Past completed jobs'); showHome(true); });
  }

  // ---------- intake (left panel) ----------
  function buildReqs() {
    $('#reqs').innerHTML = Intake.OPTIONAL.map(o => `<div class="reqrow" data-row="${o.key}">
      <label class="check"><input type="checkbox" data-req="${o.key}"> ${esc(o.label)}</label>
      <input class="cnt" data-count="${o.key}" inputmode="numeric" autocomplete="off" placeholder="How many?" aria-label="Number of ${esc(o.unit)}" hidden>
    </div>`).join('');
  }
  // Custom "Other" pools: rebuilt only on add / remove / client switch so typing keeps focus.
  function renderOthers() {
    const list = cur().intake.others || [];
    $('#others').innerHTML = list.map((o, i) => `<div class="otherrow" data-oi="${i}">
      <input class="oname" data-oname maxlength="20" autocomplete="off" placeholder="Name, e.g. Printers" aria-label="Pool name" value="${esc(o.name)}">
      <input class="cnt ocount" data-ocount inputmode="numeric" autocomplete="off" placeholder="How many?" aria-label="Number of devices" value="${esc(o.count || '')}">
      <button type="button" class="btn sm" data-oremove aria-label="Remove this pool">×</button>
    </div>`).join('');
    $('#addOther').disabled = list.length >= Intake.MAX_OTHERS;
  }
  function renderIntake() {
    const c = cur(), it = c.intake;
    renderOthers();
    $('#i-name').value = c.name || ''; $('#i-site').value = c.site || '';
    $('#c-staff').value = it.counts.staff || '';
    Intake.OPTIONAL.forEach(o => {
      const on = !!it.req[o.key];
      $(`[data-req="${o.key}"]`).checked = on;
      const cnt = $(`[data-count="${o.key}"]`); cnt.hidden = !on; cnt.value = it.counts[o.key] || '';
    });
    const rm = it.remote || {};
    $('#rem-on').checked = !!rm.on; $('#rem-count').hidden = !rm.on; $('#rem-count').value = rm.count || '';
    $('#i-industry').value = it.industry || ''; $('#i-serverswhere').value = it.serversWhere || ''; $('#i-wifi').value = it.wifi || ''; $('#i-voip').value = it.voip || '';
    $('#i-dualwan').checked = !!it.dualWan; $('#i-sitevpn').checked = !!it.siteVpn; $('#i-webfilter').checked = !!it.webFilter;
    const pm = Intake.portModeOf(c); document.querySelectorAll('input[name=portmode]').forEach(r => { r.checked = r.value === pm; }); $('#portfields').hidden = pm === 'new';
    $('#i-ports').value = c.portCount || ''; $('#i-portprefix').value = c.portPrefix || ''; $('#i-wanport').value = c.wanPort || '';
    $('#i-existing').value = it.existing || ''; $('#i-wan').value = it.wanNote || '';
    $('#i-style').value = c.opts.style === 'packed' ? 'packed' : 'vlan24';
    $('#i-parent').value = c.parentAuto === false ? c.parent : '';
    const v6 = c.v6 || { enabled: false, prefix: '' };
    $('#v6-on').checked = !!v6.enabled; $('#v6-prefix').value = v6.prefix || '';
    $('#v6-prefix').disabled = $('#v6-new').disabled = !v6.enabled;
    renderExpansion();
  }
  function renderExpansion() {
    const e = cur().intake.expansion;
    $$('#expansion .opt').forEach(b => { const on = b.dataset.exp === e; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  }
  function touch() { cur().updated = Date.now(); save(); }
  // Fields that change the network list re-run the intake; the rest only re-plan.
  function onIntake(e) {
    const t = e.target, c = cur(), it = c.intake; let replan = false;
    if (t.id === 'i-name') c.name = t.value;
    else if (t.id === 'i-site') c.site = t.value;
    else if (t.id === 'i-wan') it.wanNote = t.value;
    else if (t.id === 'i-industry') it.industry = t.value;
    else if (t.id === 'i-serverswhere') it.serversWhere = t.value;
    else if (t.id === 'i-wifi') it.wifi = t.value;
    else if (t.id === 'i-voip') it.voip = t.value;
    else if (t.id === 'i-dualwan') it.dualWan = t.checked;
    else if (t.id === 'i-sitevpn') it.siteVpn = t.checked;
    else if (t.id === 'i-webfilter') it.webFilter = t.checked;
    else if (t.name === 'portmode') { c.portMode = t.value; $('#portfields').hidden = t.value === 'new'; }
    else if (t.id === 'i-ports') { const n = Math.floor(Number(t.value)); c.portCount = n > 0 ? Math.min(48, n) : ''; }
    else if (t.id === 'i-portprefix') c.portPrefix = t.value.trim();
    else if (t.id === 'i-wanport') c.wanPort = t.value.trim();
    else if (t.id === 'rem-on') {
      it.remote = it.remote || { on: false, count: '', reach: null }; it.remote.on = t.checked;
      $('#rem-count').hidden = !t.checked; if (t.checked) $('#rem-count').focus();
    }
    else if (t.id === 'rem-count') { it.remote = it.remote || { on: true, count: '', reach: null }; it.remote.count = t.value; }
    else if (t.dataset.oname !== undefined || t.dataset.ocount !== undefined) {
      const o = (it.others || [])[Number(t.closest('.otherrow').dataset.oi)]; if (!o) return;
      if (t.dataset.oname !== undefined) o.name = t.value; else o.count = t.value;
      replan = true;
    }
    else if (t.id === 'c-staff') { it.counts.staff = t.value; replan = true; }
    else if (t.dataset.count) { it.counts[t.dataset.count] = t.value; replan = true; }
    else if (t.dataset.req) {
      it.req[t.dataset.req] = t.checked; replan = true;
      const cnt = $(`[data-count="${t.dataset.req}"]`); cnt.hidden = !t.checked;
      if (t.checked) cnt.focus();
    } else if (t.id === 'i-existing') { it.existing = t.value; replan = true; }
    else if (t.id === 'i-style') { c.opts.style = t.value; replan = true; }
    else if (t.id === 'i-parent') { const v = t.value.trim(); c.parentAuto = v === ''; if (v) c.parent = v; replan = true; }
    else if (t.id === 'v6-on') {
      c.v6 = c.v6 || { enabled: false, prefix: '' }; c.v6.enabled = t.checked;
      if (c.v6.enabled && !String(c.v6.prefix).trim()) c.v6.prefix = Calc6.generateUla();
      $('#v6-prefix').value = c.v6.prefix; $('#v6-prefix').disabled = $('#v6-new').disabled = !c.v6.enabled;
    } else if (t.id === 'v6-prefix') { c.v6 = c.v6 || { enabled: true, prefix: '' }; c.v6.prefix = t.value; }
    else return;
    if (replan) Intake.applyIntake(c);
    touch(); recalc(); if (t.id === 'i-name' || t.id === 'i-site') renderClientSel();
  }
  function bindIntake() {
    const body = $('#sidebody');
    body.addEventListener('input', onIntake);
    $('#addOther').addEventListener('click', () => {
      const it = cur().intake; it.others = it.others || [];
      if (it.others.length >= Intake.MAX_OTHERS) return;
      it.others.push({ name: '', count: '' });
      Intake.applyIntake(cur()); renderOthers(); touch(); recalc();
      const n = $$('[data-oname]'); n[n.length - 1].focus();
    });
    $('#others').addEventListener('click', e => {
      const b = e.target.closest('[data-oremove]'); if (!b) return;
      cur().intake.others.splice(Number(b.closest('.otherrow').dataset.oi), 1);
      Intake.applyIntake(cur()); renderOthers(); touch(); recalc();
    });
    $('#expansion').addEventListener('click', e => {
      const b = e.target.closest('.opt'); if (!b) return;
      cur().intake.expansion = b.dataset.exp; Intake.applyIntake(cur()); renderExpansion(); touch(); recalc();
    });
    $('#v6-new').addEventListener('click', () => { const c = cur(); c.v6.prefix = Calc6.generateUla(); $('#v6-prefix').value = c.v6.prefix; touch(); recalc(); });
    ['#btnDone', '#btnBack'].forEach(id => $(id).addEventListener('click', () => { setSideCollapsed(true); $('#sideTab').focus(); window.scrollTo(0, 0); }));
  }
  // ---------- import from contract (text stays on this device: nothing here is saved, uploaded or logged) ----------
  const CONF_LABEL = { high: 'High confidence', medium: 'Worth a look', low: 'Low confidence' };
  const markHit = (snip, hit) => { const i = hit ? snip.indexOf(hit) : -1; return i < 0 ? esc(snip) : esc(snip.slice(0, i)) + '<mark>' + esc(hit) + '</mark>' + esc(snip.slice(i + hit.length)); };
  let contractFound = null;                                  // the last scan (field values and short snippets only, never the whole text)
  const cmsg = (t, bad) => { const m = $('#contract-msg'); m.textContent = t; m.classList.toggle('warnbox', !!bad); };
  function contractControl(f) {
    const o = (v, l, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
    if (f.type === 'bool') return `<select data-cv="${f.key}" aria-label="${esc(f.label)}">${o('true', f.yes || 'Yes', f.value === true)}${o('false', f.no || 'No', f.value === false)}</select>`;
    if (f.type === 'enum') return `<select data-cv="${f.key}" aria-label="${esc(f.label)}">${f.options.map(([v, l]) => o(v, l, f.value === v)).join('')}</select>`;
    return `<input data-cv="${f.key}" aria-label="${esc(f.label)}" autocomplete="off"${f.type === 'number' ? ' inputmode="numeric"' : ''} value="${esc(f.value)}">`;
  }
  // One review row: tick, status (Stated / Inferred / Conflict), confidence, editable value, the source sentence and any other figures found.
  function cfRow(f, attr, now) {
    return `<div class="crow conf-${f.conf} st-${f.status}"><div class="crowhead"><label class="check"><input type="checkbox" data-${attr}="${f.key}"${f.checked ? ' checked' : ''}> <b>${esc(f.label)}</b></label>${badge('sbadge-' + f.status, Contract.STATUS_LABEL[f.status])}${badge('cbadge-' + f.conf, CONF_LABEL[f.conf])}</div>
      <div class="cval">${contractControl(f)}${now ? `<span class="cnow">Now: ${esc(now)}</span>` : ''}</div>
      ${f.sentence || f.snippet ? `<blockquote class="csnip">${markHit(f.sentence || f.snippet, f.hit)}</blockquote>` : ''}
      ${f.note || f.alts.length ? `<p class="cnote">${esc(f.note)}${f.alts.length ? ' Also found: ' + esc(f.alts.join(' | ')) : ''}</p>` : ''}</div>`;
  }
  function renderContractReview() {
    const box = $('#contract-review'), res = contractFound;
    if (!res || !res.ok) { box.innerHTML = ''; return; }
    const c = cur();
    box.innerHTML = (res.fields.length ? `<p class="hint">Tick what to use, correct any value, then apply. Nothing changes until you press Apply. Only Stated rows are ticked; Inferred and Conflict rows wait for you and are otherwise kept as client questions.</p>` : '<p class="hint">No intake fields were found in that text. Nothing is guessed, so the intake is unchanged.</p>') +
      res.fields.map(f => cfRow(f, 'cf', Contract.current(c, f.key))).join('') +
      (res.fields.length ? '<div class="btnrow"><button id="btnContractApply" class="btn sm primary" type="button">Apply selected to the intake</button><button id="btnContractCancel" class="btn sm" type="button">Cancel</button></div>' : '') +
      (res.missing.length ? `<details class="more2"><summary>Not found, left blank (${res.missing.length})</summary><p class="hint">${esc(res.missing.map(m => m.label).join(', '))}</p></details>` : '');
  }
  function contractReset(keepMsg) { contractFound = null; contractPick = null; $('#contract-text').value = ''; $('#contract-file').value = ''; $('#contract-review').innerHTML = ''; if (!keepMsg) cmsg(''); }
  // PDF text via the vendored PDF.js (./vendor, cached for offline use). Loaded only when a PDF is chosen. Text only: nothing is rendered or sent anywhere.
  async function pdfText(bytes) {
    let lib;
    try { lib = await import('./vendor/pdf.min.mjs'); } catch (_) { throw new Error('The PDF reader could not load. Reload the page (Ctrl+Shift+R) or paste the text.'); }
    lib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';
    let doc;
    try { doc = await lib.getDocument({ data: bytes, isEvalSupported: false }).promise; }
    catch (err) { throw new Error(err && err.name === 'PasswordException' ? 'That PDF is password protected. Remove the password or paste the text.' : 'That PDF could not be read. Paste the text instead.'); }
    let out = '';
    for (let i = 1; i <= Math.min(doc.numPages, 200) && out.length < Contract.MAX_CHARS; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      out += DocRead.pdfPageText(tc.items) + '\n';
    }
    try { doc.destroy(); } catch (_) {}
    out = DocRead.tidyPdf(out).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!out) throw new Error('No text found in that PDF. It may be a scan (pictures of pages). Paste the text instead.');
    return out;
  }
  function bindContract() {
    $('#btnContractScan').addEventListener('click', () => {
      const res = Contract.extract($('#contract-text').value);
      if (!res.ok) { contractFound = null; renderContractReview(); cmsg(res.error, true); return; }
      contractFound = res; renderContractReview();
      cmsg(res.fields.length ? `Found ${res.fields.length} field${res.fields.length === 1 ? '' : 's'}. Review them below.` : 'Nothing found.', !res.fields.length);
    });
    $('#btnContractClear').addEventListener('click', () => contractReset());
    $('#contract-file').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const reset = () => { e.target.value = ''; };
      if (f.size > DocRead.MAX_BYTES) { reset(); cmsg('That file is over 25 MB. Paste just the relevant parts.', true); return; }
      try {
        const bytes = new Uint8Array(await f.arrayBuffer()), kind = DocRead.kind(bytes, f.name);
        let text;
        if (kind === 'doc') { reset(); cmsg(DocRead.OLD_DOC_MSG, true); return; }
        if (kind === 'unknown') { reset(); cmsg('That file type is not supported. Choose a .pdf, .docx or .txt file, or paste the text.', true); return; }
        if (kind === 'docx') { cmsg('Reading the Word file on this device...'); text = await DocRead.docxText(bytes); }
        else if (kind === 'pdf') { cmsg('Reading the PDF on this device...'); text = await pdfText(bytes); }
        else { if (f.size > 2 * 1024 * 1024) { reset(); cmsg('That file is over 2 MB. Paste just the relevant parts.', true); return; } text = new TextDecoder('utf-8').decode(bytes); }
        contractPick = { file: f, kind }; $('#contract-text').value = text; cmsg('File read on this device. Press Find intake fields.');
      } catch (err) { reset(); cmsg((err && err.message) || 'The file could not be read. Paste the text instead.', true); }
    });
    $('#contract-review').addEventListener('click', e => {
      if (e.target.closest('#btnContractCancel')) { contractReset(); return; }
      if (!e.target.closest('#btnContractApply')) return;
      const probe = applyReview(Intake.newClient('x'), contractFound, 'cf', $('#contract-review'));
      if (probe.bad) { cmsg('Fix these values first: ' + probe.bad.join(', ') + '.', true); return; }
      if (!probe.done.length) { cmsg('Nothing is ticked, so nothing was applied.', true); return; }
      const { done } = applyReview(cur(), contractFound, 'cf', $('#contract-review'));
      briefDocs.set(cur().id, { file: contractPick && contractPick.file, kind: contractPick && contractPick.kind, text: $('#contract-text').value }); paintBriefBtn();
      Intake.applyIntake(cur()); touch(); renderIntake(); renderClientSel(); recalc();
      contractReset(true); cmsg(`Applied ${done.length} field${done.length === 1 ? '' : 's'} to the intake. The contract text has been cleared from this page.`);
    });
  }
  // Client information: a panel that slides down from the top, toggled by the "Client info" button. The choice is remembered per layout.
  const sideKey = () => 'subnetpal-top-' + (isPhone() ? 'm' : 'd');
  function setSideCollapsed(v, noSave) {
    $('#side').classList.toggle('collapsed', v);
    document.body.classList.toggle('clientpage', !v);
    if (!v) window.scrollTo(0, 0);
    $('#sideTab').setAttribute('aria-expanded', String(!v));
    if (!noSave) { try { localStorage.setItem(sideKey(), v ? '0' : '1'); } catch (e) { /* private mode: just not remembered */ } }
  }
  function initSide() {
    setSideCollapsed(true, true); // Client info is its own page now: start on the job, open it with the Client info button
  }
  function bindSide() {
    $('#sideTab').addEventListener('click', () => setSideCollapsed(!$('#side').classList.contains('collapsed')));
    $('#side').addEventListener('keydown', e => { if (e.key === 'Escape') { setSideCollapsed(true); $('#sideTab').focus(); } });
    matchMedia('(max-width: 899px)').addEventListener('change', initSide);
  }
  function renderV6Msg() {
    const el = $('#v6-msg'), c = cur(), r = result;
    el.textContent = !c.v6 || !c.v6.enabled ? 'IPv6 is off. Outputs stay IPv4 only.' : r && r.v6Error ? r.v6Error : r && r.v6 ? `${r.v6.kind === 'ULA' ? 'Private (ULA)' : 'Global'} site prefix. Each network gets a /64, numbered from its VLAN.` : '';
    el.className = 'hint' + (r && r.v6Error ? ' bad' : '');
  }

  // ---------- results (right panel) ----------
  // One warning banner, only when something is wrong.
  const phOf = () => (cur().ifName && String(cur().ifName).trim()) || 'PORT_CHANGE_ME';
  function renderWarn() {
    const items = [];
    if (result.conflicts && result.conflicts.length) items.push(...result.conflicts);
    if (!result.ok) items.push(...result.errors.map(e => e.msg));
    if (result.styleNote) items.push(result.styleNote);
    if (result.v6Error) items.push('IPv6: ' + result.v6Error);
    // Home-range clashes only matter where the VPN/ranges are shown, so they appear on Plan and Remote, not on every tab.
    if (openSec === 'plan' || openSec === 'remote') items.push(...Remote.warnings(result, project()));
    const vp = Remote.plan(result, project()); if (vp && !vp.ok) items.push('Remote access: ' + vp.error);
    const pp = result.ok ? Fmt.portPlan(result.allocations, phOf(), project()) : null;
    if (pp && pp.short.length) items.push(`Not enough ports: ${pp.pool.length} available, none left for ${pp.short.join(', ')}. Add ports, or give that network a VLAN ID so it shares the VLAN trunk port.`);
    $('#portsum').textContent = pp && pp.pool.length ? `Ports: ${pp.pool.length} available (${pp.pool[0]} to ${pp.pool[pp.pool.length - 1]}), ${pp.free.length} free${pp.wans && pp.wans.length ? '. WAN: ' + pp.wans.join(', ') : ''}${pp.vlans ? '. VLANs ride on ' + pp.parent : ''}.` : 'Optional. Leave empty and the CLI keeps a PORT_CHANGE_ME placeholder.';
    const bk = Contract.blockers(cur().brief);
    if (bk.length) items.unshift(`Brief conflict not settled: ${bk.map(o => o.label + ' (affects ' + o.area + ')').join(', ')}. Check with the client, set the value in the intake, then press Settled below. Until then the CLI for those parts may be wrong.`);
    const inc = Brief.incomplete(cur().brief);
    if (inc.length) items.unshift(`Brief incomplete: ${inc.map(o => o.label + ' (affects ' + o.area + ')').join(', ')}. Those CLI parts are left out (WITHHELD) until the client answers; nothing was guessed.`);
    const open = ((cur().brief && Array.isArray(cur().brief.open) && cur().brief.open) || []).filter(o => o && typeof o === 'object' && o.key && !o.resolved);
    $('#warn').innerHTML = (items.length ? `<div class="banner"><b>Things to review</b><ul>${items.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : '') +
      (open.length ? `<details class="banner briefq"${bk.length ? ' open' : ''}><summary><b>Open client questions from the brief (${open.length})</b></summary><ul>${open.map(o => `<li>${badge('sbadge-' + o.status, o.status === 'missing' ? 'Not in brief' : Contract.STATUS_LABEL[o.status])} <b>${esc(o.label)}</b>${o.value ? ': ' + esc(o.value) : ''}${o.quote ? ` <i>"${esc(o.quote)}"</i>` : ''}${(o.alts || []).length ? ' Also: ' + esc(o.alts.join(' | ')) : ''} <button type="button" class="btn sm" data-briefok="${esc(o.key)}">Settled</button></li>`).join('')}</ul><button type="button" class="btn sm" id="briefCopyQ">Copy questions for the client</button></details>` : '');
  }
  function bindBriefQ() {
    [$('#warn'), $('#prepbrief')].forEach(box => box.addEventListener('click', async e => {
      const c = cur(), b = c && c.brief; if (!b) return;
      const ok = e.target.closest('[data-briefok]'); if (!Array.isArray(b.open)) return;
      if (ok) { const o = b.open.find(x => x.key === ok.dataset.briefok && !x.resolved); if (o) { o.resolved = new Date().toISOString(); touch(); renderWarn(); renderPrepBrief(); save(); } return; }
      if (e.target.closest('#briefCopyQ, #briefCopyQ2')) {
        const lines = b.open.filter(o => !o.resolved && o.q).map(o => '- ' + o.q);
        toast((await copy(['Questions about the brief:'].concat(lines).join('\n'))) ? `Copied ${lines.length} question${lines.length === 1 ? '' : 's'}` : 'Copy was blocked.');
      }
    }));
  }
  // Prepare tab: the three brief sections that live on the job (not copied into the notes box, so there is one source for each).
  function renderPrepBrief() {
    paintBriefBtn();
    const el = $('#prepbrief'), b = cur() && cur().brief; if (!el) return;
    if (!b || !(b.confirmed && b.confirmed.length || b.assumptions && b.assumptions.length || b.open && b.open.length)) { el.hidden = true; el.innerHTML = ''; return; }
    const conf = b.confirmed || [], ass = b.assumptions || [], open = (b.open || []).filter(o => o && o.key);
    const list = (h, items) => `<h4>${h} (${items.length})</h4>` + (items.length ? `<ul>${items.join('')}</ul>` : '<p class="hint">None.</p>');
    el.hidden = false;
    el.innerHTML = `<h3 class="bh">From the brief</h3><p class="hint exp">Kept with this job. Answer or settle questions here; the VLANs, flows, hardware and admin lines from the brief are in the notes above.</p>` +
      list('Confirmed client requirements', conf.map(x => `<li><b>${esc(x.label)}</b>: ${esc(x.value)}${x.quote ? ` <i>"${esc(x.quote)}"</i>` : ''}</li>`)) +
      list('Assumptions requiring confirmation', ass.map(x => `<li>${esc(x)}</li>`)) +
      list('Outstanding client questions', open.filter(o => !o.resolved).map(o => `<li>${badge('sbadge-' + o.status, o.status === 'missing' ? 'Not in brief' : Contract.STATUS_LABEL[o.status])} ${esc(o.q || o.label)} <button type="button" class="btn sm" data-briefok="${esc(o.key)}">Settled</button></li>`)) +
      (open.some(o => !o.resolved) ? '<button type="button" class="btn sm" id="briefCopyQ2">Copy questions for the client</button>' : '');
  }
  function renderSummaries() {
    const c = cur(), ok = result.ok, n = ok ? result.allocations.length : 0;
    $('#sum-plan').textContent = ok ? `${n} networks · ${result.parent.cidr} · ${result.style === 'vlan24' ? 'one /24 per VLAN' : 'packed'}` : 'Cannot build the plan yet';
    $('#sum-diagram').textContent = ok ? `Internet, firewall and ${n} networks` : 'Waiting for a valid plan';
    const nPol = ok ? Policy.effective(project(), result.allocations).length : 0;
    $('#sum-policies').textContent = ok ? `${nPol} policies, then deny everything else · ${c.pol && c.pol.edited ? 'edited' : 'defaults that follow the plan'}` : 'Waiting for a valid plan';
    const vp = Remote.plan(result, project());
    $('#sum-remote').textContent = !vp ? 'Not planned. Tick Remote staff in the intake.' : vp.ok ? `${vp.staff ? vp.staff + ' remote staff' : 'Remote staff number not set'} · VPN pool ${vp.cidr} · reaches ${vp.reach.length} network${vp.reach.length === 1 ? '' : 's'}` : 'No space for the VPN pool';
    $('#sum-export').textContent = 'Client report · FortiOS CLI · CSV · text';
    const pr = prep(), nShapes = pr.board && Array.isArray(pr.board.items) ? pr.board.items.length : 0;
    const fd = Prep.readNotes(pr.text), nn = fd.networks.length, nf = fd.flows.length;
    $('#sum-prepare').textContent = `${Prep.progress(pr.steps)} of ${Prep.STEPS.length} steps done · notes: ${nn} network${nn === 1 ? '' : 's'}, ${nf} flow${nf === 1 ? '' : 's'} found · ${pr.flows.length} in the flows table · ${nShapes ? nShapes + ' shapes drawn' : 'nothing drawn yet'}`;
    renderHello(c, ok, n, nPol);
  }
  // KPI tiles above the tabs.
  function renderHello(c, ok, n, nPol) {
    const vp = ok ? Remote.plan(result, project()) : null;
    const addr = ok ? result.allocations.reduce((t, a) => t + (Number(a.totalAddresses) || 0), 0) : 0;
    const tiles = [
      ['Networks', ok ? n : '-', ok ? 'in the plan' : 'waiting', 'hero'],
      ['Addresses', ok ? Theme.compact(addr) : '-', 'allocated', ''],
      ['Policies', ok ? nPol : '-', 'then deny all', ''],
      ['Remote staff', vp && vp.ok && vp.staff ? vp.staff : '-', vp && vp.ok ? (vp.staff ? 'on the VPN' : 'number not set') : 'not planned', ''],
    ];
    // The Lab's bottom bar reads this (lab/planbar.js).
    try {
      localStorage.setItem('fpal.lab.plan', JSON.stringify(!ok ? { ok: false } : {
        ok: true, name: c.name || 'New client', site: c.site || '', block: result.parent.cidr, policies: nPol, remote: vp && vp.ok ? vp.staff : 0,
        added: result.allocations.filter(a => doneState(doneKeyNet(a.name)) === 'added').length,
        networks: result.allocations.map(a => ({ name: a.name, type: typeOf(a), cidr: a.cidr })),
      }));
    } catch (e) { /* storage blocked: the bar just says there is no plan */ }
    $('#kpis').innerHTML = tiles.map(t => `<div class="kpi ${t[3]}"><span class="kl">${esc(t[0])}</span><b class="kv">${esc(String(t[1]))}</b><span class="ks">${esc(t[2])}</span></div>`).join('');
  }
  function themeNow() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function paintThemeBtn() {
    const t = themeNow(), nx = Theme.other(t);
    $('#themeBtn').setAttribute('aria-label', `Switch to ${nx} mode`);
    $('#themeIco').innerHTML = nx === 'dark' ? '<svg class="ico" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>' : '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'; $('#themeTxt').textContent = nx === 'dark' ? 'Dark' : 'Light';
  }
  function paintPalette() {
    const cur = document.documentElement.getAttribute('data-palette') || 'zinc';
    const nm = (Theme.PALETTES.find(p => p[0] === cur) || Theme.PALETTES[0])[1];
    $('#tname').textContent = nm;
    $('#tpop').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b.dataset.p === cur ? 'true' : 'false'));
  }
  function bindPalette() {
    $('#tpop').innerHTML = Theme.PALETTES.map(p => `<button type="button" role="radio" data-p="${p[0]}"><span class="sw sw-${p[0]}" aria-hidden="true"></span>${esc(p[1])}</button>`).join('');
    paintPalette();
    $('#tpop').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      Theme.applyPalette(b.dataset.p); paintPalette(); $('#themes').open = false; if (openSec === 'diagram') renderTopo();
    });
    document.addEventListener('click', e => { const d = $('#themes'); if (d.open && !d.contains(e.target)) d.open = false; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#themes').open = false; });
  }
  function bindTheme() {
    bindPalette(); paintThemeBtn();
    $('#themeBtn').addEventListener('click', () => { Theme.apply(Theme.other(themeNow())); paintThemeBtn(); if (openSec === 'diagram') renderTopo(); });
    // Follow the system only while the person has not picked a side.
    const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    if (mq && mq.addEventListener) mq.addEventListener('change', e => { let st = null; try { st = localStorage.getItem(Theme.KEY); } catch (x) { /* ignore */ } if (st !== 'dark' && st !== 'light') { document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light'); paintThemeBtn(); if (openSec === 'diagram') renderTopo(); } });
    // Printing is always light: swap the diagram for its light version while the print dialog is open.
    window.addEventListener('beforeprint', () => { if (result && result.ok && $('#topo').firstChild) $('#topo').innerHTML = topoSvg('light'); });
    window.addEventListener('afterprint', () => { if (openSec === 'diagram') renderTopo(); });
  }

  const typeOf = a => (a.role === 'Transit' ? 'Transit' : a.role === 'Loopback' ? 'Loopback' : a.vlan !== '' ? `VLAN ${a.vlan}` : 'Port');
  // Tap-to-copy: every IP on a card is a button that copies itself.
  const ipHtml = v => (/^\d+\.\d+\.\d+\.\d+$/.test(v) ? `<span class="ip" role="button" tabindex="0" data-ip="${esc(v)}" title="Tap to copy">${esc(v)}</span>` : esc(v));
  const rangeHtml = a => (a.prefix === 32 || !a.firstUsable || !a.lastUsable ? ipHtml(a.firstUsable || '-') : `${ipHtml(a.firstUsable)} - ${ipHtml(a.lastUsable)}`);
  async function copyIp(el) {
    const v = el.dataset.ip, ok = await copy(v);
    toast(ok ? `Copied ${v}` : 'Copy was blocked. Press and hold the address to copy it.');
  }
  // Done ticks: save on `input`, then mirror to every box with the same key (tile and popup) without re-rendering.
  function bindDone() {
    document.addEventListener('input', e => {
      const t = e.target; if (!t.classList || !t.classList.contains('donechk')) return;
      const k = t.dataset.done; setDone(k, t.checked); if (result) renderSummaries();
      Array.from(document.querySelectorAll('.donechk')).forEach(b => { if (b.dataset.done === k) { b.checked = t.checked; const l = b.closest('.donelab'); if (l) { const st = doneState(k); l.className = 'donelab st-' + st; l.title = Status.HINT[st]; l.querySelector('span').textContent = Status.LABEL[st]; } const c = b.closest('.ncard'); if (c) { c.classList.toggle('done', t.checked); c.classList.remove('stale'); } } });
    });
  }
  function bindCopyIps() {
    document.addEventListener('click', e => { const el = e.target.closest('.ip'); if (!el) return; e.preventDefault(); e.stopPropagation(); copyIp(el); }, true);
    document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('ip')) { e.preventDefault(); copyIp(e.target); } });
  }
  // "Set it up on the FortiGate" panel: grouped like the FortiOS form, a plain-English why per field, and a copy button for the CLI.
  const apx = on => on ? ' <span class="apx" title="Not captured from the FortiOS VM; from the FortiOS docs">approximate</span>' : '';
  function guideRows(rows) {
    return rows.map(r => `<div class="fgr"><span class="fk">${esc(r.k)}${apx(r.approx)}</span><span class="fv">${r.chips ? r.chips.map(c => `<span class="chip${c.on ? ' on' : ''}${c.dis ? ' dis' : ''}">${c.on ? '✓ ' : ''}${esc(c.t)}</span>`).join('') + (r.v === 'None' ? ' <span class="dim">None</span>' : '') : `<span class="mono">${esc(r.v)}</span>`}</span>${r.why ? `<span class="fw exp">${esc(r.why)}</span>` : ''}</div>`).join('');
  }
  const guideList = (title, items, cls) => `<h4 class="fgh${cls ? ' ' + cls : ''}">${esc(title)}</h4><ul class="fgl${cls ? ' ' + cls : ''}">${items.map(i => { const o = typeof i === 'string' ? { t: i, ok: true } : i; return `<li class="${o.ok ? '' : 'bad'}">${esc(o.t)}</li>`; }).join('')}</ul>`;
  const topBar = (key, dk) => `<div class="topbar"><button type="button" class="btn sm" data-opencli="${esc(key)}">Open CLI</button>${doneBox(dk)}</div>`;
  function guidePanel(g, key, title) {
    if (!g) return '';
    const head = x => `<h4 class="fgh">${esc(x.title)}${apx(x.approx)}</h4>`;
    const body = (g.computed ? head(g.computed) + guideRows(g.computed.rows) : '')
      + (g.groups ? g.groups.map(x => head(x) + guideRows(x.rows)).join('')
        : g.steps.map(s => `${head(s)}<p class="fgw"><span class="dim">${esc(s.where)}.</span><span class="exp"> ${esc(s.why)}</span></p>${guideRows(s.rows)}`).join(''))
      + (g.table ? head(g.table) + guideRows(g.table.rows) : '')
      + (g.checks ? guideList('Checks', g.checks) : '')
      + (g.hints ? guideList('Common mistakes', g.hints, 'exp') : g.mistakes ? guideList('Common mistakes', g.mistakes, 'exp') : '')
      + (g.notes || []).map(n => `<p class="hint exp">${esc(n)}</p>`).join('');
    return `<div class="fg"><div class="fgtop"><b>${esc(title)}</b></div>${body}<p class="hint exp">${esc(g.note)}</p></div>`;
  }
  function guideFor(key) {
    if (!result || !result.ok) return null;
    if (key === '__vpn') return Guide.vpn(result, project());
    if (String(key).indexOf('pol:') === 0) { const i = Number(String(key).slice(4)), l = Policy.effective(project(), result.allocations); return l[i] ? { cli: polCli(i), cliNotes: polNotes(i), alias: Policy.policyName(l[i]) } : null; }
    const i = result.allocations.findIndex(a => a.name === key);
    return i < 0 ? null : Guide.iface(result, project(), i);
  }
  // Network cards are tiles; clicking one opens a modal with the full detail (built fresh each time).
  const tile = (key, swatch, name, type, fields, off) => `<div class="ncard${off ? ' off' : ''}${stCls(doneKeyNet(key))}" style="--c:${swatch}" role="button" tabindex="0" aria-haspopup="dialog" data-name="${esc(key)}">
        <div class="ncsum">
          <span class="nt"><span class="swatch" style="background:${swatch}"></span><b>${esc(name)}</b><span class="ntype">${esc(type)}</span><span class="chev" aria-hidden="true">›</span></span>
          <dl class="nf">${fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="mono">${v}</dd></div>`).join('')}</dl>
          ${doneBox(doneKeyNet(key))}
        </div>
      </div>`;
  const dlRows = rows => `<dl class="nf extra">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="mono">${esc(v)}</dd></div>`).join('')}</dl>`;
  function vpnRows(p) {
    return [['Remote staff planned', `${p.staff} + ${p.growth}% buffer`], ['Pool size', `${p.size.toLocaleString()} (${p.usable.toLocaleString()} usable)`], ['Placement', p.where === 'inside' ? 'office block, outside every network' : 'separate block']];
  }
  function netRows(a) {
    const rows = [['DHCP range', rng(a.dhcpStart, a.dhcpEnd) || 'None'], ['Static range', rng(a.staticStart, a.staticEnd) || 'None'], ['Broadcast', a.broadcast || 'None'], ['Wildcard', a.wildcard], ['Total / usable hosts', `${a.totalAddresses.toLocaleString()} / ${a.usableHosts.toLocaleString()}`]];
    if (a.v6) rows.push(['IPv6 subnet', a.v6.cidr], ['IPv6 gateway', a.v6.address]);
    return rows;
  }
  function vpnCard(off) {
    const p = Remote.plan(result, project()); if (!p || !p.ok) return '';
    return tile('__vpn', '#37c2a0', 'Remote VPN', 'IPsec pool', [['Pool', esc(p.cidr)], ['Range', `${ipHtml(p.first)} - ${ipHtml(p.last)}`]], off);
  }
  // Folders: tap one to show only its cards. 'all' shows everything. Remembered per page load only.
  let grpSel = 'all';
  function renderCards() {
    const box = $('#cards'), fb = $('#folders');
    if (!result.ok) { box.innerHTML = '<p class="hint">' + FIXLINK + ' to see the networks.</p>'; fb.innerHTML = ''; return; }
    const names = cur().networks.map(n => String(n.name).trim());
    const list = result.allocations.slice().sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
    const vpn = Remote.plan(result, project()), vpnOk = !!(vpn && vpn.ok);
    const count = id => list.filter(a => Groups.groupId(a) === id).length + (vpnOk && id === 'users' ? 1 : 0);
    const shown = Groups.GROUPS.filter(g => count(g.id));
    if (grpSel !== 'all' && !shown.some(g => g.id === grpSel)) grpSel = 'all';
    fb.innerHTML = `<button type="button" class="folder${grpSel === 'all' ? ' on' : ''}" data-grp="all" aria-pressed="${grpSel === 'all'}"><span class="fe" aria-hidden="true">${Groups.ICON.all}</span><b>Show all</b><span class="fc">${list.length + (vpnOk ? 1 : 0)}</span></button>` +
      shown.map(g => `<button type="button" class="folder${grpSel === g.id ? ' on' : ''}" data-grp="${g.id}" aria-pressed="${grpSel === g.id}"><span class="fe" aria-hidden="true">${g.icon}</span><b>${esc(g.name)}</b><span class="fc">${count(g.id)}</span></button>`).join('');
    const dim = a => grpSel !== 'all' && Groups.groupId(a) !== grpSel;
    box.classList.toggle('sel', grpSel !== 'all');
    box.innerHTML = list.map(a => tile(a.name, color(Math.max(0, names.indexOf(a.name))), a.name, typeOf(a),
      [['IP / mask', `${ipHtml(a.gateway || a.firstUsable || '-')} /${esc(a.prefix)}`], ['Range', rangeHtml(a)]], dim(a))).join('') + (vpnOk ? vpnCard(grpSel !== 'all' && grpSel !== 'users') : '');
  }
  // Optional DHCP DNS for one network (default stays System DNS). Stored per client by network name: project().dhcpDns[name] = { server, domain }.
  function dnsBox(a) {
    if (!a.dhcpStart) return '';
    const d = (project().dhcpDns || {})[a.name] || {};
    return `<div class="dnsbox"><label class="fld">DHCP DNS server (optional)<input data-dns="server" value="${esc(d.server || '')}" placeholder="Same as System DNS" inputmode="decimal" autocomplete="off" spellcheck="false"></label>
      <label class="fld">DNS domain (optional)<input data-dns="domain" value="${esc(d.domain || '')}" placeholder="corp.example.com" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <p class="hint exp">Windows domain? Put the domain controller here. Empty keeps "Same as System DNS".</p></div>`;
  }
  // Port picker for one network: pick from the ports available; a port used by another network is shown but marked. Stored per client: portMap[network name] = port.
  function portBox(a) {
    const p = project(), pool = Fmt.portPool(p);
    if (!pool.length || a.role === 'Loopback' || a.role === 'WAN') return '';
    const pl = Fmt.portPlan(result.allocations, phOf(), p), mine = pl.names[result.allocations.indexOf(a)];
    if (a.vlan !== '') return `<div class="dnsbox portbox"><p class="hint exp">This network is a VLAN. It rides on <b class="mono">${esc(pl.parent)}</b> (the VLAN trunk port; change it with Parent port in the Export tab).</p></div>`;
    const use = {}; result.allocations.forEach((x, k) => { if (x !== a) use[pl.names[k]] = x.name; });
    const sel = (p.portMap || {})[a.name];
    return `<div class="dnsbox portbox"><label class="fld">Port<select data-portpick>
      <option value=""${!sel ? ' selected' : ''}>Auto (${esc(mine)})</option>${pool.map(x => `<option value="${esc(x)}"${sel === x ? ' selected' : ''}>${esc(x)}${use[x] ? ' (used by ' + esc(use[x]) + ')' : ''}</option>`).join('')}</select></label>
      <p class="hint${pl.short.indexOf(a.name) >= 0 ? '' : ' exp'}">${pl.short.indexOf(a.name) >= 0 ? 'No free port left for this network. Add ports, or give it a VLAN ID.' : 'Pick the physical port this network is plugged into. The CLI, policies and setup steps use it.'}</p></div>`;
  }
  // The card popup: same detail the card used to drop down, over a darkened page.
  let cardOpener = null;
  function openCard(key, opener) {
    if (!result || !result.ok) return;
    const dlg = $('#carddlg'), names = cur().networks.map(n => String(n.name).trim());
    if (key === '__vpn') {
      const p = Remote.plan(result, project()); if (!p || !p.ok) return;
      $('#cardsw').style.background = '#37c2a0'; $('#cardtitle').textContent = 'Remote staff (VPN)'; $('#cardtype').textContent = 'IPsec pool';
      $('#cardbody').innerHTML = topBar('__vpn', 'vpn') + `<div class="exp">${dlRows(vpnRows(p))}</div>` + guidePanel(Guide.vpn(result, project()), '__vpn', 'Set up the remote staff VPN on the FortiGate');
    } else {
      const i = result.allocations.findIndex(a => a.name === key); if (i < 0) return;
      const a = result.allocations[i];
      $('#cardsw').style.background = color(Math.max(0, names.indexOf(a.name))); $('#cardtitle').textContent = a.name; $('#cardtype').textContent = typeOf(a);
      $('#cardbody').innerHTML = topBar(a.name, doneKeyNet(a.name)) + dlRows([['Port / gateway IP', a.gateway || a.firstUsable || '-'], ['Netmask', `${a.netmask} /${a.prefix}`], ['Usable range', rng(a.firstUsable, a.lastUsable) || '-']]) + portBox(a) + dnsBox(a) + `<div class="exp">${dlRows(netRows(a))}</div>` + guidePanel(Guide.iface(result, project(), i), a.name, 'Set it up on the FortiGate');
    }
    cardOpener = opener || null; $('#cardbody').scrollTop = 0; dlg.dataset.kind = 'net'; polOpen = -1;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function closeCard() { const d = $('#carddlg'); if (d.close) d.close(); else d.removeAttribute('open'); if (cardOpener && document.contains(cardOpener)) cardOpener.focus(); }
  function renderGaps() {
    const box = $('#gaps');
    if (!result.ok) { box.innerHTML = ''; return; }
    const s = result.summary, gn = cur().genNotes || [];
    box.innerHTML = `<p>${s.used.toLocaleString()} of ${s.parentSize.toLocaleString()} addresses used (${s.percentUsed}%). ${s.free.toLocaleString()} left${s.largestFree ? `, largest free block <b class="mono">${esc(s.largestFree.cidr)}</b>` : ''}.</p>` +
      (s.reserved ? `<p class="dim">${s.reserved.toLocaleString()} addresses are existing ranges and were skipped.</p>` : '') +
      (result.gaps.length ? result.gaps.map(g => `<p class="mono small">${esc(Calc.intToIp(g.start))} - ${esc(Calc.intToIp(g.end))} · ${g.size.toLocaleString()} addresses · ${esc(g.cidrs.map(c => c.cidr).join(', '))}${g.between ? ' · gap between networks' : ' · free at the end'}</p>`).join('') : '<p class="hint">The block is completely allocated.</p>') +
      (gn.length ? `<ul class="notes">${gn.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '');
  }
  function renderMap() {
    const map = $('#map'), legend = $('#legend');
    if (!result.ok || !result.parent || !result.allocations.length) { map.innerHTML = ''; legend.innerHTML = ''; return; }
    const par = result.parent, fit = $('#fitUsed').checked;
    const names = cur().networks.map(n => String(n.name).trim());
    const ex = result.conflicts && result.conflicts.length ? Calc.mergeRanges(project().existing.map(Calc.parseCidr).filter(e => !e.error && e.start <= par.end && e.end >= par.start).map(e => ({ start: Math.max(e.start, par.start), end: Math.min(e.end, par.end) }))) : [];
    let span = par.size;
    if (fit) { const maxEnd = Math.max.apply(null, result.allocations.map(a => a.end).concat(ex.map(e => e.end))); span = maxEnd + 1 - par.start; }
    const segs = result.allocations.map(a => {
      const ci = Math.max(0, names.indexOf(a.name));
      const left = (a.start - par.start) / span * 100, w = Math.max(a.size / span * 100, 0.4);
      return `<div class="seg" style="left:${left}%;width:${w}%;background:${color(ci)}" title="${esc(a.name)} ${esc(a.cidr)}">${w > 9 ? `<span>${esc(a.name)}</span>` : ''}</div>`;
    }).join('') + ex.map(e => `<div class="seg existing" style="left:${(e.start - par.start) / span * 100}%;width:${(e.end - e.start + 1) / span * 100}%" title="Existing range"></div>`).join('');
    map.innerHTML = `<div class="bar" role="img" aria-label="Address map of ${esc(par.cidr)}">${segs}</div>
      <div class="axis"><span class="mono">${esc(par.network)}</span><span class="mono">${esc(Calc.intToIp(par.start + span - 1))}</span></div>`;
    legend.innerHTML = result.allocations.map(a => {
      const ci = Math.max(0, names.indexOf(a.name));
      return `<div><span class="swatch" style="background:${color(ci)}"></span><span><b>${esc(a.name)}</b></span></div>`;
    }).join('') + (ex.length ? '<div><span class="swatch existing"></span><span>Existing range (in use)</span></div>' : '');
  }

  function topoCols() { const w = ($('#topo').clientWidth || window.innerWidth); return w >= 860 ? 3 : w >= 600 ? 2 : 1; }
  function topoSvg(theme, standalone) { return Topology.build(result, project(), { cols: topoCols(), theme, color, standalone: !!standalone, vpn: Remote.plan(result, project()) }); }
  function renderTopo() {
    $('#topomsg').textContent = '';
    $('#topo').innerHTML = result && result.ok ? topoSvg(themeNow()) : '<p class="hint">' + FIXLINK + ' to draw the diagram.</p>';
    $('#btnSvg').disabled = $('#btnSvgCopy').disabled = !(result && result.ok);
  }
  function bindTopo() {
    $('#btnSvg').addEventListener('click', () => {
      const blob = new Blob([topoSvg('light', true)], { type: 'image/svg+xml' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = (cur().name || 'network').replace(/[^\w-]+/g, '_') + '-network-map.svg';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      $('#topomsg').textContent = 'SVG downloaded (light theme, for documents).';
    });
    $('#btnSvgCopy').addEventListener('click', async () => { $('#topomsg').textContent = (await copy(topoSvg('light', true))) ? 'SVG copied.' : 'Copy was blocked. Use Download SVG instead.'; });
    let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (openSec === 'diagram') renderTopo(); }, 150); });
  }

  // ---------- outputs ----------
  function text(kind) {
    if (!result || !result.ok) return '';
    const p = project();
    switch (kind) {
      case 'csv': return Fmt.toCSV(result);
      case 'forti': return Fmt.toFortiOS(result, p, p.ifName);
      case 'text': return Fmt.toText(result, p);
      case 'polcli': return Fmt.toPolicyFortiOS(result, p, p.ifName);
      case 'remote': return Fmt.toRemoteFortiOS(result, p, p.ifName);
      case 'routes': return Fmt.toRoutesFortiOS(result, p);
    }
    return '';
  }
  // The comments of a generated CLI, shown beside it and never pasted.
  function notes(kind) {
    if (!result || !result.ok) return '';
    const p = project();
    const bk = Contract.blockers(cur().brief), pre = bk.length ? `WARNING: brief conflict not settled (${bk.map(o => o.label).join(', ')}). Check with the client before using this CLI.\n\n` : '';
    return pre + Brief.incompleteNote(cur().brief) + (kind === 'forti' ? Fmt.fortiNotes(result, p, p.ifName) : kind === 'polcli' ? Fmt.policyNotes(result, p, p.ifName) : kind === 'remote' ? Fmt.remoteNotes(result, p, p.ifName) : kind === 'routes' ? Fmt.routesNotes(result, p) : '');
  }
  function renderExport() {
    $$('.subtabs button').forEach(b => b.classList.toggle('on', b.dataset.out === outView));
    ['forti', 'csv', 'text'].forEach(k => { $('#out-' + k).hidden = k !== outView; });
    const ifn = $('#ifName'); if (ifn.value !== (cur().ifName || '')) ifn.value = cur().ifName || '';
    $('#fortinote').textContent = Fmt.FORTI_NOTE;
    const none = FIXLINK + ' to enable this output.';
    ['forti', 'csv', 'text'].forEach(k => { if (k === outView) setPre($('#pre-' + k), text(k), none); });
    $('#notes-forti').textContent = notes('forti');
  }
  async function copy(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* fall back */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length);
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e) { return false; }
  }
  // Show explanations: one switch for the whole app, remembered on this device. Warnings never carry .exp, so they always show.
  function paintExp() {
    const on = document.body.classList.contains('showexp');
    $$('[data-showexp]').forEach(b => { b.textContent = on ? 'Hide explanations' : 'Show explanations'; b.setAttribute('aria-pressed', on); });
  }
  function bindExp() {
    let v = null; try { v = localStorage.getItem('subnetpal.exp'); } catch (e) { /* private mode */ }
    document.body.classList.toggle('showexp', v !== '0');   // first-time users (nothing saved yet) start with explanations on; an explicit choice is remembered
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-showexp]'); if (!b) return;
      const on = document.body.classList.toggle('showexp');
      try { localStorage.setItem('subnetpal.exp', on ? '1' : '0'); } catch (x) { /* just not remembered */ }
      paintExp();
    });
    paintExp();
  }
  // For consoles that join pasted lines (the FortiGate GUI CLI console): download the CLI as a file, or as a PowerShell script that types it for you.
  function downloadText(name, t) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const CLI_KINDS = ['forti', 'polcli', 'remote', 'routes'];
  // Send to Lab: switch to the Lab tab and type the CLI into the FortiOS mock's console.
  // Split view (desktop): SubnetPal left, the Lab right, one live mock at a time.
  const WIDE = window.matchMedia ? matchMedia('(min-width: 1100px)') : { matches: false, addEventListener() {} };
  const splitOn = () => document.body.classList.contains('split') && WIDE.matches;
  const labFrame = () => splitOn() ? $('#labsplitframe') : $('#labframe');
  const labErr = () => toast('The Lab did not load. Reload the page.');
  function labWidth(w) {
    const max = Math.max(380, window.innerWidth - 560), v = Math.round(Math.min(max, Math.max(380, +w || window.innerWidth / 2)));
    document.body.style.setProperty('--labw', v + 'px'); return v;
  }
  function applySplit(on) {
    document.body.classList.toggle('split', on);
    $('#btnSplit').setAttribute('aria-pressed', String(on)); $('#btnSplit').classList.toggle('on', on);
    $('#labtab').setAttribute('aria-expanded', String(on));
    if (splitOn()) {
      Lab.unload($('#labframe')); Lab.load($('#labsplitframe')).catch(labErr);
      if (openSec === 'lab') setOpen('plan', false);
    } else {
      Lab.unload($('#labsplitframe'));
      if (openSec === 'lab') Lab.load($('#labframe')).catch(labErr);
    }
  }
  function bindSplit() {
    let w = null, on = false;
    try { w = localStorage.getItem('subnetpal.labw'); on = localStorage.getItem('subnetpal.split') === '1'; } catch (e) { /* private mode */ }
    labWidth(w);
    // Slide the Lab in from / out to the right (~250 ms); no animation for reduced motion or when the split is not showing.
    const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const setSplit = v => {
      const b = document.body;
      if (b.classList.contains('labout')) return;
      try { localStorage.setItem('subnetpal.split', v ? '1' : '0'); } catch (e) { /* just not remembered */ }
      if (v && !calm() && WIDE.matches && !b.classList.contains('split')) { b.classList.add('labanim'); applySplit(true); setTimeout(() => b.classList.remove('labanim'), 300); }
      else if (!v && !calm() && splitOn()) { b.classList.add('labanim', 'labout'); setTimeout(() => { b.classList.remove('labanim', 'labout'); applySplit(false); }, 260); }
      else applySplit(v);
    };
    $('#btnSplit').addEventListener('click', () => setSplit(!document.body.classList.contains('split')));
    $('#labtab').addEventListener('click', () => setSplit(true));
    $('#labclose').addEventListener('click', () => { setSplit(false); $('#labtab').focus(); });
    $('#btnBackup2').addEventListener('click', () => { $('#sysset').open = false; $('#btnBackup').click(); });
    document.addEventListener('click', e => { const d = $('#sysset'); if (d.open && !d.contains(e.target)) d.open = false; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { const d = $('#sysset'); if (d.open) { d.open = false; d.querySelector('summary').focus(); } } });
    WIDE.addEventListener('change', () => {
      const wasSplit = document.body.classList.contains('split');
      applySplit(wasSplit);
      if (wasSplit && !WIDE.matches) setOpen('lab', true);   // window shrank below 1100px: keep the Lab in view as the Lab tab
    });
    window.addEventListener('resize', () => { if (splitOn()) labWidth(parseInt(document.body.style.getPropertyValue('--labw'), 10)); });
    const div = $('#labdiv'), keep = v => { try { localStorage.setItem('subnetpal.labw', String(v)); } catch (e) { /* not remembered */ } };
    div.addEventListener('pointerdown', e => { e.preventDefault(); div.setPointerCapture(e.pointerId); document.body.classList.add('labdrag'); });
    div.addEventListener('pointermove', e => { if (document.body.classList.contains('labdrag')) labWidth(window.innerWidth - e.clientX - 16); });
    const end = () => { if (!document.body.classList.contains('labdrag')) return; document.body.classList.remove('labdrag'); keep(parseInt(document.body.style.getPropertyValue('--labw'), 10)); };
    div.addEventListener('pointerup', end); div.addEventListener('pointercancel', end);
    div.addEventListener('keydown', e => {
      const d = e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0; if (!d) return;
      e.preventDefault(); keep(labWidth(parseInt(document.body.style.getPropertyValue('--labw'), 10) + d));
    });
    if (on) applySplit(true);
  }
  function sendToLab(raw) {
    const t = raw ? Fmt.cliForPaste(raw) : '';
    if (!t) { toast('Nothing to send yet. Fix the problem at the top first.'); goErr(); return; }
    if (/PORT_CHANGE_ME/.test(t)) { toast('Not sent: the CLI still says PORT_CHANGE_ME. In Client info, Firewall ports, pick "New ports needed" (or enter the client ports), or type a Parent port on the Export tab.', 7000); return; }
    const d = $('#clidlg'); if (d.open) { if (d.close) d.close(); else d.removeAttribute('open'); }
    if ($('#carddlg').open) closeCard();
    if (!splitOn()) setOpen('lab', true);
    Lab.send(labFrame(), t).then(n => toast(`Sent ${n} lines to the Lab console`)).catch(() => toast('The Lab did not load. Reload the page.'));
  }
  function bindOutputs() {
    $$('[data-copy]').forEach(b => { if (CLI_KINDS.indexOf(b.dataset.copy) < 0) return; const t = document.createElement('button'); t.type = 'button'; t.className = 'btn sm'; t.textContent = 'Type-in script (.ps1)'; t.title = 'For the FortiGate GUI console, which joins pasted lines. Run in PowerShell, then click the console.'; t.addEventListener('click', () => { const raw = text(b.dataset.copy); if (!raw) { toast('Nothing to download yet. Fix the problem at the top first.'); goErr(); return; } downloadText('subnetpal-type-in.ps1', Fmt.cliTyper(raw)); toast('Downloaded. In PowerShell: run it, then click the console within 8 seconds.'); }); b.insertAdjacentElement('afterend', t);
      const l = document.createElement('button'); l.type = 'button'; l.className = 'btn sm'; l.textContent = 'Send to Lab'; l.title = 'Type this CLI into the FortiOS mock on the Lab tab'; l.addEventListener('click', () => sendToLab(text(b.dataset.copy))); t.insertAdjacentElement('afterend', l); });
    $('#labcli').addEventListener('click', () => Lab.load(labFrame()).then(cli => cli.open()).catch(labErr));
    $('#labforti').addEventListener('click', () => sendToLab(text('forti')));
    $('.subtabs').addEventListener('click', e => { const b = e.target.closest('button[data-out]'); if (!b) return; outView = b.dataset.out; renderExport(); });
    $$('[data-copy]').forEach(b => b.addEventListener('click', async () => {
      const raw = text(b.dataset.copy), t = raw && CLI_KINDS.indexOf(b.dataset.copy) >= 0 ? Fmt.cliForPaste(raw) : raw;
      if (!t) { toast('Nothing to copy yet. Fix the problem at the top first.'); goErr(); return; }
      const ok = await copy(t);
      toast(ok ? (CLI_KINDS.indexOf(b.dataset.copy) >= 0 ? 'Copied. Before pasting: config backed up, and not on the port you manage through?' : 'Copied to the clipboard.') : 'Copy was blocked. Press and hold the text, choose Select All, then Copy.');
      const old = b.textContent; b.textContent = ok ? 'Copied!' : 'Copy failed'; setTimeout(() => { b.textContent = old; }, 1500);
    }));
    $('#ifName').addEventListener('input', e => { cur().ifName = e.target.value; touch(); renderExport(); });
    $('#btnReport').addEventListener('click', () => {
      if (!result || !result.ok) { toast('Fix the problem at the top first, then generate the report.'); goErr(); return; }
      const board = Draw.normalize(prep().board);
      const html = ClientReport.build(result, project(), Topology.build(result, project(), { cols: 2, theme: 'light', color, standalone: true, plain: true, vpn: Remote.plan(result, project()) }), board.items.length ? Draw.svg(board, { standalone: true }) : '');
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const w = window.open(url, '_blank');
      if (!w) { toast('The report was blocked as a pop-up. Allow pop-ups for this site and try again.'); URL.revokeObjectURL(url); return; }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  }

  // ---------- prepare: client details, notes (read by rules), steps guide, flows, drawing board ----------
  // Saved on the client as prep: { steps:{id:true}, text, flows:[{who,what,how}], board }, plus details:{contact,phone,email,address,date,engineer}.
  function prep() { const c = cur(); c.prep = Prep.normalize(c.prep); return c.prep; }
  function details() { const c = cur(); c.details = Prep.normDetails(c.details); return c.details; }
  let board = null, prepFor = null, found = null, notesTimer = 0;
  const flowRow = (f, i) => `<div class="flowrow" data-flow="${i}">
      <label class="fld">Who<input data-ff="who" list="prepnets" value="${esc(f.who)}" autocomplete="off" placeholder="e.g. Staff LAN"></label>
      <label class="fld">What<input data-ff="what" list="prepnets" value="${esc(f.what)}" autocomplete="off" placeholder="e.g. Servers"></label>
      <label class="fld">How<input data-ff="how" value="${esc(f.how)}" autocomplete="off" placeholder="e.g. https, rdp"></label>
      <span class="flowact"><button type="button" class="btn sm primary" data-fmake>Make policy</button><button type="button" class="pdelx" data-fdel aria-label="Delete flow ${i + 1}" title="Delete">&times;</button></span></div>`;
  function renderFlows() { const f = prep().flows, el = $('#flowlist'); if (!el) return; el.innerHTML = f.length ? f.map(flowRow).join('') : '<p class="hint">No flows yet. Add them from your notes above, or one by one.</p>'; const n = $('#flowcount'); if (n) n.textContent = f.length; }
  const FLOWS_HTML = `<datalist id="prepnets"></datalist>
      <p class="hint exp">One row per flow. Who and What: network names from the plan, "internet" or "all internal". How: services (https, rdp, smb, print, dns, ping...) or "block". Make policy opens a filled-in policy to check and save.</p>
      <div id="flowlist" class="flowlist"></div><div class="btnrow"><button id="btnAddFlow" class="btn sm" type="button">+ Add flow</button></div>`;
  const sameFlow = (a, b) => ['who', 'what', 'how'].every(k => String(a[k] || '').trim().toLowerCase() === String(b[k] || '').trim().toLowerCase());
  const flowAdded = f => prep().flows.some(x => sameFlow(x, f));
  function netInPlan(n) {
    if (n.kind === 'mgmt') return true;                                     // always planned
    const al = result && result.ok ? result.allocations : [];
    return al.some(a => (n.kind === 'other' ? a.name.toLowerCase() === n.name.toLowerCase() : Access.kindOf(a) === n.kind));
  }
  const arrow = f => `${esc(f.who)} <span aria-hidden="true">&rarr;</span><span class="sr"> to </span> ${esc(f.what)}`;
  const chips = (label, list) => list.length ? `<div class="fchips"><span class="flabel">${label}</span>${list.map(it => `<span class="chip">${esc(it.name)}${it.count ? ` <b>${it.count}</b>` : ''}</span>`).join('')}</div>` : '';
  const nothing = t => `<p class="hint fnone">${t}</p>`;
  // What each step shows from the notes. Buttons carry data-act; nothing here changes data.
  function stepFound(id) {
    const f = found, c = cur();
    if (id === 'nouns') {
      const h = chips('People', f.groups) + chips('Devices', f.devices) + chips('Servers', f.servers);
      return h || nothing('Nothing found yet. Write who works there, their devices and servers, e.g. "12 staff, 2 printers, a NAS".');
    }
    if (id === 'map') return f.networks.length ? `<p class="fline">Internet, the FortiGate and ${f.networks.length} network${f.networks.length === 1 ? '' : 's'} to draw.</p><div class="btnrow"><button type="button" class="btn sm" data-act="sketch">Sketch from notes</button></div>` : nothing('Networks found in your notes will be sketched here.');
    if (id === 'base') {
      const rows = f.networks.map((n, i) => `<li class="frow2"><span class="ftxt">${n.vlan ? `<span class="dim">VLAN ${esc(n.vlan)}</span> ` : ''}<b>${esc(n.name)}</b>${n.build !== n.name ? ` <span class="dim">(${esc(n.build)} in the plan)</span>` : ''}${n.size ? ` · ${n.size}` : ''}</span>${netInPlan(n) ? '<span class="fok">In plan</span>' : `<button type="button" class="btn sm primary" data-act="net" data-i="${i}">Send to build</button>`}</li>`).join('');
      const wan = f.wanPort ? `<li class="frow2"><span class="ftxt">Internet (WAN) port <b class="mono">${esc(f.wanPort)}</b></span>${(c.wanPort || '').toLowerCase() === f.wanPort ? '<span class="fok">Set</span>' : `<button type="button" class="btn sm" data-act="wan">Send to build</button>`}</li>` : '';
      const todo = f.networks.filter(n => !netInPlan(n)).length;
      return rows || wan ? `<ul class="flist">${rows}${wan}</ul>${todo > 1 ? `<div class="btnrow"><button type="button" class="btn sm" data-act="allnets">Send all ${todo} to build</button></div>` : ''}<p class="hint exp">VLAN numbers in the plan are SubnetPal's own; sizes become the device counts (growth buffer added on top).</p>` : nothing('No networks found yet. Write e.g. "VLAN 20 Servers: NAS. Size for 6" or "guest wifi for 30 phones".');
    }
    if (id === 'flows') {
      const list = f.flows.filter(x => !x.vpn), todo = list.filter(x => !flowAdded(x)).length;
      const rows = list.map(x => `<li class="frow2"><span class="ftxt">${arrow(x)} · <b>${esc(x.how || '?')}</b>${x.custom.length ? ` <span class="warnchip">needs custom service ${esc(x.custom.join(', '))}</span>` : ''}${x.extras.length ? ` <span class="dim">(${esc(x.extras.join(', '))})</span>` : ''}</span>${flowAdded(x) ? '<span class="fok">Added</span>' : `<button type="button" class="btn sm primary" data-act="flow" data-i="${f.flows.indexOf(x)}">Add</button>`}</li>`).join('');
      const open = prep().flows.length > 0 || $('#flowsbox') && $('#flowsbox').open;
      return (rows ? `<ul class="flist">${rows}</ul>${todo > 1 ? `<div class="btnrow"><button type="button" class="btn sm" data-act="allflows">Add all ${todo} to the flows table</button></div>` : ''}` : nothing('No flows found yet. Write e.g. "Staff -> Servers: allow SMB" or "Guests cannot reach staff".'))
        + `<details class="stepnotes" id="flowsbox"${open ? ' open' : ''}><summary>Flows table (<span id="flowcount">${prep().flows.length}</span>)</summary>${FLOWS_HTML}</details>`;
    }
    if (id === 'pols') { const n = prep().flows.length; return n ? `<p class="fline">${n} flow${n === 1 ? '' : 's'} in the flows table: use <b>Make policy</b> on each row (step 4), then check the Policies tab.</p>` : nothing('Add flows in step 4 first; each becomes one policy.'); }
    if (id === 'admin') return f.admin.length ? `<ul class="fbul">${f.admin.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : nothing('Nothing found. Note who the admins are, MFA, and where admin login is allowed from.');
    if (id === 'vpn') {
      const it = c.intake, rm = it.remote || {}, set = rm.on && String(rm.count) === String(f.remote);
      const vf = f.flows.filter(x => x.vpn);
      const top = f.remote ? `<ul class="flist"><li class="frow2"><span class="ftxt"><b>${f.remote}</b> remote user${f.remote === 1 ? '' : 's'}</span>${set ? '<span class="fok">In plan</span>' : '<button type="button" class="btn sm primary" data-act="remote">Send to build</button>'}</li></ul>` : '';
      const fl = vf.length ? `<ul class="fbul">${vf.map(x => `<li>${arrow(x)} · ${esc([x.how].concat(x.custom).filter(Boolean).join(', ') || '?')}</li>`).join('')}</ul><p class="hint exp">Set what VPN users reach on the Remote tab.</p>` : '';
      return top + fl || nothing('Nothing found. Write e.g. "3 remote users on FortiClient VPN".');
    }
    if (id === 'prove') return f.prove.length ? `<ul class="fbul">${f.prove.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : nothing('Nothing found. List the tests that prove it works, under a "Done when" or "Test" heading.');
    return '';
  }
  function renderSteps() {
    const pr = prep();
    found = Prep.readNotes(pr.text);
    const keepFlows = $('#flowsbox') && $('#flowsbox').open;
    $('#prepsteps').innerHTML = Prep.STEPS.map((s, i) => `<li class="prepstep${pr.steps[s.id] ? ' done' : ''}"><div class="stephead"><label class="check"><input type="checkbox" data-step="${s.id}"${pr.steps[s.id] ? ' checked' : ''}><span><b>${i + 1}. ${esc(s.title)}</b><span class="hint">${esc(s.text)}</span></span></label>${s.tab ? `<button type="button" class="btn sm" data-goto="${s.tab}">Open ${esc(s.tab[0].toUpperCase() + s.tab.slice(1))}</button>` : ''}</div><div class="found">${stepFound(s.id)}</div></li>`).join('');
    if (keepFlows && $('#flowsbox')) $('#flowsbox').open = true;
    const nets = result && result.ok ? Policy.policyNets(result.allocations) : [];
    $('#prepnets').innerHTML = nets.concat(['internet', 'all internal']).map(n => `<option value="${esc(n)}"></option>`).join('');
    renderFlows();
  }
  function renderDetails() {
    const c = cur(), d = details();
    $$('#prepdet [data-det]').forEach(el => { if (el === document.activeElement) return; const k = el.dataset.det; el.value = k === 'name' ? c.name || '' : k === 'site' ? c.site || '' : d[k] || ''; });
    const df = $('#detfound'), cl = found && found.client;
    df.hidden = !(cl && (c.name || '').trim().toLowerCase() !== cl.toLowerCase());
    if (!df.hidden) df.innerHTML = `Client in your notes: <b>${esc(cl)}</b> <button type="button" class="btn sm" data-act="usename">Use as client name</button>`;
  }
  function renderPrep() {
    const pr = prep(), c = cur();
    const ta = $('#prepnotes'); if (ta !== document.activeElement || prepFor !== c.id) ta.value = pr.text;
    renderSteps();
    renderDetails();
    renderPrepBrief();
    if (prepFor !== c.id) { prepFor = c.id; if (board) board.reload(); }
    if (!board) board = Draw.mount($('#drawbox'), { load: () => prep().board, save: b => { prep().board = b; touch(); renderSummaries(); }, fileName: () => 'subnetpal-sketch-' + ((cur().name || 'client').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client') });
  }
  // Send to build: found network -> intake answers (the plan is then rebuilt from the intake, as when typing in Client info).
  function sendNet(n) {
    const it = cur().intake, size = String(n.size || '');
    if (n.kind === 'mgmt') return false;
    if (n.kind === 'staff') it.counts.staff = size || it.counts.staff || '2';
    else if (it.req[n.kind] !== undefined || Prep.KIND_NAME[n.kind]) { it.req[n.kind] = true; it.counts[n.kind] = size || it.counts[n.kind] || '2'; }
    else {
      it.others = it.others || [];
      if (it.others.some(o => String(o.name || '').toLowerCase() === n.name.toLowerCase())) return false;
      if (it.others.length >= Intake.MAX_OTHERS) { toast(`That is the most extra pools one client can hold (${Intake.MAX_OTHERS}).`); return false; }
      it.others.push({ name: n.name.slice(0, 20), count: size });
    }
    return true;
  }
  function rebuild(msg) { Intake.applyIntake(cur()); renderIntake(); touch(); recalc(); if (msg) toast(msg); }
  function bindPrep() {
    $('#prepnotes').addEventListener('input', e => {
      prep().text = e.target.value.slice(0, 40000); touch();
      clearTimeout(notesTimer); notesTimer = setTimeout(() => { renderSteps(); renderDetails(); renderSummaries(); }, 350);
    });
    $('#prepdet').addEventListener('input', e => {
      const k = e.target.dataset.det; if (!k) return;
      const c = cur(), v = e.target.value.slice(0, 200);
      if (k === 'name' || k === 'site') { c[k] = v; $(k === 'name' ? '#i-name' : '#i-site').value = v; renderClientSel(); if (k === 'name') renderDetails(); }
      else details()[k] = v;
      touch();
    });
    $('#detfound').addEventListener('click', e => {
      if (!e.target.closest('[data-act="usename"]') || !found || !found.client) return;
      cur().name = found.client; $('#i-name').value = found.client; touch(); renderClientSel(); renderDetails();
    });
    $('#prepsteps').addEventListener('input', e => {
      const id = e.target.dataset && e.target.dataset.step; if (!id) return;
      const pr = prep(); if (e.target.checked) pr.steps[id] = true; else delete pr.steps[id];
      e.target.closest('.prepstep').classList.toggle('done', e.target.checked); touch(); renderSummaries();
    });
    $('#prepsteps').addEventListener('click', e => {
      const g = e.target.closest('[data-goto]'); if (g) { setOpen(g.dataset.goto, true); return; }
      const b = e.target.closest('[data-act]'); if (!b || !found) return;
      const act = b.dataset.act, i = +b.dataset.i, c = cur();
      if (act === 'net') { const n = found.networks[i]; if (n && sendNet(n)) rebuild(`${n.build} sent to the plan`); }
      else if (act === 'allnets') { const sent = found.networks.filter(n => !netInPlan(n) && sendNet(n)); if (sent.length) rebuild(`${sent.length} network${sent.length === 1 ? '' : 's'} sent to the plan`); }
      else if (act === 'wan') { c.wanPort = found.wanPort; c.portMode = 'existing'; renderIntake(); $('#i-wanport').value = c.wanPort; touch(); recalc(); toast(`WAN port set to ${c.wanPort}`); }
      else if (act === 'remote') { const it = c.intake; it.remote = Object.assign({ reach: null }, it.remote, { on: true, count: String(found.remote) }); renderIntake(); touch(); recalc(); toast(`${found.remote} remote users sent to the plan`); }
      else if (act === 'flow' || act === 'allflows') {
        const add = (act === 'flow' ? [found.flows[i]] : found.flows.filter(x => !x.vpn)).filter(x => x && !flowAdded(x)), pr = prep();   // prep() re-normalises, so take it after flowAdded
        const room = 60 - pr.flows.length; if (add.length > room) toast('That is the most flows one client can hold (60).');
        add.slice(0, Math.max(0, room)).forEach(x => pr.flows.push({ who: x.who, what: x.what, how: x.how }));
        touch(); renderSteps(); renderSummaries(); const fb = $('#flowsbox'); if (fb) fb.open = true;
      } else if (act === 'sketch') {
        if (Draw.normalize(prep().board).items.length && !confirm('Replace your drawing with a sketch from the notes?')) return;
        prep().board = Prep.sketch(found, Draw); touch(); if (board) board.reload(); renderSummaries(); toast('Sketch drawn on the drawing board below');
      }
    });
    $('#prepsteps').addEventListener('click', e => { if (e.target.closest('#btnAddFlow')) addFlow(); });
    function addFlow() {
      const pr = prep(); if (pr.flows.length >= 60) { toast('That is the most flows one client can hold (60).'); return; }
      pr.flows.push({ who: '', what: '', how: '' }); touch(); renderFlows(); renderSummaries();
      const ins = $$('#flowlist [data-ff="who"]'); if (ins.length) ins[ins.length - 1].focus();
    }
    const box = $('#prepsteps');
    box.addEventListener('input', e => { const r = e.target.closest('[data-flow]'), k = e.target.dataset.ff; if (!r || !k) return; const f = prep().flows[+r.dataset.flow]; if (f) { f[k] = e.target.value.slice(0, 200); touch(); } });
    box.addEventListener('click', e => {
      const r = e.target.closest('[data-flow]'); if (!r) return;
      const i = +r.dataset.flow, pr = prep();
      if (e.target.closest('[data-fdel]')) { pr.flows.splice(i, 1); touch(); renderSteps(); renderSummaries(); return; }
      if (e.target.closest('[data-fmake]')) {
        if (!result || !result.ok || !Policy.policyNets(result.allocations).length) { toast('Fill in the client info first so the plan has networks.'); return; }
        const out = Prep.flowToPolicy(pr.flows[i], result.allocations);
        openPol(-1, e.target.closest('button'), false, out.policy);
        if (out.why.length) toast('Check: ' + out.why.join('; '));
      }
    });
  }

  // ---------- accordion + jump bar ----------
  function renderSection(name) {
    if (!result) return;
    if (name === 'prepare') renderPrep();
    else if (name === 'plan') { renderMap(); renderCards(); renderRoutes(); renderGaps(); }
    else if (name === 'diagram') renderTopo();
    else if (name === 'policies') renderPolicies();
    else if (name === 'remote') renderRemote();
    else if (name === 'export') renderExport();
    else if (name === 'lab' && !splitOn()) Lab.load($('#labframe')).catch(() => toast('The Lab did not load. Reload the page.'));
  }

  // ---------- policies ----------
  const polMsg = (t, bad) => { const m = $('#parsemsg'); m.textContent = t; m.classList.toggle('warnbox', !!bad); };
  function materialize() {
    const c = cur();
    if (!c.pol || !Array.isArray(c.pol.list)) c.pol = { edited: false, list: [], toggles: {} };
    if (!c.pol.edited) { c.pol.list = Policy.defaults(result.allocations, Policy.cardCtx(project(), result.allocations)); c.pol.edited = true; }
    c.pol.list = Policy.tidy(c.pol.list, result.allocations).list;   // same order the screen and the CLI show (Policy.effective tidies too)
    return c.pol.list;
  }
  const TIER_LABEL = { baseline: 'Baseline', recommended: 'Recommended', optional: 'Optional' };
  const RISK_LABEL = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' };
  const badge = (cls, label) => `<span class="badge ${cls}">${esc(label)}</span>`;
  // Tier, risk and the client need for a policy that came from a library card. Policies the engineer made have no card.
  function polCardHtml(p, libMap) {
    const card = p.card && Cards.byId(p.card); if (!card) return '';
    const st = libMap.get(card.id) || { tier: card.tier, because: '' };
    return `<div class="polcard">${badge('tier-' + st.tier, TIER_LABEL[st.tier])}${badge('risk-' + card.risk, RISK_LABEL[card.risk])}
      <span class="polwhy exp">${esc(card.why)}${st.because ? ` <i>Because: ${esc(st.because)}.</i>` : ''}</span></div>`;
  }
  // The web filter profile on a policy, in one line (accept policies only).
  const polWebLine = p => (p.webf && p.webf.groups && p.action !== 'deny'
    ? `<div class="polweb">Web filter: <b>${esc(Webcat.label(p.webf.preset))}</b> · ${esc(Webcat.summary(p.webf.groups))}</div>` : '');
  function cardListHtml(lib, edited) {
    const groups = [['baseline', 'Baseline'], ['recommended', 'Recommended'], ['optional', 'Optional']];
    return groups.map(([t, label]) => {
      const rows = lib.filter(e => e.tier === t);
      if (!rows.length) return '';
      return `<h3 class="cardgrp">${label}</h3>` + rows.map(e => {
        const c = e.card, isP = c.type === 'policy';
        const ctl = isP
          ? `<input type="checkbox" data-card="${esc(c.id)}"${e.on ? ' checked' : ''}${t === 'baseline' && !edited ? ' disabled' : ''} aria-label="${esc(c.name)}">`
          : '<span class="badge advice">Advice</span>';
        return `<label class="cardrow${e.on || !isP ? '' : ' off'}">${ctl}<span><b>${esc(c.name)}</b> ${badge('risk-' + c.risk, RISK_LABEL[c.risk])}
          <span class="polwhy exp">${esc(c.why)}${e.because ? ` <i>Because: ${esc(e.because)}.</i>` : ''}${isP ? '' : ' ' + esc(c.text)}</span></span></label>`;
      }).join('');
    }).join('');
  }
  // Website / application controls for one policy (Accept policies only). Edits go to the popup draft until Save.
  function polWebHtml(p) {
    if (p.action === 'deny') return '<p class="hint">Website and application profiles apply to Accept policies only.</p>';
    const o = (v, l, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
    const web = p.web || { mode: '', sites: '', cats: [] }, app = p.app || { mode: '', cats: [] };
    const cat = (kind, list, sel) => list.map(c => `<label class="check small"><input type="checkbox" data-pcat="${kind}" value="${c.id}"${sel.indexOf(c.id) >= 0 || sel.indexOf(String(c.id)) >= 0 ? ' checked' : ''}> ${esc(c.l)}</label>`).join('');
    const mode = (sel, a, b) => `<option value=""${sel === '' ? ' selected' : ''}>Off</option><option value="allow"${sel === 'allow' ? ' selected' : ''}>${a}</option><option value="block"${sel === 'block' ? ' selected' : ''}>${b}</option>`;
    return `<details class="polmore"${web.mode || app.mode || p.webf ? ' open' : ''}><summary>Websites and applications (optional)</summary>
        <div class="webf"><label>Web filter profile (FortiGuard categories)<select data-wpreset>${o('', 'Off', !p.webf)}${Webcat.PRESET_IDS.map(id => o(id, Webcat.label(id), p.webf && p.webf.preset === id)).join('')}${p.webf && p.webf.preset === 'custom' ? o('custom', 'Custom', true) : ''}</select></label>
          <div class="wgrid">${Webcat.GROUPS.map(g => `<label>${esc(g.label)}<select data-wg="${g.id}"${p.webf ? '' : ' disabled'}>${Webcat.ACTIONS.map(a => o(a.v, a.l, p.webf && Webcat.normGroups(p.webf.groups)[g.id] === a.v)).join('')}</select></label>`).join('')}</div></div>
        <label>Websites<select data-pf="web.mode">${mode(web.mode, 'Allow-list (only these sites)', 'Block-list (block these sites)')}</select></label>
        <textarea data-pf="web.sites" rows="2" spellcheck="false" autocapitalize="off" placeholder="Sites, e.g. example.com, news.example.com">${esc(web.sites || '')}</textarea>
        <div class="catbox">${cat('web', Policy.WEB_CATS, web.cats || [])}</div>
        <label>Application control<select data-pf="app.mode">${mode(app.mode, 'Allow only these categories', 'Block these categories')}</select></label>
        <div class="catbox">${cat('app', Policy.APP_CATS, app.cats || [])}</div>
        <p class="hint">Category IDs are unverified: check them on the lab VM.</p>
      </details>`;
  }
  // ---- policy tiles and popup (same dialog as the network cards) ----
  const SVC_LEGEND = [['HTTPS', 'Secure web, TCP 443'], ['DNS', 'Name lookups, 53'], ['SMB', 'Windows file share, 445'], ['RDP', 'Remote desktop, 3389'], ['SSH', 'Secure command line, 22'], ['HTTP', 'Plain web traffic, 80'], ['PING', 'ICMP ("are you there")']];
  const SVC_EXTRA = { SMTP: 'Email sending, 25', FTP: 'File transfer, 21', NTP: 'Time sync, UDP 123', SP_PRINT: 'Printing, TCP 9100, 631, 515' };
  const polSvcs = p => String(p.service || 'ALL').split(',').map(s => s.trim()).filter(Boolean);
  const polBad = (p, nets) => [p.src, p.dst].some(x => nets.indexOf(x) < 0 && x !== 'internet' && x !== 'internal');
  // For a network name: its interface name (same rule as the CLI) and subnet, or null if it is not in the plan.
  function polEnd(name, ph) {
    if (name === 'internet') return { top: Routes.inetIf(project()), sub: 'the internet side', note: 'all' };
    if (name === 'internal') return { top: 'any', sub: 'All internal networks', note: 'SP_INTERNAL' };
    const al = result.allocations, i = al.findIndex(a => a.name === name);
    return i < 0 ? null : { top: Fmt.ifaceNames(al, ph, project())[i], sub: name, note: al[i].cidr };
  }
  // A stack of slender planks, one per row, joined by small down arrows. The numbers sit in a fixed left gutter: dragging moves the policy, not the number. Implicit deny is the last plank.
  let polFilter = 'all';
  function renderPolFilter(list) {
    const n = Policy.filterCounts(list), box = $('#polfilter');
    if (!box) return;
    if (polFilter !== 'all' && !n[polFilter]) polFilter = 'all';
    box.hidden = list.length < 2;
    box.innerHTML = [['all', 'All'], ['allow', 'Allow'], ['deny', 'Deny'], ['internet', 'To internet']].map(([f, l]) => `<button type="button" class="pill${polFilter === f ? ' on' : ''}" data-pf2="${f}" aria-pressed="${polFilter === f}"${f !== 'all' && !n[f] ? ' disabled' : ''}>${l} <span class="pn">${n[f]}</span></button>`).join('');
  }
  function renderSnake() {
    const box = $('#snake'); if (!box || !result || !result.ok) return;
    const list = Policy.effective(project(), result.allocations), nets = Policy.policyNets(result.allocations), total = list.length + 1;
    const final = '<div class="ncard ptile deny final"><div class="plk"><span class="swatch" style="background:var(--bad)"></span><b class="ptitle">Implicit deny</b><span class="pflow">everything not matched above is blocked (SP_Final_deny)</span><span class="ntype pdeny">DENY</span></div></div>';
    box.dataset.f = polFilter;
    box.innerHTML = list.map((p, i) => polTile(p, i, nets)).concat([final]).map((t, k) => {
      const sc = (1 - 0.18 * k / Math.max(1, total - 1)).toFixed(3);   // planks taper from 100% (rule 1) to 82% (Implicit deny), with the right edge straight and the left edge stepping in
      return `<div class="slot" data-pk="${k < total - 1 ? Policy.filterKind(list[k]) + (list[k].dst === 'internet' ? ' internet' : '') : 'final'}"><span class="snum">${k < total - 1 ? k + 1 : '\u2022'}</span><div class="snk" data-k="${k}" style="--s:${sc}">${t}</div></div>` + (k < total - 1 ? '<div class="sarrow" aria-hidden="true"><span>\u2193</span></div>' : '');
    }).join('');
  }
  // Which networks, ports and subnets a policy touches (from and to), shown on the plank itself.
  function polAffects(p) {
    const ph = phOf(), end = (lab, n) => { const e = polEnd(n, ph); if (!e) return `<span class="paffe bad"><b>${lab}</b> ${esc(n)} <i>(not in plan)</i></span>`; return `<span class="paffe"><b>${lab}</b> ${esc(n === 'internet' ? 'Internet' : n === 'internal' ? 'All internal networks' : n)} &middot; <i>${esc(e.top)}${n === 'internet' || n === 'internal' ? '' : ' \u00b7 ' + esc(e.note)}</i></span>`; };
    return end('From', p.src) + end('To', p.dst);
  }
  function polTile(p, i, nets) {
    const deny = p.action === 'deny';
    const to = p.dst === 'internet' ? 'Internet' : p.dst === 'internal' ? 'All internal networks' : p.dst;
    return `<div class="ncard ptile${deny ? ' deny' : ''}${polBad(p, nets) ? ' bad' : ''}${stCls(doneKeyPol(p))}" role="button" tabindex="0" aria-haspopup="dialog" aria-label="Policy ${i + 1}: ${esc(Policy.policyName(p))}" data-pol="${i}">
      <div class="plk"><button type="button" class="phandle" data-phandle aria-label="Drag to reorder policy ${i + 1}" title="Drag to reorder">&#8942;&#8942;</button><span class="swatch" style="background:${deny ? 'var(--bad)' : 'var(--ok)'}"></span><b class="ptitle">${esc(Policy.policyName(p))}</b>
        <span class="pflow">${esc(p.src)} &rarr; ${esc(to)}</span><span class="pchipsm">${polSvcs(p).map(x => `<span class="schip">${esc(x)}</span>`).join('')}</span>
        <span class="ntype ${deny ? 'pdeny' : 'pallow'}">${deny ? 'DENY' : 'ACCEPT'}</span>${doneBox(doneKeyPol(p))}<button type="button" class="pdelx" data-pdel aria-label="Delete policy ${i + 1}" title="Delete">&times;</button></div>
      <div class="paff">${polAffects(p)}</div>
      <div class="pconf" hidden><b>Delete this policy?</b><span><button type="button" class="btn sm danger" data-pdelgo>Delete</button><button type="button" class="btn sm" data-pdelno>Cancel</button></span></div></div>`;
  }
  // The popup body, laid out like the hand-drawn FortiGate policy table. Every cell edits the draft; nothing is stored until Save.
  const SVC_CHIPS = ['ALL', 'HTTPS', 'HTTP', 'DNS', 'SSH', 'RDP', 'SMB', 'SMTP', 'PING', 'FTP', 'NTP', 'SP_PRINT'];
  const polAutoName = p => Policy.policyName(Object.assign({}, p, { name: '' }));
  const UTM = [['av', 'AntiVirus'], ['web', 'Web filter'], ['dns', 'DNS filter'], ['app', 'Application control'], ['ips', 'IPS'], ['file', 'File filter']];
  const sslOf = p => p.ssl || (p.webf || (p.web && p.web.mode) || (p.app && p.app.mode) ? 'certificate-inspection' : 'no-inspection');
  const tog = (f, on) => `<label class="tgl"><input type="checkbox" data-pf="${f}"${on ? ' checked' : ''} aria-label="${f}"><span></span></label>`;
  const seg = (f, opts, val) => `<span class="pseg" role="group">${opts.map(([v, l]) => `<button type="button" class="${v === val ? 'on' : ''}" data-pseg="${f}" data-v="${v}" aria-pressed="${v === val}">${l}</button>`).join('')}</span>`;
  function polPopHtml(p, i, n, nets, libMap, isNew) {
    const ph = phOf();
    const f = polEnd(p.src, ph), t = polEnd(p.dst, ph), deny = p.action === 'deny', svcs = polSvcs(p);
    const o = (v, l, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
    const miss = x => (nets.indexOf(x) < 0 && x !== 'internet' && x !== 'internal');
    const srcOpts = lab => (miss(p.src) ? o(p.src, '(not in plan) ' + p.src, true) : '') + nets.map(x => o(x, lab ? `${polEnd(x, ph).top} \u00b7 ${x}` : x, p.src === x)).join('');
    const dstOpts = lab => o('internet', lab ? `${Routes.inetIf(project())} \u00b7 Internet` : 'Internet (all)', p.dst === 'internet') + o('internal', lab ? 'any \u00b7 All internal networks' : 'All internal networks', p.dst === 'internal') + (miss(p.dst) ? o(p.dst, '(not in plan) ' + p.dst, true) : '') + nets.map(x => o(x, lab ? `${polEnd(x, ph).top} \u00b7 ${x}` : x, p.dst === x)).join('');
    const names = SVC_CHIPS.concat(svcs.filter(x => SVC_CHIPS.indexOf(x) < 0));
    const chips = names.map(x => `<button type="button" class="schip tog${svcs.indexOf(x) >= 0 ? ' on' : ''}" data-psvc="${esc(x)}" aria-pressed="${svcs.indexOf(x) >= 0}">${esc(x)}</button>`).join('');
    const used = svcs.filter(x => x !== 'ALL');
    const legend = SVC_LEGEND.map(([k, v]) => [k, v]).concat(used.filter(x => SVC_EXTRA[x]).map(x => [x, SVC_EXTRA[x]]));
    const natNote = deny ? 'Not used on a deny rule.' : p.nat ? 'Swaps the private address for a public one (the public address from your ISP).' : 'Off: private addresses stay as they are, normal between your own networks.';
    return `<div class="popol${deny ? ' deny' : ''}" data-pi="${i}">
      ${isNew ? '' : topBar('pol:' + i, doneKeyPol(Policy.effective(project(), result.allocations)[i] || p))}
      <div class="polhead"><span class="dim small">${isNew ? 'New policy, added above the Implicit deny when you Save' : `Policy ${i + 1} of ${n}`}${polBad(p, nets) ? ' \u00b7 a network in this policy is not in the plan' : ''}</span>
        ${isNew ? '' : `<span class="polbtns"><button type="button" class="btn sm" data-pact="up" aria-label="Move up"${i === 0 ? ' disabled' : ''}>\u2191</button><button type="button" class="btn sm" data-pact="down" aria-label="Move down"${i === n - 1 ? ' disabled' : ''}>\u2193</button><button type="button" class="btn sm" data-pact="del" aria-label="Delete policy">\u00d7</button></span>`}</div>
      ${polCardHtml(p, libMap)}
      <div class="fos">
        <div class="frow"><span class="flab">Name</span><div><input id="pf-name" data-pf="name" value="${esc(p.name || '')}" placeholder="${esc(polAutoName(p))}" autocomplete="off" spellcheck="false"><span class="phint">empty uses the automatic name</span></div></div>
        <div class="frow"><span class="flab">Schedule</span><select data-pf="sched" aria-label="Schedule">${o('always', 'always', (p.sched || 'always') === 'always')}${o('none', 'none (never matches)', p.sched === 'none')}</select></div>
        <div class="frow"><span class="flab">Action</span>${seg('action', [['accept', '\u2713 ACCEPT'], ['deny', '\u2298 DENY']], deny ? 'deny' : 'accept')}</div>
        <div class="frow"><span class="flab">Incoming interface</span><div class="fchipsel"><span class="fchip">${esc(f ? f.top : p.src)}</span><select data-pf="src" aria-label="Incoming interface">${srcOpts(true)}</select></div></div>
        <div class="frow"><span class="flab">Outgoing interface</span><div class="fchipsel"><span class="fchip">${esc(t ? t.top : p.dst)}</span><select data-pf="dst" aria-label="Outgoing interface">${dstOpts(true)}</select></div></div>
        <div class="fhead">Source &amp; Destination</div>
        <div class="frow"><span class="flab">Source</span><div class="fchipsel"><span class="fchip">${esc(p.src)}</span><select data-pf="src" aria-label="Source">${srcOpts(false)}</select><span class="psub mono">${esc(f && f.note ? f.note : '')}</span></div></div>
        <div class="frow"><span class="flab">User/group</span><span class="phint">not used here: remote staff are set up on the Remote tab</span></div>
        <div class="frow"><span class="flab">Destination</span><div class="fchipsel"><span class="fchip">${esc(p.dst)}</span><select data-pf="dst" aria-label="Destination">${dstOpts(false)}</select><span class="psub mono">${esc(t ? (p.dst === 'internet' ? 'all (the internet)' : t.note) : '')}</span></div></div>
        <div class="frow"><span class="flab">Service</span><span class="pchips">${chips}</span></div>
        ${deny ? '' : `<div class="fhead">Firewall/Network Options</div>
        <div class="frow"><span class="flab">Inspection mode</span>${seg('insp', [['flow', 'Flow-based'], ['proxy', 'Proxy-based']], p.insp === 'proxy' ? 'proxy' : 'flow')}</div>
        <div class="frow"><span class="flab">NAT</span><div>${tog('nat', !!p.nat)}<span class="phint"> ${esc(natNote)}</span></div></div>
        ${p.nat ? `<div class="frow sub"><span class="flab">IP pool configuration</span>${seg('ippool', [['outgoing', 'Use Outgoing Interface Address'], ['dynamic', 'Use Dynamic IP Pool']], p.ippool === 'dynamic' ? 'dynamic' : 'outgoing')}</div>
        <div class="frow sub"><span class="flab">Source port translation</span>${seg('snat', [['always', 'Always'], ['conflict', 'When port conflicts'], ['never', 'Never']], ['always', 'never'].indexOf(p.snat) >= 0 ? p.snat : 'conflict')}</div>` : ''}
        <div class="frow"><span class="flab">Protocol options</span><select data-pf="prot" aria-label="Protocol options">${o('default', 'default', true)}</select></div>
        <div class="fhead">Security Profiles</div>
        ${UTM.map(([k, l]) => `<div class="frow"><span class="flab">${l}</span>${tog('utm.' + k, !!Policy.utmOf(p)[k])}</div>`).join('')}
        <div class="frow"><span class="flab">SSL inspection</span><select data-pf="ssl" aria-label="SSL inspection">${['no-inspection', 'certificate-inspection', 'deep-inspection'].map(x => o(x, x, sslOf(p) === x)).join('')}</select></div>`}
        <div class="fhead">Logging Options</div>
        <div class="frow"><span class="flab">Log allowed traffic</span><div>${tog('log', p.log !== false)}</div></div>
        ${p.log !== false ? `<div class="frow sub"><span class="flab"></span>${seg('logmode', [['utm', 'Security events'], ['all', 'All sessions']], p.logmode === 'utm' ? 'utm' : 'all')}</div>
        <div class="frow"><span class="flab">Generate logs when session starts</span>${tog('logstart', !!p.logstart)}</div>` : ''}
        <div class="frow"><span class="flab">Capture packets</span>${tog('capture', !!p.capture)}</div>
        <div class="frow"><span class="flab">Comments</span><div><textarea data-pf="comments" rows="2" maxlength="1023" aria-label="Comments" spellcheck="false">${esc(p.comments || '')}</textarea><span class="phint">${String(p.comments || '').length}/1023</span></div></div>
        <div class="frow"><span class="flab">Enable this policy</span>${tog('enabled', p.enabled !== false)}</div>
      </div>
      <div class="plegend"><span class="plab">Policy services</span>${legend.map(([k, v]) => `<span class="lg${svcs.indexOf(k) >= 0 ? ' used' : ''}"><span class="schip">${esc(k)}</span> ${esc(v)}</span>`).join('')}</div>
      <div class="polform">${polWebHtml(p)}</div>
      ${isNew ? '' : `<div class="fg"><div class="fgtop"><b>Set it up on the FortiGate</b></div>
        <p class="hint">Policy &amp; Objects, then Firewall Policy, then Create new. Open CLI shows the saved version of this policy with its address objects. Policies have fixed IDs: pasting twice overwrites. ${esc(Policy.NOTE)}</p></div>`}
      <div class="pfoot"><span class="dirtymsg" role="status"></span><button type="button" class="btn" data-pcancel>Cancel</button><button type="button" class="btn primary" data-psave>Save</button></div>
    </div>`;
  }
  let polOpen = -1, polDraft = null, polOrig = '', polNew = false;
  const polDirty = () => !!polDraft && (polNew || JSON.stringify(polDraft) !== polOrig);
  function openAddPol(opener) {
    if (!result || !result.ok) return;
    const dlg = $('#carddlg'); dlg.dataset.kind = 'add'; polOpen = -1;
    $('#cardsw').style.background = 'var(--accent)'; $('#cardtitle').textContent = 'Add new policy'; $('#cardtype').textContent = 'New';
    $('#cardbody').innerHTML = `<div class="addpol"><label class="fld">Describe a policy in a sentence
        <textarea id="tagline" rows="2" autocomplete="off" spellcheck="false" placeholder="e.g. Guests can access the internet but nothing else">${esc(cur().tagline || '')}</textarea></label>
      <p class="hint">Understood: "X internet only", "X can't reach Y", "X blocked from Y", "X can reach Y on https". Use network names from the plan. Separate several with a full stop.</p>
      <div class="btnrow"><button type="button" class="btn sm primary" data-padd="parse">Build policies from this</button><button type="button" class="btn sm" data-padd="blank">Or add a blank policy</button></div>
      <p id="parsemsg" class="hint" role="status"></p></div>`;
    if (opener) cardOpener = opener;
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    $('#tagline').focus();
  }
  // Open the popup on a draft copy of policy i (or a blank one). Changes stay in the draft until Save; Cancel, Esc and Close discard it.
  function openPol(i, opener, blank, draft) {
    if (!result || !result.ok) return;
    const list = Policy.effective(project(), result.allocations);
    if (draft) { polDraft = draft; polNew = true; polOpen = list.length; }
    else if (blank) { const nets = Policy.policyNets(result.allocations); if (!nets.length) return; polDraft = Policy.mkPolicy({ src: nets[0], dst: 'internet', service: 'ALL', action: 'accept', nat: true }); polNew = true; polOpen = list.length; }
    else { if (!list[i]) { closeCard(); return; } polDraft = JSON.parse(JSON.stringify(list[i])); polNew = false; polOpen = i; }
    polOrig = JSON.stringify(polDraft);
    if (opener) cardOpener = opener;
    renderPolPop();
    const dlg = $('#carddlg'); if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
  }
  function renderPolPop() {
    if (!polDraft || !result || !result.ok) return;
    const list = Policy.effective(project(), result.allocations), p = polDraft, i = polOpen, deny = p.action === 'deny', body = $('#cardbody'), keep = body.scrollTop;
    const nets = Policy.policyNets(result.allocations), lib = Policy.cardView(project(), result.allocations), libMap = new Map(lib.map(e => [e.card.id, e]));
    $('#carddlg').dataset.kind = 'pol';
    $('#cardsw').style.background = deny ? 'var(--bad)' : 'var(--ok)'; $('#cardtitle').textContent = polNew ? 'New policy' : `${i + 1}. ${Policy.policyName(p)}`; $('#cardtype').textContent = deny ? 'DENY' : 'ACCEPT';
    body.innerHTML = polPopHtml(p, i, list.length, nets, libMap, polNew);
    body.scrollTop = keep; polFoot();
  }
  function polFoot() { const m = $('#cardbody').querySelector('.dirtymsg'); if (m) m.textContent = polDirty() ? 'Unsaved changes' : ''; }
  // One policy as a standalone snippet: the full generator run with just this policy in the list.
  // idOffset keeps this policy's firewall ID the same as in the full export (its position in the list), so pasting either one overwrites the other.
  const polOne = (i, fn) => { const p = project(), list = Policy.effective(p, result.allocations); return list[i] ? fn(result, Object.assign({}, p, { pol: { edited: true, list: [list[i]], toggles: {} } }), p.ifName, { idOffset: i, only: true, total: list.length }) : ''; };
  function polCli(i) { return polOne(i, Fmt.toPolicyFortiOS); }
  function polNotes(i) { return polOne(i, Fmt.policyNotes); }
  function renderPolicyCli() { const t = text('polcli'); setPre($('#pre-polcli'), t, FIXLINK + ' to enable this output.'); $('#notes-polcli').textContent = notes('polcli'); }
  function renderPolicies() {
    const c = cur();
    $('#polnote').textContent = Policy.NOTE;
    if (!result || !result.ok) { $('#pollist').innerHTML = '<p class="hint">' + FIXLINK + ' to edit policies.</p>'; $('#cardlist').innerHTML = ''; $('#pre-polcli').textContent = ''; return; }
    const list = Policy.effective(project(), result.allocations), nets = Policy.policyNets(result.allocations);
    const lib = Policy.cardView(project(), result.allocations), libMap = new Map(lib.map(e => [e.card.id, e]));
    const offCount = lib.filter(e => e.card.type === 'policy' && !e.on).length;
    $('#cardlibsum').textContent = `Policy library (${lib.length} cards${offCount ? `, ${offCount} off` : ''})`;
    const sg = Suggest.run(result.allocations, c.intake), indL = (Suggest.INDUSTRIES.find(x => x.v === sg.industry) || {}).l || 'Office';
    $('#sugline').textContent = `Suggested for a ${sg.size} ${indL.toLowerCase()} site (${sg.staff} staff, ${sg.facts.ifaces} networks). Suggestions only seed the list: editing a policy keeps your own list.${c.intake.webFilter && Webcat.INDUSTRY_WHY[sg.industry] ? ' Web filtering: ' + Webcat.INDUSTRY_WHY[sg.industry] : ''}`;
    $('#sugnotes').innerHTML = sg.notes.map(n => `<li>${esc(n)}</li>`).join('');
    $('#cardlist').innerHTML = cardListHtml(lib, !!(c.pol && c.pol.edited));
    $('#pollist').innerHTML = (c.pol && c.pol.edited ? '' : '<p class="hint">These are the default rules for this plan and follow it when the plan changes. Editing anything below keeps your own list.</p>') +
      '<p class="hint">Rule 1 is checked first, then each plank down the stack. Drag the dots to reorder. Traffic takes the first rule that matches, and the last tile catches everything else. Tap a policy to see and edit it.</p><div class="snake" id="snake"></div>';
    renderPolFilter(list);
    renderSnake();
    renderPolicyCli();
    if (polDraft && $('#carddlg').dataset.kind === 'pol' && $('#carddlg').open) renderPolPop();
  }
  function setPath(p, path, v) {
    if (path === 'web.mode' || path === 'web.sites') { p.web = p.web || { mode: '', sites: '', cats: [] }; p.web[path.split('.')[1]] = v; }
    else if (path === 'app.mode') { p.app = p.app || { mode: '', cats: [] }; p.app.mode = v; }
    else if (path.indexOf('utm.') === 0) { p.utm = Policy.utmOf(p); p.utm[path.slice(4)] = v; }
    else p[path] = v;
    if (path === 'src' || path === 'dst' || path === 'action') p.name = '';
    if (path === 'action' && v === 'deny') p.nat = false;
    if (path === 'dst' && v === 'internet' && p.action === 'accept') p.nat = true;
    if (path === 'dst' && v !== 'internet') p.nat = false;                       // NAT only towards the internet
  }
  function bindPolicies() {
    $('#polfilter').addEventListener('click', e => { const b = e.target.closest('[data-pf2]'); if (!b) return; polFilter = b.dataset.pf2; renderPolicies(); });
    $('#briefFound').addEventListener('click', e => {
      const b = e.target.closest('[data-clf]'); if (!b) return; const w = b.closest('.checklist'); w.dataset.f = b.dataset.clf;
      w.querySelectorAll('[data-clf]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    });
    const box = $('#pollist'), pop = $('#cardbody');
    // Every edit is tidied: duplicates fold into the first matching policy, an allow hidden under a block moves above it (Bob's Harbourline review).
    const edit = fn => { const list = materialize(); fn(list); const t = Policy.tidy(cur().pol.list, result.allocations); cur().pol.list = t.list; touch(); return t; };
    const tidyNote = t => (t && t.merged ? ' Merged with a matching policy (no duplicates).' : '') + (t && t.moved ? ' Moved above the block that would hide it.' : '');
    const rerender = () => { renderPolicies(); renderSummaries(); };
    const onPolChange = e => {
      const t = e.target; if (t.dataset && t.dataset.done !== undefined) return; if (!polDraft || !t.closest('.popol')) return;
      const p = polDraft, wasAuto = !p.name || p.name === polAutoName(p), kept = p.name;
      if (t.dataset.pf) { if (t.dataset.pf === 'name') return; setPath(p, t.dataset.pf, t.type === 'checkbox' ? t.checked : t.value); if (!wasAuto) p.name = kept; }
      else if (t.dataset.wpreset !== undefined) { if (t.value !== 'custom') Policy.setWebPreset(p, t.value, cur().intake.industry); }
      else if (t.dataset.wg) Policy.setWebGroup(p, t.dataset.wg, t.value);
      else if (t.dataset.pcat) {
        const k = t.dataset.pcat, o = k === 'web' ? (p.web = p.web || { mode: '', sites: '', cats: [] }) : (p.app = p.app || { mode: '', cats: [] });
        const id = Number(t.value); o.cats = (o.cats || []).map(Number).filter(x => x !== id); if (t.checked) o.cats.push(id);
      } else return;
      renderPolPop();
    };
    pop.addEventListener('change', e => { if (e.target.type !== 'checkbox') onPolChange(e); });
    pop.addEventListener('input', e => { if (e.target.type === 'checkbox') onPolChange(e); });
    pop.addEventListener('click', e => {
      const b = e.target.closest('[data-pseg]'); if (!b || !polDraft) return;
      const p = polDraft, kept = p.name, wasAuto = !p.name || p.name === polAutoName(p);
      setPath(p, b.dataset.pseg, b.dataset.v); if (!wasAuto) p.name = kept; renderPolPop();
    });
    pop.addEventListener('input', e => {
      const t = e.target; if (!polDraft || !t.dataset || (t.dataset.pf !== 'web.sites' && t.dataset.pf !== 'name' && t.dataset.pf !== 'comments')) return;
      if (t.dataset.pf === 'name') polDraft.name = t.value.trim(); else if (t.dataset.pf === 'comments') polDraft.comments = t.value; else setPath(polDraft, 'web.sites', t.value);
      polFoot();
      if (t.dataset.pf === 'name') $('#cardtitle').textContent = polNew ? 'New policy' : `${polOpen + 1}. ${Policy.policyName(polDraft)}`;
    });
    pop.addEventListener('click', e => {
      const c = e.target.closest('[data-psvc]');
      if (c && polDraft) {
        const v = c.dataset.psvc; let cur2 = polSvcs(polDraft).filter(x => x !== 'ALL');
        if (v === 'ALL') cur2 = []; else cur2 = cur2.indexOf(v) >= 0 ? cur2.filter(x => x !== v) : cur2.concat(v);
        const order = SVC_CHIPS.concat(cur2.filter(x => SVC_CHIPS.indexOf(x) < 0));
        polDraft.service = cur2.length ? order.filter(x => cur2.indexOf(x) >= 0).join(',') : 'ALL';
        renderPolPop(); return;
      }
      if (e.target.closest('[data-pcancel]')) { closeCard(); return; }
      if (e.target.closest('[data-psave]') && polDraft) {
        const d = polDraft, i = polOpen, isNew = polNew; polDraft = null;
        const t = edit(list => { if (isNew) list.push(d); else list[i] = d; });
        closeCard(); rerender(); toast((isNew ? 'Policy added.' : 'Policy saved.') + tidyNote(t)); return;
      }
    });
    pop.addEventListener('click', e => {
      const b = e.target.closest('[data-pact]'); if (!b) return;
      const i = polOpen, a = b.dataset.pact; let j = i;
      if (a === 'del' && !b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Delete?'; b.classList.add('danger'); setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = '\u00d7'; b.classList.remove('danger'); } }, 3000); return; }
      edit(list => {
        if (a === 'del') list.splice(i, 1);
        else { j = a === 'up' ? i - 1 : i + 1; if (j >= 0 && j < list.length) { const x = list[i]; list[i] = list[j]; list[j] = x; } else j = i; }
      });
      if (a === 'del') { polDraft = null; rerender(); closeCard(); toast('Policy deleted'); return; }
      polOpen = j; rerender();
    });
    const delPol = i => { edit(list => { list.splice(i, 1); }); renderPolicies(); renderSummaries(); toast('Policy deleted'); };
    let justDragged = false;
    box.addEventListener('click', e => {
      if (justDragged) return;
      const t = e.target, tile = t.closest('[data-pol]'); if (!tile) return;
      const i = Number(tile.dataset.pol);
      if (t.closest('[data-phandle]') || t.closest('.donelab')) return;
      if (t.closest('[data-pdel]')) { tile.querySelector('.pconf').hidden = false; tile.querySelector('[data-pdelno]').focus(); return; }
      if (t.closest('[data-pdelno]')) { tile.querySelector('.pconf').hidden = true; return; }
      if (t.closest('[data-pdelgo]')) { delPol(i); return; }
      if (t.closest('.pconf')) return;
      openPol(i, tile);
    });
    box.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.pol !== undefined) { e.preventDefault(); openPol(Number(e.target.dataset.pol), e.target); } });
    // Drag to reorder with live feedback: the picked-up plank follows the pointer; the planks it passes slide up or down to open a gap where it will land (numbers stay put); letting go snaps it into the gap.
    let drag = null;
    const scrollParent = el => { for (let n = el.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n; } return null; };
    const clearDrag = () => { if (!drag) return; clearInterval(drag.timer); drag.snks.forEach(x => { x.style.transform = ''; x.classList.remove('dragging', 'shifted'); }); box.classList.remove('dragmode'); drag = null; };
    box.addEventListener('pointerdown', e => {
      const h = e.target.closest('[data-phandle]'); if (!h || polFilter !== 'all' || (e.pointerType === 'mouse' && e.button !== 0) || drag) return;
      const tile = h.closest('[data-pol]'), snks = Array.from(box.querySelectorAll('.snk'));
      drag = { i: Number(tile.dataset.pol), id: e.pointerId, snks, x0: e.clientX, y0: e.clientY, on: false, to: Number(tile.dataset.pol), last: e };
      drag.snk = snks[drag.i]; drag.n = snks.length - 1;           // the last plank is Implicit deny: it never moves or takes a slot
      try { h.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ }
      e.preventDefault();
    });
    const slotsAt = () => { const top = box.getBoundingClientRect().top; return drag.snks.map(x => { const r = x.getBoundingClientRect(); return { top: r.top - top, mid: r.top - top + r.height / 2 }; }); };
    const dragAt = e => {
      const top = box.getBoundingClientRect().top, dy = e.clientY - drag.y0 - (top - drag.box0), dx = e.clientX - drag.x0, S = drag.slots, f = drag.i;
      drag.snk.style.transform = `translate(${dx}px, ${dy}px)`;
      const mid = S[f].mid + dy; let t = 0;
      for (let k = 1; k < drag.n; k++) if (Math.abs(S[k].mid - mid) < Math.abs(S[t].mid - mid)) t = k;
      drag.to = t;
      drag.snks.forEach((x, k) => {
        if (k === f || k >= drag.n) return;
        const j = t > f && k > f && k <= t ? k - 1 : t < f && k >= t && k < f ? k + 1 : k;   // the slot this plank slides into
        x.style.transform = j === k ? '' : `translateY(${S[j].top - S[k].top}px)`;
      });
    };
    const tick = () => {
      if (!drag || !drag.on) return;
      const e = drag.last, r = drag.sp ? drag.sp.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const d = e.clientY < r.top + 60 ? -12 : e.clientY > r.bottom - 60 ? 12 : 0;
      if (d) { if (drag.sp) drag.sp.scrollTop += d; else window.scrollBy(0, d); dragAt(e); }
    };
    box.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.last = e;
      if (!drag.on) {
        if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
        drag.on = true; drag.slots = slotsAt(); drag.box0 = box.getBoundingClientRect().top; drag.sp = scrollParent(box);
        drag.snks.forEach((x, k) => x.classList.toggle('shifted', k !== drag.i)); drag.snk.classList.add('dragging'); box.classList.add('dragmode');
        drag.timer = setInterval(tick, 30);
      }
      dragAt(e);
    });
    box.addEventListener('pointerup', e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.on) { clearDrag(); return; }
      const from = drag.i, to = drag.to, d = drag, S = d.slots;
      justDragged = true; setTimeout(() => { justDragged = false; }, 0);
      clearInterval(d.timer); d.snk.classList.add('shifted'); d.snk.classList.remove('dragging');     // glide into the gap, then commit
      const top = box.getBoundingClientRect().top;
      d.snk.style.transform = `translateY(${S[to].top - S[from].top - (top - d.box0)}px)`;
      drag = null;
      setTimeout(() => {
        d.snks.forEach(x => { x.style.transform = ''; x.classList.remove('shifted'); }); box.classList.remove('dragmode');
        if (to !== from) { const t = edit(list => { const x = list.splice(from, 1)[0]; list.splice(to, 0, x); }); renderPolicies(); renderSummaries(); toast(t.moved ? 'An allow cannot sit under a block that hides it, so it stays above.' : `Moved to ${to + 1}`); }
      }, 170);
    });
    box.addEventListener('pointercancel', clearDrag);
    // Library cards: before the first edit this only records the switch (the list keeps following the plan); after it, the card's rules are added or removed.
    $('#cardlist').addEventListener('change', e => {
      const t = e.target; if (!t.dataset.card || !result.ok) return;
      const c = cur();
      if (c.pol && c.pol.edited) c.pol.list = Policy.setCardInList(c.pol.list, t.dataset.card, t.checked, result.allocations, Policy.cardCtx(project(), result.allocations));
      else { c.pol = c.pol || { edited: false, list: [] }; c.pol.toggles = c.pol.toggles || {}; c.pol.toggles[t.dataset.card] = t.checked; }
      touch(); renderPolicies(); renderSummaries();
    });
    $('#btnNewPol').addEventListener('click', e => openAddPol(e.currentTarget));
    $('#btnResetPol').addEventListener('click', () => { cur().pol = { edited: false, list: [], toggles: {} }; touch(); renderPolicies(); renderSummaries(); toast('Back to the default policies for this plan'); });
    pop.addEventListener('input', e => { if (e.target.id === 'tagline') { cur().tagline = e.target.value; touch(); } });
    pop.addEventListener('click', e => {
      const b = e.target.closest('[data-padd]'); if (!b || !result.ok) return;
      if (b.dataset.padd === 'blank') { openPol(0, null, true); return; }
      const txt = $('#tagline').value.trim(); cur().tagline = txt; touch();
      if (!txt) { polMsg('Type a sentence first, or add a blank policy.', true); return; }
      const parsed = Policy.parse(txt, result.allocations);
      const bad = parsed.unparsed.map(u => `"${u.text}" (${u.why})`).join('; ');
      if (!parsed.policies.length) { polMsg(`I didn't understand that${bad ? ': ' + bad : ''}. Networks in this plan: ${Policy.policyNets(result.allocations).join(', ')}. Or add a blank policy and use the dropdowns.`, true); return; }
      edit(list => { cur().pol.list = Policy.apply(list, parsed); });
      renderPolicies(); renderSummaries(); closeCard();
      toast(`Added ${parsed.policies.length} polic${parsed.policies.length === 1 ? 'y' : 'ies'} at the top. Check them.${bad ? ' Not understood: ' + bad + '.' : ''}`);
    });
    let rz = 0; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(renderSnake, 120); });
  }

  // ---------- remote access ----------
  function renderRemote() {
    const p = project(), r = Remote.norm(p), on = r.on && result && result.ok;
    $('#remoteoff').hidden = !!on; $('#remoteon').hidden = !on;
    if (!on) return;
    const pool = Remote.plan(result, p);
    $('#vpnpool').innerHTML = !pool.ok ? `<p class="hint warnbox">${esc(pool.error)}</p>` :
      `<dl class="nf extra"><div><dt>VPN address pool</dt><dd class="mono">${esc(pool.cidr)}</dd></div>
        <div><dt>Usable range</dt><dd class="mono">${ipHtml(pool.first)} - ${ipHtml(pool.last)}</dd></div>
        <div><dt>Netmask</dt><dd class="mono">${ipHtml(pool.netmask)} /${esc(String(pool.cidr).split('/')[1])}</dd></div>
        <div><dt>Sized for</dt><dd class="mono">${pool.staff} staff + ${pool.growth}% buffer = ${pool.need} (pool holds ${pool.usable.toLocaleString()})</dd></div>
        <div><dt>Placement</dt><dd class="mono">${pool.where === 'inside' ? 'inside the office block, outside every network' : 'separate block (the office block is full)'}</dd></div></dl>` +
      pool.notes.map(n => `<p class="hint">${esc(n)}</p>`).join('');
    const sel = new Set(Remote.reachList(result, p).map(a => a.name));
    $('#reachlist').innerHTML = Remote.reachable(result).map(a => `<label class="check"><input type="checkbox" data-reach="${esc(a.name)}"${sel.has(a.name) ? ' checked' : ''}> ${esc(a.name)} <span class="dim mono">${esc(a.cidr)}</span></label>`).join('') || '<p class="hint">No internal networks.</p>';
    $('#homelist').textContent = Remote.HOME_RANGES.join('  ');
    $('#fortinote2').textContent = Fmt.FORTI_NOTE + ' ' + Policy.NOTE;
    $('#pre-remote').textContent = text('remote') || ''; $('#notes-remote').textContent = notes('remote');
  }
  // ---------- suggested static routes ----------
  const routeLine = r => `${r.cidr}${r.blackhole ? ' blackhole' : r.sdwan ? ' via SD-WAN zone ' + r.device + ' (member gateways)' : ' via ' + (r.gateway || '(enter gateway)') + ' on ' + r.device} · distance ${r.distance}`;
  function renderRoutes() {
    const box = $('#routesbox'); if (!box) return;
    if (!result || !result.ok) { box.hidden = true; return; }
    box.hidden = false;
    const p = project(), rs = Routes.suggest(result, p), c = cur().routes || {}, dual = !!p.intake.dualWan;
    const gw = (key, label, ph) => `<label class="fld">${label}<input data-rgw="${key}" inputmode="decimal" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${ph || 'e.g. 203.0.113.1'}" value="${esc(c[key] || '')}"></label>`;
    const gwBox = $('#routegw'), wans = Routes.wanIfs(p), fp = wans.join(',');
    // WAN address: empty = DHCP from the ISP (the usual case); a static ISP address also needs its gateway.
    const pair = (w, n) => gw('ip' + n, `${w} ISP address (empty = DHCP)`, 'e.g. 203.0.113.10/29') + gw('gw' + n, `${w} ISP gateway`);
    if (gwBox.dataset.fp !== fp) { gwBox.dataset.fp = fp; gwBox.innerHTML = wans.map((w, i) => pair(w, i + 1)).join(''); }
    $('#routelist').innerHTML = rs.map(r => `<label class="check route"><input type="checkbox" data-route="${r.id}"${r.on ? ' checked' : ''}> <span><b>${esc(r.title)}</b> <span class="dim mono">${esc(routeLine(r))}</span><span class="exp routewhy">${esc(r.reason)}</span></span></label>`).join('');
    $('#pre-routes').textContent = text('routes'); $('#notes-routes').textContent = notes('routes');
  }
  function bindRoutes() {
    $('#routelist').addEventListener('input', e => {
      const t = e.target; if (!t.dataset.route) return;
      const c = cur(); c.routes = c.routes || {}; c.routes.sel = c.routes.sel || {}; c.routes.sel[t.dataset.route] = t.checked; touch(); renderRoutes();
    });
    // Typing a gateway must not rebuild the inputs (focus would be lost): only the text beside each route and the CLI are refreshed.
    $('#routegw').addEventListener('input', e => {
      const t = e.target; if (!t.dataset.rgw) return;
      const c = cur(); c.routes = c.routes || {}; c.routes[t.dataset.rgw] = t.value.trim(); touch();
      const rs = Routes.suggest(result, project());
      $$('#routelist label.route').forEach((l, i) => { if (rs[i]) { l.querySelector('.mono').textContent = routeLine(rs[i]); l.querySelector('input').checked = rs[i].on; } });
      $('#pre-routes').textContent = text('routes'); $('#notes-routes').textContent = notes('routes');
    });
  }
  function bindRemote() {
    $('#reachlist').addEventListener('change', e => {
      const t = e.target; if (!t.dataset.reach) return;
      const it = cur().intake; it.remote = it.remote || { on: true, count: '', reach: null };
      if (!it.remote.reach) { const defaults = Remote.reachList(result, project()); it.remote.reach = {}; defaults.forEach(a => { it.remote.reach[a.name] = true; }); }
      it.remote.reach[t.dataset.reach] = t.checked;
      touch(); recalc();
    });
  }
  // Tabs at the top of the results: exactly one section is shown at a time.
  function setOpen(name, scroll) {
    if (SECTIONS.indexOf(name) < 0) name = 'plan';
    openSec = name; $('#right').setAttribute('data-tab', name);
    SECTIONS.forEach(s => {
      const on = s === name;
      $('#sec-' + s).classList.toggle('open', on);
      $('#body-' + s).hidden = !on;
    });
    $$('.rtabs button').forEach(b => { const on = b.dataset.tab === name; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    renderSection(name);
    renderStepStrip();
    if (result) renderWarn();
    if (scroll) jump();
  }
  // Step strip (Brief > Prepare > Plan > Policies > Export): ticks are saved with the job (c.seen), set when the user visits a step.
  function markSeen(name) { const c = cur(); if (!c || !Home.STEPS.some(s => s.id === name)) return; c.seen = c.seen || {}; if (!c.seen[name]) { c.seen[name] = 1; save(); } }
  function renderStepStrip() {
    const c = cur(), box = $('#steps'); if (!c || !box) return;
    box.innerHTML = '<ol>' + Home.STEPS.map((s, i) => { const d = Home.stepDone(c, s.id), on = s.id === openSec; return `<li><button type="button" data-step="${s.id}" class="${on ? 'on ' : ''}${d ? 'done' : ''}"${on ? ' aria-current="step"' : ''}><span class="n" aria-hidden="true">${d ? '\u2713' : i + 1}</span>${s.label}<span class="sr">${d ? ' (done)' : ''}</span></button></li>`; }).join('') + '</ol>';
  }
  function bindSteps() {
    $('#steps').addEventListener('click', e => {
      const b = e.target.closest('[data-step]'); if (!b) return;
      if (b.dataset.step === 'brief') { setSideCollapsed(false); const n = $('#i-name'); n.scrollIntoView({ block: 'center' }); n.focus(); return; }
      markSeen(b.dataset.step); setOpen(b.dataset.step, true);
    });
    SECTIONS.forEach(s => {
      const nx = Home.nextTab(s); if (!nx || (nx === 'lab' && window.matchMedia('(min-width:1100px)').matches)) return;
      const label = ($('.rtabs [data-tab="' + nx + '"]') || {}).textContent || nx;
      const row = document.createElement('div'); row.className = 'nextrow noprint';
      row.innerHTML = `<button type="button" class="btn primary" data-next="${nx}">Next: ${esc(label)} \u2192</button>`;
      $('#body-' + s).appendChild(row);
    });
    $('#right').addEventListener('click', e => { const b = e.target.closest('[data-next]'); if (!b) return; markSeen(openSec); setOpen(b.dataset.next, true); });
    $('#remoteTurnOn').addEventListener('click', () => {
      const cb = $('#rem-on'); setSideCollapsed(false);
      if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event('input', { bubbles: true })); }
      toast('Remote access on. Enter how many remote staff.', 3000);
    });
  }
  // Bring the tab bar into view (top of the results).
  function jump() {
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (isPhone()) window.scrollTo({ top: Math.max(0, $('.rtabs').getBoundingClientRect().top + window.scrollY - 60), behavior });
    else $('#right').scrollTo({ top: 0, behavior });
  }
  function bindAccordion() {
    $$('.rtabs button').forEach(b => b.addEventListener('click', () => { markSeen(b.dataset.tab); setOpen(b.dataset.tab, false); }));
    $('#fitUsed').addEventListener('change', renderMap);
    const cardsBox = $('#cards');
    $('#folders').addEventListener('click', e => { const f = e.target.closest('.folder'); if (f) { grpSel = f.dataset.grp; renderCards(); const n = $('#folders').querySelector(`[data-grp="${grpSel}"]`); if (n) n.focus(); } });
    cardsBox.addEventListener('click', e => { if (e.target.closest('.donelab')) return; const c = e.target.closest('.ncard'); if (c) openCard(c.dataset.name, c); });
    cardsBox.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('ncard')) { e.preventDefault(); openCard(e.target.dataset.name, e.target); } });
    $('#cardclose').addEventListener('click', closeCard);
    $('#carddlg').addEventListener('close', () => { polDraft = null; polNew = false; });
    // Per-network DHCP DNS (optional): saved on input, the CLI/guide rows refresh on change.
    const dnsSave = () => { const c = cur(), name = $('#cardtitle').textContent; c.dhcpDns = c.dhcpDns || {}; const d = c.dhcpDns[name] = c.dhcpDns[name] || {}; $('#cardbody').querySelectorAll('[data-dns]').forEach(i => { d[i.dataset.dns] = i.value.trim(); }); touch(); };
    $('#cardbody').addEventListener('input', e => { if (e.target.dataset && e.target.dataset.dns) { dnsSave(); renderExport(); } });
    $('#cardbody').addEventListener('change', e => {
      if (e.target.dataset && e.target.dataset.portpick !== undefined) {
        const c = cur(), name = $('#cardtitle').textContent; c.portMap = c.portMap || {};
        if (e.target.value) { Object.keys(c.portMap).forEach(k => { if (c.portMap[k] === e.target.value) delete c.portMap[k]; }); c.portMap[name] = e.target.value; } else delete c.portMap[name];
        touch(); recalc();
        const i = result.allocations.findIndex(a => a.name === name), g = guideFor(name), fg = $('#cardbody').querySelector('.fg');
        if (i >= 0) $('#cardbody').querySelector('.portbox').outerHTML = portBox(result.allocations[i]);
        if (g && fg) fg.outerHTML = guidePanel(g, name, 'Set it up on the FortiGate');
        return;
      }
      if (!(e.target.dataset && e.target.dataset.dns)) return;
      const name = $('#cardtitle').textContent, g = guideFor(name), fg = $('#cardbody').querySelector('.fg');
      if (g && fg) fg.outerHTML = guidePanel(g, name, 'Set it up on the FortiGate');
    });
    $('#carddlg').addEventListener('click', e => {
      if (e.target === $('#carddlg')) { if ($('#carddlg').dataset.kind === 'pol' && polDirty()) { toast('Unsaved changes: Save or Cancel'); return; } closeCard(); return; }                    // backdrop click (Esc is native)
      const b = e.target.closest('[data-opencli]'); if (!b) return;
      const g = guideFor(b.dataset.opencli); if (!g) return;
      const d = $('#clidlg');
      $('#clititle').textContent = 'FortiOS CLI: ' + (g.alias || 'Remote staff VPN');
      $('#clitext').value = Fmt.cliForPaste(g.cli); const bk = Contract.blockers(cur().brief); $('#clinotes').textContent = (bk.length ? `WARNING: brief conflict not settled (${bk.map(o => o.label).join(', ')}). Check with the client before using this CLI.\n\n` : '') + Brief.incompleteNote(cur().brief) + (g.cliNotes || ''); if (bk.length) $('#clinotes').parentNode.open = true; d.returnFocusTo = b;
      if (d.showModal) d.showModal(); else d.setAttribute('open', '');
      $('#clitext').focus(); $('#clitext').select();
    });
    const dlg = $('#clidlg'), closeDlg = () => { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); if (dlg.returnFocusTo) dlg.returnFocusTo.focus(); };
    $('#cliclose').addEventListener('click', closeDlg);
    dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(); });   // backdrop click (Esc is native)
    $('#clips').addEventListener('click', () => { downloadText('subnetpal-type-in.ps1', Fmt.cliTyper($('#clitext').value)); toast('Downloaded. In PowerShell: run it, then click the console within 8 seconds.'); });
    $('#clidl').addEventListener('click', () => downloadText('subnetpal-' + ($('#clititle').textContent.replace(/^FortiOS CLI: /, '').replace(/[^A-Za-z0-9]+/g, '-') || 'cli') + '.txt', Fmt.cliForPaste($('#clitext').value)));
    $('#clilab').addEventListener('click', () => sendToLab($('#clitext').value));
    $('#clicopy').addEventListener('click', async () => toast((await copy(Fmt.cliForPaste($('#clitext').value))) ? 'Copied the FortiOS CLI' : 'Copy was blocked. Select the text and copy it.'));
  }

  function recalc() {
    if (!cur()) return;
    result = Calc.plan(project());
    Calc6.annotate(result, cur().v6).forEach(w => result.warnings.push(w));
    $('#i-parent').placeholder = cur().parentAuto === false ? 'auto' : `auto (${cur().parent || 'none free'})`;
    renderV6Msg(); renderWarn(); renderSummaries();
    if (openSec) renderSection(openSec);
    renderStepStrip();
    save();
  }

  // ---------- offline / service worker ----------
  function netState() {
    const pill = $('#netpill'), sw = pill.dataset.sw === '1';
    if (!navigator.onLine) { pill.textContent = 'Offline' + (sw ? ' · works' : ''); pill.className = 'pill off'; }
    else if (sw) { pill.textContent = 'Offline ready'; pill.className = 'pill ok'; }
    else { pill.textContent = 'Online'; pill.className = 'pill'; }
  }
  // Install as a PC app (Edge/Chrome): the browser fires beforeinstallprompt when the app is installable.
  function bindInstall() {
    const btn = $('#btnInstall'); let ask = null;
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; btn.hidden = false; });
    window.addEventListener('appinstalled', () => { ask = null; btn.hidden = true; toast('Installed. Open SubnetPal from the Start menu or desktop.'); });
    btn.addEventListener('click', async () => {
      if (!ask) { btn.hidden = true; return; }
      ask.prompt(); try { await ask.userChoice; } catch (e) { /* dismissed */ }
      ask = null; btn.hidden = true;
    });
  }
  function registerSW() {
    const pill = $('#netpill');
    window.addEventListener('online', netState); window.addEventListener('offline', netState);
    netState();
    if (!('serviceWorker' in navigator)) { pill.textContent = 'No offline support'; return; }
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { pill.dataset.sw = '1'; netState(); })
      .catch(() => { pill.textContent = 'Offline unavailable'; });
  }

  // ---------- init ----------
  load();
  buildReqs();
  bindTheme(); bindSide(); bindClients(); bindIntake(); bindContract(); bindTopo(); bindOutputs(); bindAccordion(); bindPolicies(); bindRemote(); bindRoutes(); bindPrep(); bindCopyIps(); bindDone(); bindExp(); bindSteps(); bindHome(); bindBriefQ(); bindBackup();
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
  function ensureClient() {
    if (cur()) return;
    const left = Object.values(store.clients).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    if (left.length) store.current = left[0].id; else { const c = Intake.newClient('New client'); c.updated = Date.now(); store.clients[c.id] = c; store.current = c.id; }
  }
  ensureClient();
  (function first() {
    const c = cur(); Intake.migrate(c); Intake.applyIntake(c);
    renderClientSel(); renderIntake(); recalc(); paintBriefBtn();
    initSide();
  }());
  setOpen('plan', false);
  registerSW(); bindInstall(); bindSplit();
  showHome(true);
  const legacy = { clients: 'plan', intake: 'plan', plan: 'plan', map: 'diagram', outputs: 'export' };
  window.SubnetPal = {
    get state() { return store; }, get result() { return result; }, recalc, setOpen,
    show: v => { if (SECTIONS.indexOf(v) >= 0) setOpen(v, true); else if (legacy[v]) setOpen(legacy[v], true); },
  };
}());
