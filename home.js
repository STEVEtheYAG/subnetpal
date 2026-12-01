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
  const Home = { isDone, group, setDone };
  if (typeof module !== 'undefined' && module.exports) module.exports = Home; else root.Home = Home;
})(this);
