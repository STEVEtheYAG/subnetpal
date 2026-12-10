/* The brief or contract behind each job, for the viewer popout. Memory only: nothing here is written to storage, so a reload forgets it. */
(function (root) {
  'use strict';
  function create(urls) {
    const docs = new Map();
    const drop = id => { const d = docs.get(id); if (d && d.url) urls.revokeObjectURL(d.url); docs.delete(id); };
    return {
      // kind is DocRead.kind() of the file's bytes, so only a real PDF is ever given a viewer URL.
      set(id, { file, kind, text }) {
        drop(id);
        const url = file && kind === 'pdf' ? urls.createObjectURL(file.slice(0, file.size, 'application/pdf')) : '';
        const d = { name: (file && file.name) || '', url, text: String(text || '') };
        if (d.url || d.text.trim()) docs.set(id, d);
      },
      get: id => docs.get(id) || null,
      drop
    };
  }
  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BriefView = api;
})(typeof self !== 'undefined' ? self : this);
