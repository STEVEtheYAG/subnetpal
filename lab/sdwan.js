/* The Lab does not simulate SD-WAN. It keeps the pasted "config system sdwan" block as text, so
   show full-configuration, backups and Bob's checks can see the members. No DOM, no storage. */
(function (root) {
  'use strict';
  // inner: the lines between "config system sdwan" and its closing "end". Returns the indented block.
  function block(inner) {
    const out = ['config system sdwan'];
    let depth = 1;
    inner.map(l => String(l).trim()).filter(l => l && l[0] !== '#').forEach(l => {
      const cmd = l.split(/\s+/)[0];
      if (cmd === 'end' || cmd === 'next') depth--;
      out.push('    '.repeat(depth) + l);
      if (cmd === 'config' || cmd === 'edit') depth++;
    });
    out.push('end');
    return out.join('\n');
  }
  // The block inside a whole backup file, or undefined when it has none.
  function extract(text) {
    const lines = String(text || '').split(/\r?\n/).map(l => l.trim());
    const start = lines.indexOf('config system sdwan');
    if (start < 0) return;
    let depth = 1;
    for (let i = start + 1; i < lines.length; i++) {
      if (/^config\s/.test(lines[i])) depth++;
      else if (lines[i] === 'end' && --depth === 0) return block(lines.slice(start + 1, i));
    }
  }
  const api = { block, extract };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LabSdwan = api;
})(typeof self !== 'undefined' ? self : this);
