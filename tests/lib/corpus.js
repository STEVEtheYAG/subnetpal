// Full SubnetPal builds for the Bob corpus (e2e/bobcorpus.e2e.js). Each one is what a user pastes
// into the Lab: the main snippet, then the remote access snippet when remote staff are on, with the
// placeholders filled in as the snippet notes ask (user group created, pre-shared key replaced).
(function (root) {
  'use strict';
  // The only findings a good build may leave: steps SubnetPal tells the user to do by hand.
  const HAND = [/\bMFA\b|two-factor/i, /super_admin/i, /default "?admin"? (account|user)|built-in "?admin/i, /host ?name/i];

  // With no Management network SubnetPal leaves Staff able to log in, on purpose (so nobody is
  // locked out), and Bob is right to say so. Allowed on those builds only.
  const NO_MGMT = [/^Admin "admin" has no trusted hosts$/, /^Admin GUI\/SSH open on "Staff_LAN_V20"$/];
  const unexpected = (name, findings) => findings.filter(f => !HAND.concat(/^no management VLAN/.test(name) ? NO_MGMT : []).some(re => re.test(f.title)));

  function builds(I, C, C6, F) {
    const demo = (key, edit) => () => { const c = I.demoClient(key); if (edit) edit(c); return c; };
    const own = (name, answers, edit) => () => {
      const c = I.newClient(name);
      Object.assign(c.intake.counts, answers.counts); Object.assign(c.intake.req, answers.req || {});
      if (answers.others) c.intake.others = answers.others;
      Object.assign(c.intake, answers.site || {});
      if (answers.remote) c.intake.remote = { on: true, count: answers.remote, reach: null };
      I.applyIntake(c); if (edit) edit(c); return c;
    };
    const wan1 = { ip1: '203.0.113.2/30', gw1: '203.0.113.1' };
    const wan2 = Object.assign({ ip2: '198.51.100.2/30', gw2: '198.51.100.1' }, wan1);
    const small = { counts: { staff: 5 } };
    const large = {
      counts: { staff: 400, servers: 20, guest: 200, voice: 300, cameras: 60, printers: 20, iot: 80, pos: 12, dmz: 6, wifi: 500 },
      req: { servers: true, guest: true, voice: true, cameras: true, printers: true, iot: true, pos: true, dmz: true },
      others: [{ name: 'Door entry', count: 15 }, { name: 'Signage', count: 8 }],
      site: { industry: 'office', serversWhere: 'onprem', wifi: 'fortiap', voip: 'onprem', dualWan: true, siteVpn: true }, remote: 60,
    };
    return [
      ['accountancy demo (single WAN, remote VPN)', demo('accountancy')],
      ['clinic demo (dual WAN, site VPN)', demo('clinic')],
      ['small, single WAN, DHCP from ISP', own('Small Office', small)],
      ['small, single WAN, static ISP address', own('Static Office', small, c => { c.routes = wan1; })],
      ['dual WAN SD-WAN, static members', demo('clinic', c => { c.routes = wan2; })],
      ['IPv4 only', demo('accountancy', c => { c.v6 = { enabled: false, prefix: '' }; })],
      ['IPv4 only, dual WAN', demo('clinic', c => { c.v6 = { enabled: false, prefix: '' }; })],
      ['remote VPN over dual WAN', demo('clinic', c => { c.intake.remote = { on: true, count: 8, reach: null }; })],
      ['site VPN, single WAN', own('Branch', { counts: { staff: 12, servers: 2 }, req: { servers: true }, site: { siteVpn: true } })],
      ['no management VLAN', demo('accountancy', c => { c.networks = c.networks.filter(n => n.role !== 'Mgmt'); })],
      ['no management VLAN, dual WAN, small', own('No Mgmt', Object.assign({ site: { dualWan: true } }, small), c => { c.networks = c.networks.filter(n => n.role !== 'Mgmt'); })],
      ['large, everything on', own('Large Campus', large)],
      ['large, everything on, static dual WAN', own('Large Static', large, c => { c.routes = wan2; })],
    ].map(([name, make]) => {
      const c = make(); c.ifName = 'port5';
      const p = I.toProject(c), r = C.plan(p);
      C6.annotate(r, c.v6); // as the app does, so IPv6 builds carry IPv6
      let text = F.toFortiOSRaw(r, p, 'port5');
      const remote = c.intake.remote.on ? F.toRemoteFortiOSRaw(r, p, 'port5') : '';
      if (remote) text += '\nconfig user group\nedit "RemoteStaff"\nnext\nend\n' + remote.replace(/PSK_CHANGE_ME/g, 'Vq7-corpus-Lm29xT4');
      return { name, v6: !!r.v6, errors: r.errors || [], lines: text.split('\n').map(l => l.trim()).filter(l => l && l[0] !== '#') };
    });
  }

  // Runs in the Lab page: paste a build, then check what the Lab holds, as the Bob panel does.
  function paste(lines) {
    const cli = window.__fm.cli; cli.open && cli.open();
    const refused = [];
    lines.forEach(l => { const out = String(cli.run(l) || ''); if (/Command fail|\[SubnetPal Lab\]/.test(out) && !/^delete /.test(l) && l !== 'config system sdwan') refused.push(l + ' => ' + out.split('\n')[0]); });
    return { refused, findings: window.BobCheck.check(cli.full(), 'all').findings.map(f => ({ sev: f.sev, title: f.title, at: f.at })) };
  }

  const api = { HAND, builds, paste, unexpected };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Corpus = api;
})(typeof self !== 'undefined' ? self : this);
