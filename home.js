/* SubnetPal Home: jobs are clients. A job is "current" until marked complete, then it sits under Past jobs.
   Pure helpers (no DOM) so they can be tested. */
(function (root) {
  'use strict';
  const isDone = c => !!c && c.status === 'done';
  const byUpdated = (a, b) => (b.updated || 0) - (a.updated || 0);
  // { current: [...], done: [...] }, newest first.
  function group(clients) {
    const list = Object.keys(clients || {}).map(k => clients[k]).filter(Boolean).sort(byUpdated);
    return { current: list.filter(c => !isDone(c)), done: list.filter(isDone) };
  }
  function setDone(c, done, now) {
    c.status = done ? 'done' : 'current'; c.updated = now || Date.now();
    if (done) c.completed = c.updated; else delete c.completed;
    return c;
  }
  // A job nobody has filled in yet (the placeholder every fresh install starts with).
  function isBlank(c) {
    if (!c) return true;
    const it = c.intake || {}, n = it.counts || {};
    const name = String(c.name || '').trim();
    return (name === '' || name === 'New client') && !String(c.site || '').trim() && !Number(n.staff) && !c.brief
      && !String((c.prep && c.prep.text) || '').trim() && !(it.remote && it.remote.on) && !it.dualWan && !it.siteVpn
      && !Object.keys(it.req || {}).some(k => it.req[k]) && !((it.others || []).length);
  }
  // Ids of untouched blank jobs that are safe to delete. If every job is blank, the newest one stays so Home is never empty.
  function blankIds(clients) {
    const ids = Object.keys(clients || {}).filter(k => clients[k] && isBlank(clients[k]));
    if (ids.length && ids.length === Object.keys(clients).length) {
      ids.sort((a, b) => (clients[b].updated || 0) - (clients[a].updated || 0)); ids.shift();
    }
    return ids;
  }
  const allBlank = clients => Object.keys(clients || {}).map(k => clients[k]).filter(Boolean).every(isBlank);
  // The results tabs in order, and the Next button target for each (none after the last).
  const TAB_ORDER = ['prepare', 'plan', 'diagram', 'policies', 'remote', 'export', 'lab'];
  const nextTab = name => { const i = TAB_ORDER.indexOf(name); return i >= 0 && i < TAB_ORDER.length - 1 ? TAB_ORDER[i + 1] : null; };
  // Step strip: Brief > Prepare > Plan > Policies > Export. Brief ticks once the intake has content; the others tick once visited (c.seen).
  const STEPS = [{ id: 'brief', label: 'Brief' }, { id: 'prepare', label: 'Prepare' }, { id: 'plan', label: 'Network Plan' }, { id: 'policies', label: 'Policies' }, { id: 'export', label: 'Export' }];
  function stepDone(c, id) { if (!c) return false; if (id === 'brief') return !isBlank(c); return !!(c.seen && c.seen[id]); }
  // KPI chip strip numbers: jobs, current, completed, and client questions still open on current jobs.
  function kpis(clients) {
    const g = group(clients);
    const open = g.current.reduce((n, c) => n + (c.brief && Array.isArray(c.brief.open) ? c.brief.open.length : 0), 0);
    return { jobs: g.current.length + g.done.length, current: g.current.length, done: g.done.length, open };
  }
  const Home = { kpis, isDone, group, setDone, isBlank, blankIds, allBlank, nextTab, TAB_ORDER, STEPS, stepDone };
  if (typeof module !== 'undefined' && module.exports) module.exports = Home; else root.Home = Home;
})(this);
