/* SubnetPal - suggested static routes: default route per WAN, blackhole for the unused office block, VPN pool. Pure, no DOM. window.Routes / Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calc.js'), require('./remote.js'));
  else root.Routes = factory(root.Calc, root.Remote);
}(typeof self !== 'undefined' ? self : this, function (Calc, Remote) {
  'use strict';

  const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const okIp = s => { const m = IPV4.exec(String(s || '').trim()); return !!m && m.slice(1).every(x => Number(x) <= 255); };
  const gwOf = (project, key) => { const v = String(((project && project.routes) || {})[key] || '').trim(); return okIp(v) ? v : ''; };
  // Internet-facing ports. project.wanPort wins (e.g. "port1", "wan1"); dual WAN adds the next number (port1 -> port2).
  // Auto: with "LAN ports available" named portN (a VM, or a model without wan ports) WAN is port1, so LAN networks start at port2.
  // Otherwise wan1 / wan2 (desktop models). A WAN port inside the pool is reserved and never handed to a LAN network.
  function wanIfs(project) {
    const dual = !!(project && project.intake && project.intake.dualWan);
    const set = String((project && project.wanPort) || '').trim().replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 15);
    const n = Math.min(48, Math.max(0, Math.floor(Number(project && project.portCount)) || 8));   // empty = 8 ports, same default as format.js
    const pre = String((project && project.portPrefix && String(project.portPrefix).trim()) || 'port');
    const first = set || (n && pre === 'port' ? 'port1' : 'wan1');
    const m = /^(.*?)(\d+)$/.exec(first);
    return dual ? [first, m ? m[1] + (Number(m[2]) + 1) : 'wan2'] : [first];
  }
  // WAN address per link: a static ISP address "a.b.c.d/nn" (key ip1 / ip2), else DHCP from the ISP.
  function wanAddr(project, n) {
    const v = String((((project && project.routes) || {})['ip' + n]) || '').trim(), m = /^([\d.]+)\/(\d{1,2})$/.exec(v);
    if (!m || !okIp(m[1]) || Number(m[2]) < 8 || Number(m[2]) > 30) return { mode: 'dhcp' };
    return { mode: 'static', ip: m[1], mask: Calc.intToIp(Calc.prefixToMask(Number(m[2]))), cidr: v };
  }
  // FGT-01: dual WAN = both ports as members of the SD-WAN zone, primary preferred by member priority, link health by a performance SLA.
  // Sources (FortiOS admin guide 8.0.2 "Configuring SD-WAN in the CLI"; Fortinet KB "Configuring basic SD-WAN for Internet-facing links" (7.4+) and
  // "Assigning priority to SD-WAN members for default static routing", lower priority = preferred). NOT run on a FortiGate: see README.
  const SDWAN_ZONE = 'virtual-wan-link', HC_NAME = 'SP_Internet', HC_SERVERS = ['1.1.1.1', '8.8.8.8'], PRIO = [1, 10];
  const dualOf = project => !!(project && project.intake && project.intake.dualWan);
  // The interface name internet policies use: the SD-WAN zone with two lines (a member port cannot be used in a policy), else the WAN port.
  const inetIf = project => (dualOf(project) ? SDWAN_ZONE : wanIfs(project)[0]);
  // -> null (single WAN) or { zone, hc, servers, members:[{ seq, iface, mode, gateway, priority }], missing:[iface], ready }
  function sdwan(project) {
    if (!dualOf(project)) return null;
    const members = wanIfs(project).map((iface, i) => {
      const a = wanAddr(project, i + 1);
      return { seq: i + 1, iface, mode: a.mode, gateway: a.mode === 'static' ? gwOf(project, 'gw' + (i + 1)) : '', priority: PRIO[i] };
    });
    const missing = members.filter(m => m.mode === 'static' && !m.gateway).map(m => m.iface);
    return { zone: SDWAN_ZONE, hc: HC_NAME, servers: HC_SERVERS.slice(), members, missing, ready: !missing.length };
  }
  // CLI lines for the SD-WAN block (main snippet, straight after the interfaces). Old SubnetPal default routes 101/102 are deleted first because a
  // port that a route or policy still uses cannot become a member. Nothing is written while a static WAN still needs its gateway.
  function sdwanLines(project) {
    const sw = sdwan(project); if (!sw) return [];
    const L = ['', `# SD-WAN (dual WAN): ${sw.members.map(m => m.iface).join(' and ')} join the "${sw.zone}" zone. ${sw.members[0].iface} is preferred (member priority ${PRIO[0]}; lower wins), ${sw.members[1].iface} takes over (priority ${PRIO[1]}). The performance SLA "${sw.hc}" pings ${sw.servers.join(' and ')} out of each line; a line that stops answering is taken out of the routing table even if its link light is on, and put back when it answers again. Internet policies use the zone, never a member port.`,
      '# Order matters: a port cannot join SD-WAN while a policy or route still names it. Check first: diagnose sys checkused system.interface.name ' + sw.members[0].iface + ' (repeat for ' + sw.members[1].iface + '). Delete or edit what it lists (factory default route, old internet policies), then paste. Back up the config first.',
      '# DHCP lines: no gateway is set, so the member uses the gateway learned from the ISP ("Dynamic" in the GUI). Static lines use the gateway entered in Suggested static routes.',
      '# NOT VERIFIED on a FortiGate: written from the FortiOS 8.0.2 admin guide and Fortinet KB articles. Test failover before handover (unplug the primary, then block its upstream with the cable still in).'];
    L.push('# Failover test plan (expected results are what the documentation predicts, not a test result):', ...failoverPlan(project).map((t, i) => `#   ${i + 1}. ${t.name}: ${t.how} Expect: ${t.expect}.`));
    if (!sw.ready) { L.push(`# SD-WAN block NOT added: enter the ISP gateway for ${sw.missing.join(' and ')} (static address) in Suggested static routes. Until then internet policies point at "${sw.zone}" with no members, so no internet traffic passes.`); return L; }
    L.push('config router static', '    delete 101', '    delete 102', 'end',
      'config system sdwan', '    set status enable', '    config members');
    sw.members.forEach(m => L.push(`        edit ${m.seq}`, `            set interface "${m.iface}"`, `            set zone "${sw.zone}"`, ...(m.gateway ? [`            set gateway ${m.gateway}`] : []), `            set priority ${m.priority}`, '        next'));
    L.push('    end', '    config health-check', `        edit "${sw.hc}"`, `            set server ${sw.servers.map(x => '"' + x + '"').join(' ')}`, `            set members ${sw.members.map(m => m.seq).join(' ')}`, '            set update-static-route enable', '        next', '    end', 'end');
    return L;
  }
  // Expected path per scenario, from the documented behaviour (update-static-route removes a dead member's route; lowest member priority wins).
  // A model for the test plan and the handover, NOT evidence: each row must be tested on the real FortiGate.
  // health: { [iface]: { link: bool, upstream: bool } } -> iface carrying internet traffic, or '' (none).
  function expectPath(sw, health) {
    if (!sw) return '';
    const alive = sw.members.filter(m => { const h = (health || {})[m.iface] || {}; return h.link !== false && h.upstream !== false; }).sort((a, b) => a.priority - b.priority);
    return alive.length ? alive[0].iface : '';
  }
  function failoverPlan(project) {
    const sw = sdwan(project); if (!sw) return [];
    const [p, b] = sw.members.map(m => m.iface), H = (pl, pu, bl, bu) => ({ [p]: { link: pl, upstream: pu }, [b]: { link: bl, upstream: bu } });
    const row = (name, how, h, extra) => ({ name, how, expect: (expectPath(sw, h) ? 'Internet via ' + expectPath(sw, h) : 'No internet; office networks still reach each other') + (extra ? '. ' + extra : '') });
    return [
      row('Both lines up', 'Normal state. diagnose sys sdwan health-check: both alive.', H(true, true, true, true), 'Only one 0.0.0.0/0 is active (priority ' + PRIO[0] + ' wins)'),
      row('Primary link down', 'Unplug ' + p + '.', H(false, true, true, true)),
      row('Primary upstream down, link still up', 'Leave ' + p + ' plugged in, unplug the ISP router\'s own uplink (or block ' + sw.servers.join(' and ') + ' upstream).', H(true, false, true, true), 'Detected by the SLA after about failtime x interval'),
      row('Secondary down', 'Unplug ' + b + ' with ' + p + ' healthy.', H(true, true, false, true), 'No change for users'),
      row('Primary recovers', 'Plug ' + p + ' back in.', H(true, true, true, true), 'Moves back after the recovery time; existing sessions may stay on ' + b + ' until they end'),
      row('Both down', 'Unplug both.', H(false, false, false, false), 'Internal policies are unchanged by SD-WAN'),
      row('Re-paste', 'Paste the main and routes snippets again.', H(true, true, true, true), 'Same members, SLA and route 101 (fixed IDs); nothing is duplicated'),
    ];
  }
  const split = cidr => { const p = Calc.parseCidr(cidr); return p.error ? null : { net: Calc.intToIp(p.start), mask: Calc.intToIp(Calc.prefixToMask(p.prefix)) }; };

  // Every route this plan suggests. on = ticked (the engineer's choice wins over the default).
  // -> [{ id, title, dst, dstMask, cidr, device, gwKey, gateway, distance, blackhole, def, on, reason }]
  function suggest(result, project) {
    if (!result || !result.ok) return [];
    const it = (project && project.intake) || {}, sel = ((project && project.routes) || {}).sel || {};
    const out = [], wan = wanIfs(project), dhcp1 = wanAddr(project, 1).mode === 'dhcp' && !gwOf(project, 'gw1');
    const add = r => { r.on = typeof sel[r.id] === 'boolean' ? sel[r.id] : r.def; out.push(r); };
    const sw = sdwan(project);
    if (sw) add({ id: 'sdwan', seq: 101, title: `Default route via the SD-WAN zone ${sw.zone}`, dst: '0.0.0.0', dstMask: '0.0.0.0', cidr: '0.0.0.0/0', device: sw.zone, gwKey: '', gateway: '', distance: 10, blackhole: false, sdwan: true, def: true,
      reason: `One default route for both lines. It uses each member's gateway; ${sw.members[0].iface} is preferred by member priority, and the SLA "${sw.hc}" removes a line that stops answering. Paste the main snippet (it creates the members) first.` });
    else add({ id: 'def1', seq: 101, title: `Default route out ${wan[0]}`, dst: '0.0.0.0', dstMask: '0.0.0.0', cidr: '0.0.0.0/0', device: wan[0], gwKey: 'gw1', gateway: gwOf(project, 'gw1'), distance: 10, blackhole: false, def: !dhcp1,
      reason: dhcp1 ? 'Not needed while the WAN uses DHCP: the ISP hands out the default route. Enter a static WAN address and gateway to add it.' : 'Sends everything that is not an office network to the internet provider. A factory unit may already have one (check: show router static).' });
    const par = split(result.parent.cidr);
    if (par) add({ id: 'bh', seq: 103, title: `Blackhole for ${result.parent.cidr}`, dst: par.net, dstMask: par.mask, cidr: result.parent.cidr, device: '', gwKey: '', gateway: '', distance: 254, blackhole: true, def: true,
      reason: 'Traffic for unused office addresses is dropped instead of leaking out the default route. Real networks are more specific, so they always win.' });
    const pool = Remote.plan(result, project);
    if (pool && pool.ok && pool.where === 'separate') add({ id: 'vpn', seq: 104, title: `Blackhole for VPN pool ${pool.cidr}`, dst: pool.network, dstMask: pool.netmask, cidr: pool.cidr, device: '', gwKey: '', gateway: '', distance: 254, blackhole: true, def: true,
      reason: 'The VPN pool sits outside the office block, so the block blackhole does not cover it. This stops pool traffic going out the internet when no tunnel is up.' });
    return out;
  }

  // CLI lines (no header). Routes that still need a gateway are written as comments so a paste never half-applies.
  function lines(result, project) {
    const on = suggest(result, project).filter(r => r.on);
    if (!on.length) return [];
    const L = ['# Static routes use fixed IDs (101 and up), so pasting twice overwrites. Check first for clashes: show router static.'];
    if (dualOf(project)) L.push('# DUAL WAN: one default route to the SD-WAN zone "' + SDWAN_ZONE + '". The SD-WAN block above it removes old routes 101/102 and creates the members; without members this route does nothing.');
    const missing = [], body = [];
    on.forEach(r => {
      const cm = `        set comment ${JSON.stringify(('SubnetPal ' + r.title).slice(0, 255))}`;
      if (!r.blackhole && !r.gateway && !r.sdwan) { missing.push(r.title); return; }
      body.push(...(r.sdwan ? [`    edit ${r.seq}`, `        set dst ${r.dst} ${r.dstMask}`, `        set sdwan-zone "${r.device}"`, `        set distance ${r.distance}`, cm, '    next'] : r.blackhole
        ? [`    edit ${r.seq}`, `        set dst ${r.dst} ${r.dstMask}`, '        set blackhole enable', `        set distance ${r.distance}`, cm, '    next']
        : [`    edit ${r.seq}`, `        set dst ${r.dst} ${r.dstMask}`, `        set gateway ${r.gateway}`, `        set device "${r.device}"`, `        set distance ${r.distance}`, cm, '    next']));
    });
    if (missing.length) L.push('# Not added until the ISP gateway is entered: ' + missing.join('; ') + '.');
    if (!body.length) return L;
    L.push('config router static', ...body, 'end');
    return L;
  }

  // Plain sentences for the client report.
  function summary(result, project) {
    return suggest(result, project).filter(r => r.on).map(r => r.sdwan ? `${r.title} (${r.cidr}, distance ${r.distance}): ${r.reason}` : r.blackhole
      ? `${r.title} (${r.cidr}, distance ${r.distance}): ${r.reason}`
      : `${r.title} (${r.cidr} via ${r.gateway || 'ISP gateway to be entered'}, distance ${r.distance}): ${r.reason}`);
  }

  return { suggest, lines, summary, okIp, wanIfs, wanAddr, sdwan, sdwanLines, inetIf, SDWAN_ZONE, expectPath, failoverPlan };
}));
