/* SubnetPal - storage session: saving that cannot fail silently, damaged data that is never overwritten, validated backup and restore.
   Pure logic over an injected storage object (localStorage in the app, a fake in tests). No DOM. window.Store / Node.
   Added 7 Dec 2026 (audit DATA-01, DATA-02). Browser storage is a cache, not a backup: the user keeps their own backup files. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Store = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KEY = 'subnetpal.v2';          // unchanged since v1 of the app: older stores keep loading as they are
  // Data schema version: independent of the app version and the service-worker cache version. It changes only when the SHAPE of stored data changes.
  // 1 = the original unversioned store (no schema field) and the first backup files. 2 = adds the schema field; every job is run through its own upgrade.
  const SCHEMA = 2;
  const MAX_BACKUP = 5 * 1024 * 1024;   // characters; a real backup of dozens of jobs is far smaller
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const ID_OK = /^[A-Za-z0-9_-]{1,40}$/;
  const BAD_KEYS = ['__proto__', 'constructor', 'prototype'];

  const hasBadKey = v => Array.isArray(v) ? v.some(hasBadKey) : isObj(v) ? Object.keys(v).some(k => BAD_KEYS.indexOf(k) >= 0 || hasBadKey(v[k])) : false;
  const newId = taken => { let id; do { id = Math.random().toString(36).slice(2, 9); } while (taken[id]); return id; };
  const errText = e => {
    const n = (e && e.name) || 'Error', m = (e && e.message) || '';
    return /quota/i.test(n + m) ? `Browser storage is full or blocked (${n}: ${m}).` : `The browser would not save (${n}: ${m}).`;
  };

  // The shape of one stored job. Everything is optional except the name, because older versions wrote fewer fields and Intake.migrate fills the rest.
  function clientErrors(c) {
    if (!isObj(c)) return ['is not a job'];
    const e = [];
    if (typeof c.name !== 'string') e.push('has no name');
    else if (c.name.length > 200) e.push('has a name over 200 characters');
    ['intake', 'pol', 'opts', 'done', 'v6', 'details', 'prep'].forEach(k => { if (c[k] !== undefined && !isObj(c[k])) e.push(`field "${k}" must be an object`); });
    if (c.networks !== undefined && !Array.isArray(c.networks)) e.push('field "networks" must be a list');
    ['site', 'tagline'].forEach(k => { if (c[k] !== undefined && typeof c[k] !== 'string') e.push(`field "${k}" must be text`); });
    return e;
  }
  const storeShapeOk = d => isObj(d) && isObj(d.clients) && Object.keys(d.clients).every(k => isObj(d.clients[k]));

  // Validates a backup file's text without touching anything. -> { ok, errors, clients }
  function parseBackup(text) {
    const fail = m => ({ ok: false, errors: [m], clients: null });
    if (typeof text !== 'string' || !text.trim()) return fail('The file is empty.');
    if (text.length > MAX_BACKUP) return fail('The file is larger than 5 MB, so it is not a SubnetPal backup.');
    let j; try { j = JSON.parse(text); } catch (e) { return fail('The file is not readable: it may be cut short or not a backup. Nothing was changed.'); }
    if (!isObj(j) || j.app !== 'subnetpal') return fail('This is not a SubnetPal backup file.');
    if (typeof j.schema !== 'number' || j.schema < 1) return fail('The backup has no format version.');
    if (j.schema > SCHEMA) return fail(`The backup is from a newer SubnetPal (format ${j.schema}); this copy reads format ${SCHEMA}. Update the app first.`);
    if (!isObj(j.clients)) return fail('The backup has no list of jobs.');
    if (hasBadKey(j.clients)) return fail('The backup contains reserved names and was refused.');
    const ids = Object.keys(j.clients), errors = [];
    if (!ids.length) return fail('The backup contains no jobs.');
    ids.forEach(id => {
      if (!ID_OK.test(id)) errors.push(`Job id "${String(id).slice(0, 20)}" is not valid.`);
      clientErrors(j.clients[id]).forEach(m => errors.push(`Job "${isObj(j.clients[id]) && typeof j.clients[id].name === 'string' ? j.clients[id].name.slice(0, 40) : id}" ${m}.`));
    });
    return errors.length ? { ok: false, errors, clients: null } : { ok: true, errors: [], clients: j.clients };
  }

  const BLOCKED = ['corrupt', 'future', 'migration-failed'];     // states in which nothing is ever written over the stored text

  // Steps from one schema to the next. Each takes a deep copy and returns the upgraded data; any throw aborts the whole upgrade.
  const STEPS = {
    1: (data, migrate) => { Object.keys(data.clients).forEach(id => { const c = data.clients[id]; data.clients[id] = migrate(c) || c; }); return data; },   // 1 -> 2: every job through its own upgrade
  };
  function upgrade(data, from, migrate) {
    try { let d = JSON.parse(JSON.stringify(data)); for (let v = from; v < SCHEMA; v++) d = STEPS[v](d, migrate); d.schema = SCHEMA; return { data: d }; }
    catch (e) { return { error: (e && e.message) || 'unknown error' }; }
  }

  function open(storage, deps) {
    const migrate = (deps && deps.migrate) || (c => c);
    const s = { KEY, state: 'empty', data: { current: null, clients: {} }, raw: null, lastError: '' };
    let raw = null;
    try { raw = storage.getItem(KEY); } catch (e) { s.state = 'unavailable'; s.lastError = errText(e); }

    if (s.state !== 'unavailable' && raw != null && raw !== '') {
      s.raw = raw;
      try {
        const d = JSON.parse(raw);
        if (d === null) s.state = 'empty';
        else if (storeShapeOk(d) && !hasBadKey(d.clients)) {
          const from = d.schema === undefined ? 1 : d.schema;
          if (!Number.isInteger(from) || from < 1) { s.state = 'corrupt'; }
          else if (from > SCHEMA) { s.state = 'future'; s.lastError = `The saved data was written by a newer SubnetPal (data format ${from}; this copy reads up to ${SCHEMA}). It has been left exactly as it was. Update the app, or start fresh (a copy is kept).`; }
          else {
            s.data = d; if (!d.clients[d.current]) d.current = null; s.state = 'ok';
            if (from < SCHEMA) {
              const up = upgrade(d, from, migrate);
              if (up.error) { s.data = { current: null, clients: {} }; s.state = 'migration-failed'; s.lastError = `Upgrading the saved data failed (${up.error}). It has been left exactly as it was.`; }
              else { s.data = up.data; s.migratedFrom = from; s.needsSave = true; }
            }
          }
        } else s.state = 'corrupt';
      } catch (e) { s.state = 'corrupt'; }
      if (s.state === 'corrupt') s.lastError = 'The saved data on this device is damaged. It has been left exactly as it was.';
    }

    // Writes the current data. Reads it back to confirm. Never throws; the result says what happened and lastError stays set until a save works.
    s.save = function () {
      if (BLOCKED.indexOf(s.state) >= 0) { s.lastError = s.state === 'corrupt' ? 'The saved data is damaged, so nothing was saved (the damaged copy is kept, not overwritten).' : s.state === 'future' ? 'The saved data is from a newer SubnetPal, so nothing was saved (it is kept, not overwritten).' : 'The saved data could not be upgraded, so nothing was saved (it is kept, not overwritten).'; return { ok: false, error: s.lastError }; }
      try {
        if (s.needsSave && s.raw != null) { const k = KEY + '.preupgrade.' + (s.migratedFrom || 1); if (storage.getItem(k) == null) { storage.setItem(k, s.raw); if (storage.getItem(k) !== s.raw) throw new Error('the pre-upgrade copy did not verify'); } }
        s.data.schema = SCHEMA;
        const text = JSON.stringify(s.data);
        storage.setItem(KEY, text);
        if (storage.getItem(KEY) !== text) throw new Error('the browser did not keep what was written');
        s.raw = text; s.lastError = ''; s.needsSave = false; if (s.state !== 'ok') s.state = 'ok';
        return { ok: true };
      } catch (e) { s.lastError = errText(e); return { ok: false, error: s.lastError }; }
    };

    // Keeps a copy of the damaged text under its own key, then lets the user begin again. Refuses if the copy cannot be stored.
    s.startFresh = function () {
      if (BLOCKED.indexOf(s.state) < 0) return { ok: true, copyKey: null };
      const copyKey = KEY + '.damaged.' + Date.now();
      try { storage.setItem(copyKey, s.raw == null ? '' : s.raw); if (storage.getItem(copyKey) !== (s.raw == null ? '' : s.raw)) throw new Error('copy did not verify'); }
      catch (e) { s.lastError = 'Could not keep a copy of the damaged data, so nothing was changed. ' + errText(e); return { ok: false, error: s.lastError }; }
      s.data.current = null; s.data.clients = {}; delete s.data.schema; s.state = 'ok'; s.lastError = ''; delete s.migratedFrom;
      return { ok: true, copyKey };
    };

    s.backup = function () {
      return JSON.stringify({ app: 'subnetpal', schema: SCHEMA, exported: new Date().toISOString(), clients: s.data.clients }, null, 1);
    };

    // Adds the backup's jobs next to the existing ones. Existing jobs are never replaced: a clashing id comes in as a copy. All-or-nothing.
    s.restoreBackup = function (text) {
      if (BLOCKED.indexOf(s.state) >= 0) return { ok: false, errors: ['Deal with the saved data first (download it, then start fresh).'] };
      const p = parseBackup(text); if (!p.ok) return { ok: false, errors: p.errors };
      const next = {}; Object.keys(s.data.clients).forEach(k => { next[k] = s.data.clients[k]; });
      let added = 0;
      try {
        Object.keys(p.clients).forEach(id => {
          const c = JSON.parse(JSON.stringify(p.clients[id]));
          let nid = id;
          if (next[nid]) { nid = newId(next); c.name = (c.name || 'Job') + ' (restored)'; }
          c.id = nid; next[nid] = migrate(c) || c; added++;
        });
      } catch (e) { return { ok: false, errors: ['The backup could not be read: ' + ((e && e.message) || 'unknown error') + ' Nothing was changed.'] }; }
      const keep = s.data.clients, was = s.state;
      s.data.clients = next;
      const r = s.save();
      if (!r.ok) { s.data.clients = keep; s.state = was; return { ok: false, errors: ['Could not save the restored jobs, so nothing was changed. ' + r.error] }; }
      return { ok: true, added, errors: [] };
    };
    if (s.needsSave) s.save();            // an upgrade is written straight away (after a verified copy of the old data)
    return s;
  }

  return { KEY, SCHEMA, open, parseBackup, clientErrors };
}));
