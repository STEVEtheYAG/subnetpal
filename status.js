/* SubnetPal - "Added to FortiGate" status (UX-01). Pure, no DOM. window.Status / Node.
   A tick is the user's own note, not proof. We store a fingerprint of the CLI the item generated when it was ticked,
   so a later change to the item or to anything it depends on shows as "Changed since added".
   Dependencies: a network's CLI covers its parent port, VLAN, address object and DHCP. A policy also covers the networks it
   names ("internal" = all of them) and the WAN setup when it touches the internet. The VPN covers the WAN setup. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./guide.js'), require('./format.js'), require('./policy.js'), require('./routes.js'));
  else root.Status = factory(root.Guide, root.Fmt, root.Policy, root.Routes);
}(typeof self !== 'undefined' ? self : this, function (Guide, Fmt, Policy, Routes) {
  'use strict';

  // FNV-1a over whitespace-normalised text. Not security, just change detection.
  function fp(text) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0') + ':' + s.length;
  }
  const keyNet = name => name === '__vpn' ? 'vpn' : 'n:' + name;
  const keyPol = p => 'p:' + Policy.policyName(p);

  function wanSig(project) {
    let routes = '';
    try { routes = Fmt.toRoutesFortiOS({ allocations: [] }, project); } catch (e) { routes = ''; }
    return 'WAN ' + Routes.wanIfs(project).join(',') + ' dual=' + !!(project.intake && project.intake.dualWan) + ' ' + routes + ' ' + JSON.stringify([project.routes || null, project.wanPort || null]);
  }

  // key -> fingerprint, for every network, the VPN and every policy as it is right now.
  function prints(result, project) {
    const out = {}, byName = {}, wan = wanSig(project), all = [];
    (result.allocations || []).forEach((a, i) => {
      let cli = '';
      try { cli = Guide.iface(result, project, i).cli || ''; } catch (e) { cli = JSON.stringify(a); }
      byName[a.name] = fp(cli); all.push(byName[a.name]);
      out[keyNet(a.name)] = byName[a.name];
    });
    try { out.vpn = fp((Guide.vpn(result, project) || {}).cli + wan); } catch (e) { out.vpn = fp(wan); }
    let list = [];
    try { list = Policy.effective(project, result.allocations) || []; } catch (e) { list = []; }
    list.forEach((p, i) => {
      if (!p) return;
      let cli = '';
      try { cli = Fmt.toPolicyFortiOS(result, Object.assign({}, project, { pol: { edited: true, list: [p], toggles: {} } }), project.ifName, { idOffset: i, only: true, total: list.length }); } catch (e) { cli = JSON.stringify(p); }
      const deps = [];
      [p.src, p.dst].forEach(n => {
        if (n === 'internal') all.forEach(x => deps.push(x));
        else if (n === 'internet') deps.push(wan);
        else if (byName[n]) deps.push(byName[n]);
      });
      // a policy that names a network by its position/ID keeps working; unnamed deps add nothing
      out[keyPol(p)] = fp(cli + '|' + deps.join('|'));
    });
    return out;
  }

  // The tick record. v:2 holds the fingerprint; a plain `true` is a tick from before this check existed.
  const mark = (print, now) => ({ v: 2, fp: print, at: now || Date.now() });
  // 'none' | 'added' (marked by the user, unchanged) | 'changed' | 'unverified' (legacy tick, never fingerprinted)
  function state(rec, print) {
    if (!rec) return 'none';
    if (rec === true || typeof rec !== 'object' || rec.v !== 2 || !rec.fp) return 'unverified';
    return rec.fp === print ? 'added' : 'changed';
  }
  const LABEL = {
    none: 'Not added',
    added: 'Marked as added (your note)',
    changed: 'Changed since added - re-apply',
    unverified: 'Ticked earlier - reconfirm'
  };
  const HINT = {
    none: 'Tick when you have added this to the FortiGate. SubnetPal cannot see the device.',
    added: 'You marked this as added. SubnetPal cannot check the real FortiGate.',
    changed: 'This item, or something it depends on, changed after you marked it. Re-apply it, then tick again.',
    unverified: 'Ticked before SubnetPal tracked changes. It may be out of date. Tick again to reconfirm.'
  };
  return { fp, prints, mark, state, keyNet, keyPol, LABEL, HINT };
}));
