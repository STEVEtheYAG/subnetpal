/* SubnetPal - exporters (CSV, Markdown, text, FortiOS, client handover doc). Pure, no DOM. window.Fmt / Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./access.js'), require('./policy.js'), require('./remote.js'), require('./webcat.js'), require('./routes.js'));
  else root.Fmt = factory(root.Access, root.Policy, root.Remote, root.Webcat, root.Routes);
}(typeof self !== 'undefined' ? self : this, function (Access, Policy, Remote, Webcat, Routes) {
  'use strict';

  const FORTI_NOTE = 'Generated, untested. Verify against FortiOS 8.0 docs and the lab VM before applying. Starter policies are not production rules.';
  const WAN_IF = 'wan1';                                        // desktop-model default; with a port pool WAN is port1 (see Routes.wanIfs)
  const wanIf = project => Routes.wanIfs(project)[0];
  const FORTI_ROLE = { LAN: 'lan', Guest: 'lan', Mgmt: 'lan', DMZ: 'dmz', WAN: 'wan', Transit: 'undefined', Loopback: 'undefined', '': 'lan' };
  const EXP_LABEL = { none: 'None', soon: 'Soon', big: 'Big growth' };
  const COUNT_LABEL = { staff: 'staff', wired: 'wired devices', wifi: 'Wi-Fi devices', voice: 'phones', cameras: 'cameras', iot: 'IoT devices', servers: 'servers', guest: 'guest users', dmz: 'public servers (DMZ)', printers: 'printers', pos: 'card terminals' };
  const REQ_LABEL = { guest: 'Guest Wi-Fi separation', dmz: 'DMZ / public servers', voice: 'Voice VLAN', cameras: 'Cameras VLAN', iot: 'IoT VLAN', printers: 'Printers VLAN', pos: 'Card payments (POS) isolated' };

  const rng = (a, b) => (a && b ? `${a} - ${b}` : '');
  const usable = a => (a.prefix === 32 ? a.firstUsable : rng(a.firstUsable, a.lastUsable));
  // SEC-02 (7 Dec audit): a cell that starts with = + - @ tab or CR is run as a formula by Excel/Sheets, so it gets a leading apostrophe. Plain numbers are left alone.
  const csvCell = v => {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const mdCell = v => String(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- CSV / Markdown / text ----------
  function toCSV(result) {
    const head = ['Name', 'VLAN', 'Role', 'CIDR', 'Netmask', 'Wildcard', 'Network', 'Gateway', 'First usable', 'Last usable', 'Broadcast', 'Total addresses', 'Usable hosts', 'Static range', 'DHCP range'];
    if (result.v6) head.push('IPv6 subnet', 'IPv6 gateway');
    const lines = [head.map(csvCell).join(',')];
    result.allocations.forEach(a => lines.push([
      a.name, a.vlan, a.role, a.cidr, a.netmask, a.wildcard, a.network, a.gateway, a.firstUsable, a.lastUsable, a.broadcast,
      a.totalAddresses, a.usableHosts, rng(a.staticStart, a.staticEnd), rng(a.dhcpStart, a.dhcpEnd),
    ].concat(result.v6 ? [a.v6 ? a.v6.cidr : '', a.v6 ? a.v6.address : ''] : []).map(csvCell).join(',')));
    return lines.join('\n') + '\n';
  }

  function mdTable(head, rows) {
    return ['| ' + head.join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |']
      .concat(rows.map(r => '| ' + r.map(mdCell).join(' | ') + ' |')).join('\n') + '\n';
  }

  function toMarkdown(result, project) {
    const title = project && project.name ? `### IP plan: ${project.name}\n\nParent block: \`${result.parent.cidr}\`\n\n` : '';
    return title + mdTable(
      ['Name', 'VLAN', 'Role', 'CIDR', 'Netmask', 'Gateway', 'Usable range', 'Broadcast', 'Usable hosts', 'Static', 'DHCP'],
      result.allocations.map(a => [a.name, a.vlan, a.role, a.cidr, a.netmask, a.gateway, usable(a), a.broadcast, a.usableHosts, rng(a.staticStart, a.staticEnd), rng(a.dhcpStart, a.dhcpEnd)])
    );
  }

  function handoverRows(result) {
    return result.allocations.map(a => ({
      name: a.name, vlan: a.vlan === '' ? '' : String(a.vlan), role: a.role, subnet: a.cidr, mask: a.netmask,
      gateway: a.gateway || (a.prefix === 31 ? 'n/a (point-to-point)' : ''), usable: usable(a),
      static: rng(a.staticStart, a.staticEnd), dhcp: rng(a.dhcpStart, a.dhcpEnd),
      subnet6: a.v6 ? a.v6.cidr : '', gateway6: a.v6 ? a.v6.address : '',
    }));
  }
  const HANDOVER_HEAD = ['Network', 'VLAN', 'Role', 'Subnet', 'Subnet mask', 'Default gateway', 'Usable range', 'Static range', 'DHCP range'];
  const handoverCells = r => [r.name, r.vlan, r.role, r.subnet, r.mask, r.gateway, r.usable, r.static, r.dhcp];

  function toText(result, project) {
    const out = [];
    if (project && project.name) out.push(`IP plan: ${project.name}`);
    out.push(`Parent block: ${result.parent.cidr}`);
    if (result.v6) out.push(`IPv6 site prefix: ${result.v6.cidr} (${result.v6.kind})`);
    out.push('');
    result.allocations.forEach(a => {
      out.push(`${a.name}${a.vlan !== '' ? ` (VLAN ${a.vlan})` : ''}${a.role ? ` [${a.role}]` : ''}`);
      out.push(`  Network:   ${a.cidr}  (mask ${a.netmask}, wildcard ${a.wildcard})`);
      if (a.gateway) out.push(`  Gateway:   ${a.gateway}`);
      if (a.v6) out.push(`  IPv6:      ${a.v6.cidr}  (firewall address ${a.v6.address})`);
      out.push(`  Usable:    ${usable(a)}`);
      if (a.broadcast) out.push(`  Broadcast: ${a.broadcast}`);
      out.push(`  Addresses: ${a.totalAddresses} total, ${a.usableHosts} usable`);
      if (a.staticStart) out.push(`  Static:    ${rng(a.staticStart, a.staticEnd)}`);
      if (a.dhcpStart) out.push(`  DHCP:      ${rng(a.dhcpStart, a.dhcpEnd)}`);
      out.push('');
    });
    const s = result.summary;
    if (s) out.push(`Used ${s.used} of ${s.parentSize} addresses, ${s.free} free.` + (s.largestFree ? ` Largest free block: ${s.largestFree.cidr}.` : ''));
    result.gaps.forEach(g => out.push(`Free: ${g.cidrs.map(c => c.cidr).join(', ')} (${g.size} addresses)${g.between ? ' - gap between allocations' : ''}`));
    return out.join('\n') + '\n';
  }

  // ---------- FortiOS ----------
  // SEC-01 (7 Dec audit): user text must never change the shape of a CLI command. Control characters (a newline would start a new command, even inside a "#" note) become a space;
  // quotes, backslashes and "?" (help key when pasted into the console) are dropped from quoted values.
  const CTRL = /[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g;
  const clean = s => String(s == null ? '' : s).replace(CTRL, ' ');
  const q = s => '"' + clean(s).replace(/["\\?]/g, '') + '"';
  // Deep copy with every string cleaned. The CLI builders start from this, so no field (name, note, site, policy text...) can inject a line.
  const scrub = v => typeof v === 'string' ? clean(v) : Array.isArray(v) ? v.map(scrub) : v && typeof v === 'object' ? Object.keys(v).reduce((o, k) => { o[k] = scrub(v[k]); return o; }, {}) : v;
  const fname = s => String(s).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const sanitizeIf = s => String(s).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 15);

  // Port plan. With "ports available" set (project.portCount), every plain network gets a real port from the pool (port1..portN, name = project.portPrefix),
  // either the one picked on its card (project.portMap[name]) or the lowest free one. VLAN networks share one parent port: the explicit Parent port if given,
  // else the highest free port. Networks left without a port are listed in .short. With no count set, nothing changes: the placeholder is used.
  // VLAN interface name: <Network name>_V<id>, e.g. Management -> Management_V10. Letters/digits/underscore only, max 15 chars (FortiOS limit), unique.
  function vlanIf(a, used) {
    const suf = '_V' + a.vlan;
    let base = String(a.name).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, Math.max(0, 15 - suf.length)).replace(/_+$/, '');
    if (!base) base = 'vlan';
    let n = base + suf, k = 1;
    while (used.has(n)) { k++; const t = String(k); n = base.slice(0, Math.max(1, 15 - suf.length - t.length)) + t + suf; }
    used.add(n); return n;
  }
  const PH = 'PORT_CHANGE_ME';
  const phOf = ifName => (ifName && String(ifName).trim()) || PH;
  function portPool(project) {
    const n = Math.min(48, Math.max(0, Math.floor(Number(project && project.portCount)) || 8));   // empty = 8 ports (FortiGate VM naming), so there is never a placeholder port
    const pre = sanitizeIf((project && project.portPrefix && String(project.portPrefix).trim()) || 'port');
    return Array.from({ length: n }, (_, i) => pre + (i + 1));
  }
  const isPlain = a => a.vlan === '' && a.role !== 'Loopback' && a.role !== 'WAN';
  function portPlan(allocs, ph, project) {
    const pool = portPool(project);
    const names = [], short = [], usedV = new Set();
    if (!pool.length) {
      let plain = 0, wan = 0;
      const plainCount = allocs.filter(a => a.vlan === '' && a.role !== 'Loopback').length;
      const wl = Routes.wanIfs(project);
      allocs.forEach(a => names.push(a.role === 'Loopback' ? sanitizeIf('lo_' + a.name) : a.vlan !== '' ? vlanIf(a, usedV) : a.role === 'WAN' ? (wl[wan++] || 'wan' + wan) : plainCount > 1 ? sanitizeIf(ph + (++plain)) : sanitizeIf(ph)));
      return { pool, names, parent: ph, short, free: [], wans: [] };
    }
    const map = (project && project.portMap) || {};
    const wans = Routes.wanIfs(project).filter(w => pool.indexOf(w) >= 0);
    const taken = new Set(wans), explicit = ph !== PH && wans.indexOf(ph) < 0 ? ph : '';
    if (explicit && pool.indexOf(explicit) >= 0) taken.add(explicit);
    allocs.forEach(a => { const p = map[a.name]; if (isPlain(a) && pool.indexOf(p) >= 0 && p !== explicit) taken.add(p); });
    const nextLow = () => pool.find(p => !taken.has(p));
    let wan = 0;
    allocs.forEach(a => {
      if (a.role === 'Loopback') return names.push(sanitizeIf('lo_' + a.name));
      if (a.vlan !== '') return names.push(vlanIf(a, usedV));
      if (a.role === 'WAN') { wan++; return names.push(wans[wan - 1] || 'wan' + wan); }
      let p = map[a.name];
      if (!(pool.indexOf(p) >= 0 && p !== explicit)) { p = nextLow(); if (p) taken.add(p); }
      if (!p) { short.push(a.name); p = ph; }
      names.push(sanitizeIf(p));
    });
    let parent = explicit;
    if (!parent) { const f = pool.slice().reverse().find(p => !taken.has(p)); parent = f || ph; if (f && allocs.some(a => a.vlan !== '' && a.role !== 'Loopback')) taken.add(f); }
    const vlans = allocs.some(a => a.vlan !== '' && a.role !== 'Loopback');
    return { pool, names, parent, short, free: pool.filter(p => !taken.has(p)), vlans, wans };
  }
  const ifaceNames = (allocs, ph, project) => portPlan(allocs, ph, project).names;
  const parentPort = (allocs, ph, project) => portPlan(allocs, ph, project).parent;
  const portWarn = (allocs, ph, project) => { const pl = portPlan(allocs, ph, project); return pl.short.length ? [`# !! PORTS: only ${pl.pool.length} LAN port(s) available, none left for: ${pl.short.join(', ')}. Those use "${ph}" below. Add ports, or put the network on a VLAN (set its VLAN ID in the plan).`] : []; };

  // Website filter + application control profiles for the policies that ask for them. Returns Map(policy id -> { web, app } profile names).
  function profileCLI(L, pols) {
    const out = new Map(), webs = [], apps = [], wsig = new Map();
    pols.forEach(p => {
      const wf = p.webf && Webcat.entries(p.webf.groups).length ? p.webf : null;  // a profile that allows everything adds nothing
      if (p.action !== 'accept' || (!p.web && !p.app && !wf)) return;            // (a deny policy never carries a profile)            // profiles only ever attach to Accept policies
      const e = {}; out.set(p.id, e);
      if (p.web || wf) {                                                         // identical profiles are shared between policies
        const sig = JSON.stringify([p.web || null, wf ? wf.groups : null]);
        if (!wsig.has(sig)) { const name = 'SP_Web_' + (webs.length + 1); wsig.set(sig, name); webs.push({ name, w: p.web, f: wf, used: [] }); }
        e.web = wsig.get(sig); webs.find(x => x.name === e.web).used.push(p.name);
      }
      if (p.app) { e.app = 'SP_App_' + (apps.length + 1); apps.push({ name: e.app, a: p.app }); }
    });
    if (webs.length) {
      L.push('', '# Website filtering. Verify profile and setting names against the FortiOS 8.0 docs and the lab VM. FortiGuard category IDs follow the table Fortinet publishes (FortiOS 7.6.4 log reference); not yet run on FortiOS 8.0, so check each ID against its name in the GUI. SAFER: build the profile in the GUI (Security Profiles > Web Filter), then read the real IDs back with: show webfilter profile. Do not paste these IDs blind.');
      L.push('# Web filtering needs a FortiGuard licence. Blocking HTTPS sites by category with certificate inspection is done from the site name; a block or warning page may only display with deep inspection (unverified; Warn pages probably need deep inspection over HTTPS). Antivirus, IPS and DNS filter use the built-in "default" profiles. Category blocking on the Servers network can break OS and vendor updates.');
      if (webs.some(x => x.w)) {
        L.push('config webfilter urlfilter');
        webs.forEach(({ name, w }, i) => {
          if (!w) return;
          const sites = String(w.sites || '').split(/[\s,;]+/).map(s => s.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim()).filter(Boolean);
          const act = w.mode === 'allow' ? 'allow' : 'block';
          L.push(`    edit ${101 + i}`, `        set name ${q(name + '_urls')}`, '        config entries');
          sites.forEach((s, k) => L.push(`            edit ${k + 1}`, `                set url ${q(s)}`, '                set type simple', `                set action ${act}`, '            next'));
          if (w.mode === 'allow') L.push(`            edit ${sites.length + 1}`, '                set url "*"', '                set type wildcard', '                set action block', '            next');
          L.push('        end', '    next');
        });
        L.push('end', '');
      }
      // One map of every category ID used, so each ID can be checked against its name once.
      const idMap = new Map(), notes = new Set();
      webs.forEach(({ w, f }) => {
        (w ? (w.cats || []).filter(Boolean) : []).forEach(c => idMap.set(Number(c), (Policy.WEB_CATS.find(x => x.id === Number(c)) || {}).l || 'category'));
        if (f) { Webcat.entries(f.groups).forEach(x => idMap.set(x.id, x.name)); Webcat.notes(f.groups).forEach(n => notes.add(n)); }
      });
      if (idMap.size) L.push('# Category IDs used below and the category each one is MEANT to be (from the table Fortinet publishes, check each in the GUI): ' + Array.from(idMap).sort((a, b) => a[0] - b[0]).map(([id, n]) => `${id} ${n}`).join(', ') + '.');
      notes.forEach(n => L.push('# ' + n));
      webs.forEach(({ name, w, f, used }) => L.push(`# ${name} (${f ? Webcat.label(f.preset) + ': ' + Webcat.summary(f.groups) : 'your own site and category lists'}). Used by: ${used.join(', ')}.`));
      L.push('config webfilter profile');
      webs.forEach(({ name, w, f }, i) => {
        L.push(`    edit ${q(name)}`);
        if (w) L.push('        config web', `            set urlfilter-table ${101 + i}`, '        end');
        const entries = (w ? (w.cats || []).filter(Boolean) : []).map(c => ({ id: Number(c), action: w.mode === 'allow' ? 'monitor' : 'block' }));
        if (f) Webcat.entries(f.groups).forEach(x => { if (!entries.some(y => y.id === x.id)) entries.push(x); });
        if (entries.length) {
          L.push('        config ftgd-wf', '            config filters');
          entries.forEach((x, k) => L.push(`                edit ${k + 1}`, `                    set category ${x.id}`, `                    set action ${x.action}`, '                next'));
          L.push('            end', '        end');
        }
        L.push('    next');
      });
      L.push('end');
    }
    if (apps.length) {
      L.push('', '# Application control. Verify profile and setting names against the FortiOS 8.0 docs and the lab VM. Application category IDs are NOT verified against Fortinet documentation.');
      L.push('config application list');
      apps.forEach(({ name, a }) => {
        const cats = (a.cats || []).filter(Boolean);
        L.push(`    edit ${q(name)}`, '        config entries', '            edit 1');
        if (cats.length) L.push(`                set category ${cats.join(' ')}`);
        L.push(`                set action ${a.mode === 'allow' ? 'pass' : 'block'}`, '            next');
        if (a.mode === 'allow') L.push('            edit 2', '                set action block', '            next');
        L.push('        end', '    next');
      });
      L.push('end');
    }
    return out;
  }

  // Access list for one network, as FortiOS CLI. Empty means the interface answers nothing.
  const accessCLI = (a, ind, allocs) => { const v = Access.adminAccess(a, allocs); return v.length ? `${ind}set allowaccess ${v.join(' ')}` : `${ind}unset allowaccess`; };
  const ifaceLines = (a, name, ph, allocs) => {
    const L = [`    edit ${q(name)}`, '        set vdom "root"', `        set ip ${a.gateway ? a.gateway : a.firstUsable} ${a.netmask}`, accessCLI(a, '        ', allocs)];
    if (a.v6) {
      L.push('        config ipv6', '            set ip6-mode static', `            set ip6-address ${a.v6.address}/${a.v6.prefix}`, accessCLI(a, '            ', allocs).replace('allowaccess', 'ip6-allowaccess'));
      if (a.dhcpStart) L.push('            set ip6-send-adv enable'); // client networks: advertise the /64 so devices self-configure (SLAAC)
      L.push('        end');
    }
    if (a.role === 'Loopback') L.push('        set type loopback');
    else if (a.vlan !== '') L.push(`        set interface ${q(a.parent || ph)}`, `        set vlanid ${a.vlan}`);   // a.parent: optional per-network parent port (NET-02)
    L.push(`        set role ${FORTI_ROLE[a.role] || 'lan'}`, `        set alias ${q(a.name)}`, '    next');
    return L;
  };
  // Internet-facing port: DHCP from the ISP unless a static address is entered (Routes box), PING only, role WAN, alias WAN / WAN2.
  // Brief checklist items the client has not answered that stop a technically valid config (set by the app as project.withheld = { area: [labels] }).
  // That part is left out of the CLI and named in the notes, never guessed; networks, VLANs, DHCP, addresses and policies are still generated.
  const held = (project, area) => { const l = project && project.withheld && project.withheld[area]; return l && l.length ? l : null; };
  const heldNote = (area, l) => `# WITHHELD, NOT GENERATED: ${area}. Still to ask the client: ${l.join('; ')}. Nothing was guessed, so this part is left out until it is answered.`;
  const wanLines = (project, name, n) => {
    const w = Routes.wanAddr(project, n);
    return [`    edit ${q(name)}`, '        set vdom "root"', ...(w.mode === 'static' ? ['        set mode static', `        set ip ${w.ip} ${w.mask}`] : ['        set mode dhcp']),
      '        set allowaccess ping', '        set role wan', `        set alias ${q(n === 1 ? 'WAN' : 'WAN' + n)}`, `        set description ${q('Internet (ISP ' + n + ')')}`, '    next'];
  };
  // Needs no Management network and locks nobody out for good, so every build gets it.
  const lockoutLines = ['# Login lock-out: 3 wrong passwords lock that address out for 5 minutes. The admin HTTPS port is left at 443 (moving it to e.g. 8443 is optional; change it in System > Settings if the client wants it).',
    'config system global', '    set admin-lockout-threshold 3', '    set admin-lockout-duration 300', 'end'];
  // Admin hardening: the admin account may only log in from the Management network. MFA needs a FortiToken, so it is a checklist step, not CLI.
  const adminLines = mg => ['', `# ADMIN HARDENING: admin may only log in from ${mg.name} (${mg.cidr}). !! LOCK-OUT RISK: if you are managing from any other address (another VLAN, the VM host network, port1), your next login is refused. Before pasting, connect a PC to ${mg.name} or add your own address as trusthost2. Assumes the account is called "admin" (check: show system admin).`,
    '# MFA: give the admin account a FortiToken (System > Administrators > admin > Two-factor authentication). Not scripted: it needs a token serial number.',
    '# Backup admin: create a second super_admin with its own strong password, MFA and the same trusted host, test it, then rename or retire the default "admin" (FortiOS cannot rename an account in place: create the new one, then delete "admin"). Not scripted: it needs a password.',
    'config system admin', '    edit "admin"', `        set trusthost1 ${mg.network} ${mg.netmask}`, '    next', 'end',
    ...lockoutLines];
  // FortiOS hostname from the client name: letters, digits and hyphens, 35 characters at most. Blank when the name has none.
  const hostName = project => { const s = String(project && project.name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 31).replace(/-+$/, ''); return s ? s + '-FGT' : ''; };
  // Optional per-network DNS: dns = { server, domain }. Empty = "Same as System DNS". Only a plain IPv4 address is accepted.
  const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const okIp = s => { const m = IPV4.exec(String(s || '').trim()); return !!m && m.slice(1).every(x => Number(x) <= 255); };
  const dnsOf = (project, a) => { const d = project && project.dhcpDns && project.dhcpDns[a.name] || {}; return { server: okIp(d.server) ? String(d.server).trim() : '', domain: /^[A-Za-z0-9.-]{1,60}$/.test(String(d.domain || '').trim()) ? String(d.domain).trim() : '' }; };
  // Fixed firewall policy IDs (pasting twice overwrites, never adds): IPv4 final deny 1000, policies 1001+; IPv6 2000 / 2001+; remote staff 3001+. Order on screen comes from paste order, not the ID.
  const POL_ID0 = 1000, POL6_ID0 = 2000, VPNPOL_ID0 = 3000;
  const DHCP_ID0 = 101; // first DHCP server ID we use: a factory FortiGate already has ID 1, and re-using it would overwrite that server
  const dhcpLines = (a, name, id, lease, dns) => ['    edit ' + id, ...(dns && dns.server ? ['        set dns-service specify', `        set dns-server1 ${dns.server}`] : ['        set dns-service default']), ...(dns && dns.domain ? [`        set domain ${q(dns.domain)}`] : []), `        set default-gateway ${a.gateway}`, ...(lease ? [`        set lease-time ${lease}`] : []), `        set netmask ${a.netmask}`, `        set interface ${q(name)}`,
    '        config ip-range', '            edit 1', `                set start-ip ${a.dhcpStart}`, `                set end-ip ${a.dhcpEnd}`, '            next', '        end', '    next'];

  // Shared warnings: the parent port must never be the port you are managing through; dual WAN needs the SD-WAN zone.
  const lockWarn = ph => [`# !! WARNING: "${ph}" must NOT be the port you are managing the firewall through. Changing its address or VLAN mid-paste locks you out. Use a spare port, or have console access ready.`];
  const wanWarn = project => (project && project.intake && project.intake.dualWan) ? [
    `# DUAL WAN: internet policies use the SD-WAN zone "${Routes.SDWAN_ZONE}" (members ${Routes.wanIfs(project).join(' and ')}), created in the main snippet. Paste the main snippet first. The remote access VPN listens on ${wanIf(project)} only: if that line is down, remote staff cannot connect until it is back (not covered by SD-WAN).`] : [];

  // Sequence, not ID, decides which policy matches first, and a rebuilt policy may land anywhere (Bob's retest: 1000 ended up on top).
  // So every paste pins the order: each policy after the one before it, and the final deny after the last one.
  const orderLines = (ids, finalId) => ids.slice(1).map((id, k) => `    move ${id} after ${ids[k]}`).concat(ids.length ? [`    move ${finalId} after ${ids[ids.length - 1]}`] : []);

  // ifName: the single interface-name placeholder the user edits.
  function buildFortiOS(result, project, ifName, opts) {
    result = scrub(result); project = scrub(project);
    const idOff = (opts && opts.idOffset) || 0;
    const ph = phOf(ifName);
    const allocs = result.allocations;
    const names = ifaceNames(allocs, ph, project), parent = parentPort(allocs, ph, project);
    const info = allocs.map((a, i) => ({ a, name: names[i] }));
    const byAlloc = new Map(info.map(x => [x.a, x]));
    const L = [];
    L.push('# ===== SubnetPal FortiOS snippet =====');
    L.push('# ' + FORTI_NOTE);
    if (!portPool(project).length || ph !== PH) L.push(`# >>> INTERFACE NAME PLACEHOLDER: "${ph}"  <<<  Replace every occurrence with your real port/aggregate name.`);
    if (portPool(project).length) L.push('# Ports: assigned from the ports available in the plan (port picker on each network card). Check each name against System > Network > Interfaces.');
    const wans = Routes.wanIfs(project);
    L.push(...lockWarn(parent), ...portWarn(allocs, ph, project), ...wanWarn(project));
    L.push(`# WAN: "${wans.join('", "')}" ${wans.length > 1 ? 'are' : 'is'} the internet port${wans.length > 1 ? 's' : ''} (DHCP unless a static ISP address is entered in Suggested static routes), PING only. If you manage the firewall through ${wans[0]}, this paste turns its HTTPS off: manage from ${allocs.some(a => Access.kindOf(a) === 'mgmt') ? 'the Management network' : 'a LAN port'} first.`);
    if (result.v6) L.push(`# IPv6: site prefix ${result.v6.cidr} (${result.v6.kind}). Each network is a /64 (SLAAC via router advertisements on client networks). If IPv6 is hidden in the GUI, enable it under System > Feature Visibility.`);
    L.push('# VLAN sub-interfaces use the placeholder as their parent port. Non-VLAN networks use it as the interface name itself.');
    L.push(wans.length > 1 ? `# Internet policies use the SD-WAN zone "${Routes.SDWAN_ZONE}"; the VPN uses "${wans[0]}".` : `# Internet policies and the VPN use "${wans[0]}". Change it if your internet port differs.`);
    L.push('');
    const host = hostName(project);
    if (host) L.push('# Hostname: names this firewall in logs and alerts. Change it if the client already has a naming scheme.', 'config system global', `    set hostname ${q(host)}`, 'end', '');
    L.push('config system interface');
    const wanHeld = held(project, 'WAN');
    if (!wanHeld) wans.forEach((w, i) => { if (names.indexOf(w) < 0) L.push(...wanLines(project, w, i + 1)); });
    info.forEach(({ a, name }) => L.push(...ifaceLines(a, name, parent, allocs)));
    L.push('end');
    if (!wanHeld) L.push(...Routes.sdwanLines(project));

    const dhcp = info.filter(({ a }) => a.dhcpStart);
    if (dhcp.length) {
      L.push('', `# DHCP server IDs start at ${DHCP_ID0} (fixed per network, so pasting twice overwrites instead of adding) and cannot overwrite a factory server. Check first: show system dhcp server`);
      L.push('config system dhcp server');
      dhcp.forEach(({ a, name }, i) => L.push(...dhcpLines(a, name, DHCP_ID0 + i, 0, dnsOf(project, a))));
      L.push('end');
    }

    // Suggested static routes the engineer has ticked (default route, blackhole). Before the policies so the paste order stays logical.
    const rt = wanHeld ? [] : Routes.lines(result, project);
    if (wanHeld) L.push('', heldNote('WAN interface setup, SD-WAN and static routes', wanHeld));
    if (rt.length) L.push('', ...rt);

    // Firewall address objects: one per subnet.
    const used = new Set();
    info.forEach(x => {
      let n = 'SP_' + (fname(x.a.name) || 'net'), k = 2;
      while (used.has(n)) n = 'SP_' + fname(x.a.name) + '_' + k++;
      used.add(n); x.obj = n.slice(0, 79);
    });
    L.push('', 'config firewall address');
    info.forEach(x => {
      L.push(`    edit ${q(x.obj)}`);
      L.push(`        set subnet ${x.a.network} ${x.a.netmask}`);
      L.push(`        set comment ${q(x.a.name + ' (' + x.a.cidr + ')')}`);
      L.push('    next');
    });
    L.push('end');

    // Policies come from the Policies section (edited list) or, untouched, from the default access rules for this plan.
    const res = Policy.resolve(Policy.effective(project, allocs), allocs);
    const pols = res.pols;
    const internal = info.filter(x => Access.isInternal(x.a));
    if (pols.some(p => p.to === 'internal') && internal.length) {
      L.push('', 'config firewall addrgrp', '    edit "SP_INTERNAL"');
      L.push('        set member ' + internal.map(x => q(x.obj)).join(' '));
      L.push('    next', 'end');
    }
    // Optional security profiles (website filter, application control) attached to individual policies.
    const prof = profileCLI(L, pols);
    // Security profiles on one accept policy. Used for IPv4 and IPv6 alike (Bob's Harbourline review: IPv6 outbound had none).
    const utmLines = p => {
      const pr = prof.get(p.id), u = p.utm || {}, out = [];
      const on = ['av', 'web', 'dns', 'app', 'ips', 'file'].filter(k => u[k]);
      if (p.action === 'accept' && (pr || on.length)) {
        out.push('        set utm-status enable', `        set ssl-ssh-profile ${q(p.ssl || 'certificate-inspection')}`);
        if (pr && pr.web) out.push(`        set webfilter-profile ${q(pr.web)}`); else if (u.web) out.push('        set webfilter-profile "default"');
        if (pr && pr.app) out.push(`        set application-list ${q(pr.app)}`); else if (u.app) out.push('        set application-list "default"');
        if (u.av) out.push('        set av-profile "default"');
        if (u.dns) out.push('        set dnsfilter-profile "default"');
        if (u.ips) out.push('        set ips-sensor "default"');
        if (u.file) out.push('        set file-filter-profile "default"');
      } else if (p.action === 'accept' && p.ssl) out.push(`        set ssl-ssh-profile ${q(p.ssl)}`);
      return out;
    };
    const usedNames = new Set();
    const polName = (pre, p) => { let n = (pre + fname(p.name.replace('(block)', 'block'))).slice(0, 35), k = 2; while (usedNames.has(n)) n = (pre + fname(p.name.replace('(block)', 'block'))).slice(0, 32) + '_' + k++; usedNames.add(n); return n; };
    const customSvc = Object.keys(Policy.CUSTOM_SERVICES || {}).filter(n => pols.some(p => p.services.indexOf(n) >= 0));
    if (customSvc.length) {
      L.push('', 'config firewall service custom');
      customSvc.forEach(n => { const s = Policy.CUSTOM_SERVICES[n]; L.push(`    edit ${q(n)}`, ...(s.tcp ? [`        set tcp-portrange ${s.tcp}`] : []), ...(s.udp ? [`        set udp-portrange ${s.udp}`] : []), `        set comment ${q(s.comment)}`, '    next'); });
      L.push('end');
    }
    L.push('', '# ' + Policy.NOTE);
    L.push('# Policies are ordered top to bottom (first match wins); the last one denies everything else.');
    L.push('# Each policy is deleted and rebuilt, so nothing from an earlier paste or GUI edit (NAT, profiles, services) survives. First paste: "entry not found" after each delete is expected. Re-pasting briefly drops sessions on these policies. The move lines at the end pin the sequence (FortiOS matches by sequence, not ID), so the final deny is always last. Check after pasting: Policy & Objects > Firewall Policy, Sequence view.');
    L.push('# Internet policies: NAT on, certificate inspection, antivirus, web filter, IPS and DNS filter ("default" profiles unless a web filter preset is chosen; FortiGuard licence needed). Policies between your own networks: NAT off, no profiles.');
    L.push('config firewall policy');
    pols.forEach((p, k) => {
      const f = byAlloc.get(p.from);
      const t = p.to === 'internet' || p.to === 'internal' ? null : byAlloc.get(p.to);
      const pid = POL_ID0 + 1 + idOff + k;
      L.push('    delete ' + pid, '    edit ' + pid);
      L.push(`        set name ${q(polName('SP_', p))}`);
      if (!p.enabled) L.push('        set status disable');
      L.push(`        set srcintf ${q(f.name)}`);
      L.push(`        set dstintf ${q(p.to === 'internet' ? Routes.inetIf(project) : p.to === 'internal' ? 'any' : t.name)}`);
      L.push(`        set action ${p.action}`);
      if (p.insp === 'proxy') L.push('        set inspection-mode proxy');
      L.push(`        set srcaddr ${q(f.obj)}`);
      L.push(`        set dstaddr ${q(p.to === 'internet' ? 'all' : p.to === 'internal' ? 'SP_INTERNAL' : t.obj)}`);
      L.push(`        set schedule ${q(p.sched)}`);
      L.push(`        set service ${p.services.map(q).join(' ')}`);
      if (p.action === 'accept' && !(p.nat && p.to === 'internet')) L.push('        set nat disable');   // NAT only ever towards the internet
      if (p.action === 'accept' && p.nat && p.to === 'internet') {
        L.push('        set nat enable');
        if (p.ippool === 'dynamic') L.push('        set ippool enable', '        set poolname "POOL_NAME_CHANGE_ME"   # create it first: Policy & Objects > IP Pools');
        if (p.snat === 'never') L.push('        set fixedport enable');
        else if (p.snat === 'always') L.push('        # Source port translation "Always": set it on the IP pool (UNVERIFIED, check the GUI field on the VM)');
      }
      L.push(`        set logtraffic ${p.log ? p.logmode : 'disable'}`);
      if (p.log && p.logstart) L.push('        set logtraffic-start enable');
      if (p.capture) L.push('        set capture-packet enable');
      L.push(...utmLines(p));
      L.push(`        set comments ${q(p.comments || 'SubnetPal policy')}`);
      L.push('    next');
    });
    L.push('    delete ' + POL_ID0, '    edit ' + POL_ID0, '        set name "SP_Final_deny"', '        set srcintf "any"', '        set dstintf "any"', '        set action deny', '        set srcaddr "all"', '        set dstaddr "all"',
      '        set schedule "always"', '        set service "ALL"', '        set logtraffic all', `        set comments ${q('SubnetPal final deny')}`, '    next', ...orderLines(pols.map((p, k) => POL_ID0 + 1 + idOff + k), POL_ID0), 'end');
    res.skipped.forEach(n => L.push(`# Skipped (network not in the current plan): ${n}`));
    if (result.v6) {
      info.forEach(x => { x.obj6 = ('SP6_' + x.obj.slice(3)).slice(0, 79); });
      L.push('', 'config firewall address6');
      info.forEach(x => {
        L.push(`    edit ${q(x.obj6)}`, `        set ip6 ${x.a.v6.cidr}`, `        set comment ${q(x.a.name + ' (' + x.a.v6.cidr + ')')}`, '    next');
      });
      L.push('end');
      if (pols.some(p => p.to === 'internal') && internal.length) {
        L.push('', 'config firewall addrgrp6', '    edit "SP6_INTERNAL"', '        set member ' + internal.map(x => q(x.obj6)).join(' '), '    next', 'end');
      }
      if (pols.length) {
        L.push('', '# IPv6 policies mirror the IPv4 ones: same services and the same security profiles on internet policies, but no NAT. They only pass traffic once the WAN has IPv6 from the ISP; until then they are ready and safe. FortiOS 7.0+ has one policy table: IPv6 policies are "config firewall policy" entries with srcaddr6/dstaddr6 (policy6 no longer exists). ' + Policy.NOTE);
        L.push('config firewall policy');
        usedNames.clear();
        pols.forEach((p, k) => {
          const f = byAlloc.get(p.from);
          const t = p.to === 'internet' || p.to === 'internal' ? null : byAlloc.get(p.to);
          L.push('    edit ' + (POL6_ID0 + 1 + idOff + k), `        set name ${q(polName('SP6_', p))}`, `        set srcintf ${q(f.name)}`);
          L.push(`        set dstintf ${q(p.to === 'internet' ? Routes.inetIf(project) : p.to === 'internal' ? 'any' : t.name)}`);
          L.push(`        set action ${p.action}`, `        set srcaddr6 ${q(f.obj6)}`);
          L.push(`        set dstaddr6 ${q(p.to === 'internet' ? 'all' : p.to === 'internal' ? 'SP6_INTERNAL' : t.obj6)}`);
          L.push(`        set schedule ${q(p.sched)}`, `        set service ${p.services.map(q).join(' ')}`, `        set logtraffic ${p.log ? p.logmode : 'disable'}`);
          if (!p.enabled) L.push('        set status disable');
          if (p.action === 'accept') L.push('        set nat disable');
          L.push(...utmLines(p));
          L.push(`        set comments ${q(p.comments || 'SubnetPal policy')}`, '    next');
        });
        L.push('    edit ' + POL6_ID0, '        set name "SP6_Final_deny"', '        set srcintf "any"', '        set dstintf "any"', '        set action deny', '        set srcaddr6 "all"', '        set dstaddr6 "all"',
          '        set schedule "always"', '        set service "ALL"', '        set logtraffic all', '    next', ...orderLines(pols.map((p, k) => POL6_ID0 + 1 + idOff + k), POL6_ID0), 'end');
      }
    }
    const mg = allocs.find(a => Access.kindOf(a) === 'mgmt');
    L.push(...(mg ? adminLines(mg) : ['', ...lockoutLines]));
    L.push('', '# ' + FORTI_NOTE);
    return L.join('\n') + '\n';
  }

  // Pasteable text = no '#' lines (not CLI, and the web console chokes on them). The comments become a separate notes text, shown beside the CLI and never pasted.
  const isNote = l => /^\s*#/.test(l);
  const cliOnly = t => String(t).split('\n').filter(l => !isNote(l)).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
  const notesOnly = t => String(t).split('\n').filter(isNote).map(l => l.replace(/^\s*#\s?/, '')).join('\n');
  const dhcpId = (allocs, a) => DHCP_ID0 + Math.max(0, allocs.filter(x => x.dhcpStart).indexOf(a));
  // Public generators return pasteable CLI only; the *Notes versions return the comments; *Raw keeps both.
  const toFortiOSRaw = buildFortiOS, toPolicyFortiOSRaw = buildPolicyFortiOS, toRemoteFortiOSRaw = buildRemoteFortiOS;
  const toFortiOS = (...x) => cliOnly(buildFortiOS(...x)), fortiNotes = (...x) => notesOnly(buildFortiOS(...x));
  const toPolicyFortiOS = (...x) => cliOnly(buildPolicyFortiOS(...x)), policyNotes = (...x) => notesOnly(buildPolicyFortiOS(...x));
  const toRoutesFortiOS = (...x) => cliOnly(buildRoutesFortiOS(...x)), routesNotes = (...x) => notesOnly(buildRoutesFortiOS(...x));
  const toRemoteFortiOS = (...x) => cliOnly(buildRemoteFortiOS(...x)), remoteNotes = (...x) => notesOnly(buildRemoteFortiOS(...x));

  // Just the address objects, profiles and policies from the main snippet (interfaces and DHCP left out).
  function buildPolicyFortiOS(result, project, ifName, opts) {
    result = scrub(result); project = scrub(project);
    const full = buildFortiOS(result, project, ifName, opts);
    const i = full.indexOf('config firewall address\n');
    const head = ['# ===== SubnetPal policies =====', '# ' + FORTI_NOTE, '# ' + Policy.NOTE,
      `# >>> INTERFACE NAME PLACEHOLDER: "${phOf(ifName)}"  <<<  Use the same interface names as the main snippet. Internet-facing interface is assumed to be "${wanIf(project)}".`, ...wanWarn(project), '# Paste the interfaces first. Policies have fixed IDs, so pasting twice overwrites them instead of adding copies.', ''];
    let body = i >= 0 ? full.slice(i) : full;
    const k = body.indexOf('\n# ADMIN HARDENING');                                 // admin hardening belongs to the main snippet only
    if (k >= 0) body = body.slice(0, k) + '\n' + body.slice(body.indexOf('\nend\n', k) + 5);
    // One policy alone: it is rebuilt, then moved back after the policy before it (before the next one when it is first); when it is the last, the final deny is moved after it.
    const off = (opts && opts.idOffset) || 0, id = POL_ID0 + 1 + off, total = (opts && opts.total) || off + 1;
    const moves = (off > 0 ? [`    move ${id} after ${id - 1}`] : total > 1 ? [`    move ${id} before ${id + 1}`] : []).concat(off + 1 >= total ? [`    move ${POL_ID0} after ${id}`] : []);
    if (opts && opts.only) head.splice(head.length - 1, 0, `# This policy is deleted and rebuilt, then moved back into place (${moves.map(m => m.trim()).join('; ')}). If a policy it moves next to is not on the firewall yet, paste the full policies instead.`);
    return head.join('\n') + '\n' + (opts && opts.only ? onlyNeeded(body, moves) : body);
  }

  // One policy on its own: keep its policy block(s) and only the objects it points to (addresses, groups, services, profiles, url tables), and drop the
  // final deny and every unused object. Entry IDs and names are untouched, so pasting it on top of the full export overwrites the same entries.
  function onlyNeeded(text, moves) {
    const blocks = []; let cur = null, pend = [];
    text.split('\n').forEach(l => {
      if (!cur) { if (/^config /.test(l)) cur = { head: l, pre: pend, entries: [] }, pend = []; else if (l.trim()) pend.push(l); return; }
      if (l === 'end') { blocks.push(cur); cur = null; return; }
      if (/^    delete /.test(l)) { cur.del = l; return; }
      const m = /^    edit (.+)$/.exec(l);
      if (m) { cur.entries.push({ key: m[1].replace(/^"|"$/g, ''), lines: cur.del ? [cur.del, l] : [l] }); cur.del = null; } else if (cur.entries.length) cur.entries[cur.entries.length - 1].lines.push(l);
    });
    const isPol = b => /^config firewall policy6?$/.test(b.head);
    const keep = new Set();
    let need = '';
    // A rebuilt policy may land anywhere in the sequence, so the caller's move lines put it back in place.
    blocks.filter(isPol).forEach(b => b.entries.forEach((e, i) => {
      if (Number(e.key) % 1000 === 0) return;
      if (moves && e.lines[0].indexOf('    delete ') === 0 && /^config firewall policy$/.test(b.head)) e.lines = e.lines.concat(moves);
      keep.add(e); need += e.lines.join('\n') + '\n';
    }));
    for (let again = true; again;) {
      again = false;
      blocks.filter(b => !isPol(b)).forEach(b => b.entries.forEach(e => {
        if (keep.has(e)) return;
        const hit = need.indexOf('"' + e.key + '"') >= 0 || (/^\d+$/.test(e.key) && need.indexOf('urlfilter-table ' + e.key + '\n') >= 0);
        if (hit) { keep.add(e); need += e.lines.join('\n') + '\n'; again = true; }
      }));
    }
    const out = [];
    blocks.forEach(b => {
      const es = b.entries.filter(e => keep.has(e)); if (!es.length) return;
      out.push('', ...b.pre, b.head); es.forEach(e => out.push(...e.lines)); out.push('end');
    });
    return out.join('\n').replace(/^\n/, '') + '\n';
  }

  // Just the static routes (the same lines the main snippet carries).
  function buildRoutesFortiOS(result, project) {
    result = scrub(result); project = scrub(project);
    const wh = held(project, 'WAN');
    if (wh) return ['# ===== SubnetPal static routes =====', heldNote('WAN, SD-WAN and static routes', wh)].join('\n') + '\n';
    const rt = Routes.lines(result, project);
    return ['# ===== SubnetPal static routes =====', '# ' + FORTI_NOTE, ...Routes.sdwanLines(project), ...(rt.length ? ['', ...rt] : ['# No static routes are ticked.'])].join('\n') + '\n';
  }

  // ---------- IPsec remote access (dial-up) ----------
  function buildRemoteFortiOS(result, project, ifName) {
    result = scrub(result); project = scrub(project);
    const pool = Remote.plan(result, project);
    if (!pool) return '';
    const rh = held(project, 'Remote access VPN');
    if (rh) return ['# ===== SubnetPal IPsec remote access snippet =====', heldNote('Remote access VPN', rh)].join('\n') + '\n';
    const ph = phOf(ifName);
    const L = ['# ===== SubnetPal IPsec remote access snippet =====', '# ' + FORTI_NOTE, '# ' + Policy.NOTE, '# Test before applying. PSK_CHANGE_ME is a placeholder: use a random key of 12+ characters and share it securely (the app never stores it). Create the users and the RemoteStaff group first (steps 1-2 on the card).'];
    if (!pool.ok) { L.push('# ' + pool.error); return L.join('\n') + '\n'; }
    const names = ifaceNames(result.allocations, ph, project);
    const reach = Remote.reachList(result, project);
    const idx = a => result.allocations.indexOf(a);
    const objOf = a => 'SP_' + (fname(a.name) || 'net');
    L.push(...lockWarn(parentPort(result.allocations, ph, project)), ...wanWarn(project));
    L.push(`# Internet-facing interface is assumed to be "${wanIf(project)}". Interface names for office networks use the placeholder "${ph}" like the main snippet.`);
    pool.notes.forEach(n => L.push('# ' + n));
    L.push('', 'config firewall address', '    edit "SP_VPN_POOL"', `        set subnet ${pool.network} ${pool.netmask}`, `        set comment ${q('VPN user pool ' + pool.cidr)}`, '    next');
    reach.forEach(a => L.push(`    edit ${q(objOf(a))}`, `        set subnet ${a.network} ${a.netmask}`, `        set comment ${q(a.name + ' (' + a.cidr + ')')}`, '    next'));
    L.push('end');
    if (reach.length) L.push('', 'config firewall addrgrp', '    edit "SP_VPN_SPLIT"', '        set member ' + reach.map(a => q(objOf(a))).join(' '), '    next', 'end');
    else L.push('', '# No office networks are ticked for remote staff, so there is no split-tunnel list or policy.');
    L.push('', '# Phase 1: dial-up, IKEv2 with EAP user login (VPN-01). This follows Fortinet\'s own FortiClient remote-access examples for FortiOS 7.4/7.6 (ike-version 2, eap enable, eap-identity send-request, user group). IKEv1 + XAuth is the older method. FortiClient must be set to IKE version 2 with EAP. UNVERIFIED: not tested on a FortiGate or with FortiClient here. Weak crypto is left out (no DES, 3DES, MD5, SHA1); DH 20 and 21.',
      '# MFA: Fortinet documents SAML login (IdP MFA) for IKEv2 remote access (FortiOS 7.4+, FortiClient 7.4.3+); not generated. Certificates instead of the pre-shared key are stronger; not generated. If two IKEv2 dial-up tunnels share this WAN port, both need a network-id that matches FortiClient.',
      'config vpn ipsec phase1-interface', '    edit "SP_VPN"', '        set type dynamic', `        set interface ${q(wanIf(project))}`,
      '        set peertype any', '        set net-device disable', '        set mode-cfg enable', '        set proposal aes256-sha256', '        set dhgrp 20 21',
      '        set ike-version 2', '        set dpd on-idle', '        set eap enable', '        set eap-identity send-request', '        set authusrgrp "RemoteStaff"',
      `        set ipv4-start-ip ${pool.first}`, `        set ipv4-end-ip ${pool.last}`, `        set ipv4-netmask ${pool.netmask}`);
    const vd = reach.map(x => dnsOf(project, x)).find(d => d.server) || null; // VPN clients use the office DNS set on the first ticked network that has one
    if (vd && vd.server) L.push(`        set ipv4-dns-server1 ${vd.server}`);
    if (vd && vd.domain) L.push(`        set domain ${q(vd.domain)}`);
    else if (!vd || !vd.server) L.push('        # set ipv4-dns-server1 <office DNS server>   <- VPN clients get no DNS without this');
    if (reach.length) L.push('        set ipv4-split-include "SP_VPN_SPLIT"');
    L.push('        set add-route enable', '        set psksecret PSK_CHANGE_ME', '    next', 'end',
      '', '# Phase 2', 'config vpn ipsec phase2-interface', '    edit "SP_VPN"', '        set phase1name "SP_VPN"', '        set proposal aes256-sha256', '    next', 'end');
    if (reach.length) {
      L.push('', '# Policy: only the RemoteStaff group, only the ticked networks, narrow services (trim SMB/HTTPS/RDP to what staff use), NAT off, log all sessions.', 'config firewall policy');
      reach.forEach((a, k) => L.push('    edit ' + (VPNPOL_ID0 + 1 + k), `        set name ${q(('RemoteStaff-to-' + fname(a.name)).slice(0, 35))}`, '        set srcintf "SP_VPN"', `        set dstintf ${q(names[idx(a)])}`,
        '        set action accept', '        set srcaddr "SP_VPN_POOL"', '        set groups "RemoteStaff"', `        set dstaddr ${q(objOf(a))}`, '        set schedule "always"', '        set service "SMB" "HTTPS" "RDP"', '        set nat disable', '        set logtraffic all',
        `        set comments ${q('SubnetPal remote access')}`, '    next'));
      L.push('    # These must sit above the main snippet\'s final deny, or remote staff are blocked.', ...reach.map((a, k) => `    move ${VPNPOL_ID0 + 1 + k} before ${POL_ID0}`), 'end');
    }
    L.push('', '# ' + FORTI_NOTE);
    return L.join('\n') + '\n';
  }

  // ---------- Client handover document ----------
  function docModel(result, project) {
    const it = project.intake || {}, c = it.counts || {}, req = it.req || {};
    const growth = project.opts && project.opts.growth !== undefined && project.opts.growth !== '' ? Number(project.opts.growth) : 25;
    const expKey = it.expansion || 'none';
    const counts = Object.keys(COUNT_LABEL).filter(k => Number(c[k]) > 0).map(k => `${c[k]} ${COUNT_LABEL[k]}`);
    const sep = Object.keys(REQ_LABEL).filter(k => req[k]).map(k => REQ_LABEL[k]);
    const existing = project.existing || [];
    const reqLines = [
      ['Client', project.name || ''], ['Site', project.site || '-'], ['Date', project.date || '-'],
      ['Address block', result.parent.cidr],
      ['IPv6 site prefix', result.v6 ? `${result.v6.cidr} (${result.v6.kind === 'ULA' ? 'ULA, private' : 'global'})` : 'Not planned'],
      ['Devices', counts.length ? counts.join(', ') : 'Not recorded'],
      ['Separation requested', sep.length ? sep.join(', ') : 'None'],
      ['Expected growth', `${EXP_LABEL[expKey] || EXP_LABEL.none} (${growth}% growth buffer)`],
      ['Existing ranges avoided', existing.length ? existing.join(', ') : 'None'],
    ];
    const prof = [];
    if (it.industry) prof.push(it.industry.charAt(0).toUpperCase() + it.industry.slice(1));
    if (it.serversWhere) prof.push(it.serversWhere === 'cloud' ? 'cloud-only applications' : 'on-site servers');
    if (it.wifi) prof.push(it.wifi === 'fortiap' ? 'FortiAP Wi-Fi' : 'third-party Wi-Fi');
    if (it.voip) prof.push(it.voip === 'hosted' ? 'hosted phones' : 'on-site phone system');
    if (it.dualWan) prof.push('dual WAN'); if (it.siteVpn) prof.push('site-to-site VPN');
    if (prof.length) reqLines.push(['Site profile', prof.join(', ')]);
    const why = result.allocations.map(a => ({ name: a.name, cidr: a.cidr, text: Access.why(a, it) }));
    const m = Access.matrix(result.allocations);
    const cell = v => (v === 'self' ? '-' : v ? 'Yes' : 'No');
    const matrix = { head: ['From \\ To', 'Internet'].concat(m.cols), rows: m.rows.map(r => [r.name, r.internet ? 'Yes' : 'No'].concat(r.cells.map(cell))) };
    const growthLines = [`Expected growth: ${EXP_LABEL[expKey] || EXP_LABEL.none}. Every network was sized with a ${growth}% buffer on top of the devices listed.`];
    result.allocations.filter(a => Access.hasPolicy(a)).forEach(a => {
      const spare = a.usableHosts - (a.gateway ? 1 : 0) - a.hosts;
      growthLines.push(`${a.name}: ${a.hosts} planned plus ${a.buffer} growth buffer; ${spare} spare host addresses in ${a.cidr}.`);
    });
    const s = result.summary;
    growthLines.push(`Unallocated space: ${s.free.toLocaleString('en-GB')} of ${s.parentSize.toLocaleString('en-GB')} addresses remain in ${result.parent.cidr}` +
      (s.largestFree ? `; the largest free block is ${s.largestFree.cidr}.` : '.'));
    if (s.reserved) growthLines.push(`${s.reserved.toLocaleString('en-GB')} addresses inside this block belong to existing ranges and were left untouched.`);
    if (result.v6) growthLines.push(`IPv6: each network has its own /64 from ${result.v6.cidr}, with the subnet number matching the VLAN. A /64 holds far more addresses than will ever be used, so IPv6 needs no growth buffer. Devices on client networks self-configure from router advertisements.`);
    result.gaps.forEach(g => growthLines.push(`Free: ${g.cidrs.map(x => x.cidr).join(', ')} (${g.size.toLocaleString('en-GB')} addresses)${g.between ? ' - a gap between allocations' : ''}.`));
    return {
      title: `Network addressing handover: ${project.name || 'Client'}`,
      reqLines, why, matrix,
      table: result.v6
        ? { head: HANDOVER_HEAD.concat(['IPv6 subnet', 'IPv6 gateway']), rows: handoverRows(result).map(r => handoverCells(r).concat([r.subnet6, r.gateway6])) }
        : { head: HANDOVER_HEAD, rows: handoverRows(result).map(handoverCells) },
      matrixNote: 'Based on the starter firewall policies. Guest and DMZ networks have no route to internal networks, and only the Management network can reach other internal networks to administer them. Final rules to be agreed with the client.',
      growthLines, wan: (it.wanNote || '').trim() || 'None provided.', routes: Routes.summary(result, project),
    };
  }

  function toHandoverDoc(result, project) {
    const d = docModel(result, project);
    const o = [`# ${d.title}`, '', '## 1. Requirements summary', ''];
    d.reqLines.forEach(([k, v]) => o.push(`- **${k}:** ${v}`));
    o.push('', '## 2. IP address table', '', mdTable(d.table.head, d.table.rows));
    o.push('## 3. Why each network exists', '');
    d.why.forEach(w => o.push(`- **${w.name}** (\`${w.cidr}\`): ${w.text}`));
    o.push('', '## 4. Who can talk to who', '', mdTable(d.matrix.head, d.matrix.rows), `_${d.matrixNote}_`, '');
    o.push('## 5. Growth notes', '');
    d.growthLines.forEach(l => o.push(`- ${l}`));
    o.push('', '## 6. WAN / VPN notes', '', d.wan.replace(/\r?\n/g, '  \n'), '');
    if (d.routes.length) { o.push('## 7. Static routes', ''); d.routes.forEach(l => o.push(`- ${l}`)); o.push(''); }
    return o.join('\n');
  }

  function htmlTable(head, rows, monoFrom) {
    return `<div class="tablewrap scroll"><table class="plain"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>` +
      rows.map(r => `<tr>${r.map((c, i) => `<td class="${monoFrom !== undefined && i >= monoFrom ? 'mono' : ''}">${esc(c === '' ? '-' : c)}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
  }

  function toHandoverHTML(result, project) {
    const d = docModel(result, project);
    return `<article class="doc"><h1>${esc(d.title)}</h1>` +
      '<h2>1. Requirements summary</h2><dl class="req">' + d.reqLines.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('') + '</dl>' +
      '<h2>2. IP address table</h2>' + htmlTable(d.table.head, d.table.rows, 3) +
      '<h2>3. Why each network exists</h2><ul>' + d.why.map(w => `<li><b>${esc(w.name)}</b> (<span class="mono">${esc(w.cidr)}</span>): ${esc(w.text)}</li>`).join('') + '</ul>' +
      '<h2>4. Who can talk to who</h2>' + htmlTable(d.matrix.head, d.matrix.rows) + `<p class="hint">${esc(d.matrixNote)}</p>` +
      '<h2>5. Growth notes</h2><ul>' + d.growthLines.map(l => `<li>${esc(l)}</li>`).join('') + '</ul>' +
      `<h2>6. WAN / VPN notes</h2><p>${esc(d.wan).replace(/\r?\n/g, '<br>')}</p>` +
      (d.routes.length ? '<h2>7. Static routes</h2><ul>' + d.routes.map(l => `<li>${esc(l)}</li>`).join('') + '</ul>' : '') + '</article>';
  }

  // Paste-safe CLI: CRLF line ends and no leading indent (FortiOS ignores indentation), so a console or PuTTY gets one command per line.
  const cliForPaste = t => String(t == null ? '' : t).split(/\r\n|\r|\n/).map(l => l.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '')).join('\r\n').replace(/(\r\n)+$/, '') + '\r\n';
  // PowerShell that types the CLI into whatever window has focus (SendKeys), one line at a time. For consoles that turn a paste into one long line.
  const cliTyper = t => {
    const lines = cliForPaste(t).split('\r\n').filter(l => l && l.charAt(0) !== '#');
    return ['# SubnetPal: types the FortiOS CLI into the window you click. Run in PowerShell, then click the FortiGate CLI console within 8 seconds.',
      '# Do not touch the keyboard until it finishes. Closing PowerShell stops it.',
      'Add-Type -AssemblyName System.Windows.Forms', '$lines = @(']
      .concat(lines.map(l => "'" + l.replace(/'/g, "''") + "'"))
      .concat([')', 'Write-Host "Click the FortiGate CLI console now. Typing starts in 8 seconds..."', 'Start-Sleep -Seconds 8',
        'foreach ($l in $lines) {', "  $e = $l -replace '([+^%~(){}\\[\\]])', '{$1}'", "  [System.Windows.Forms.SendKeys]::SendWait($e + '{ENTER}')", '  Start-Sleep -Milliseconds 250', '}', 'Write-Host "Done."']).join('\r\n') + '\r\n';
  };
  return {
    q, csvCell, scrub, cliForPaste, cliTyper, FORTI_NOTE, WAN_IF, wanIf, FORTI_ROLE, fname, ifaceNames, portPlan, parentPort, portPool, isPlain, ifaceLines, dhcpLines, HANDOVER_HEAD, usable, rng, toCSV, toMarkdown, toText, toFortiOS, toPolicyFortiOS, toRemoteFortiOS, toRoutesFortiOS, routesNotes, toFortiOSRaw, toPolicyFortiOSRaw, toRemoteFortiOSRaw, fortiNotes, policyNotes, remoteNotes, cliOnly, notesOnly, dhcpId, POL_ID0, POL6_ID0, VPNPOL_ID0, dnsOf, okIp, handoverRows, handoverCells,
    docModel, toHandoverDoc, toHandoverMarkdown: toHandoverDoc, toHandoverHTML,
  };
}));
