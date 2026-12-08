/* SubnetPal sample client brief generator. Pure (no DOM). Makes a random, made-up client brief at
   Small, Medium or Large Business size, in the plain-text style Prep.readNotes reads, plus a printable
   contract page (HTML string). Same size + seed always gives the same brief.   node sample.test.js */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Sample = factory();
})(this, function () {
  'use strict';
  const SIZES = ['small', 'medium', 'large'];
  const SIZE_NAME = { small: 'Small Business', medium: 'Medium Business', large: 'Large Business' };

  // mulberry32: tiny seeded random number generator
  function rng(seed) {
    let a = seed >>> 0;
    const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return {
      next,
      int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
      pick: arr => arr[Math.floor(next() * arr.length)],
      chance: p => next() < p
    };
  }

  // Each industry: kind of site, roles (share of staff), servers, extras.
  const INDUSTRY = {
    small: [
      { type: 'physiotherapy clinic', words: ['Physio', 'Health', 'Movement'], roles: [['Clinicians', 'work in treatment rooms', .5], ['Reception and billing', 'front desk', .33], ['Owner and office manager', 'also work from home some days', .17]], servers: [['Practice management server', 'patient records and bookings', 'TCP 8443']], pay: true },
      { type: 'accounting practice', words: ['Accounting', 'Partners', 'Advisory'], roles: [['Accountants', 'client work', .6], ['Admin and reception', 'front desk', .25], ['Partners', 'also work from home', .15]], servers: [['Document server', 'client files and tax software', 'TCP 8443']], pay: false },
      { type: 'dental practice', words: ['Dental', 'Smiles', 'Dentistry'], roles: [['Dentists and hygienists', 'surgeries', .5], ['Dental assistants', 'surgeries', .25], ['Reception and billing', 'front desk', .25]], servers: [['Imaging and records server', 'X-rays and patient records', 'TCP 8443']], pay: true },
      { type: 'law firm', words: ['Legal', 'Law', 'Solicitors'], roles: [['Lawyers', 'client matters', .5], ['Paralegals and admin', 'back office', .35], ['Principals', 'also work from home', .15]], servers: [['Matter management server', 'case files', 'TCP 8443']], pay: false },
      { type: 'veterinary clinic', words: ['Vet', 'Animal Care', 'Pet Health'], roles: [['Vets and nurses', 'consult rooms', .55], ['Reception and billing', 'front desk', .3], ['Owner and practice manager', 'also work from home', .15]], servers: [['Practice management server', 'patient records and bookings', 'TCP 8443']], pay: true }
    ],
    medium: [
      { type: 'regional logistics company', words: ['Freight', 'Logistics', 'Haulage'], roles: [['Dispatch and operations', 'control room', .3], ['Warehouse staff', 'scanners and kiosks', .35], ['Finance and admin', 'office', .2], ['Managers', 'also work from home', .15]], servers: [['Warehouse management server', 'stock and orders', 'TCP 8443'], ['File server', 'shared documents', 'TCP 445'], ['Fleet tracking server', 'telematics feed', 'TCP 8080']], pay: false, iot: 'barcode scanners' },
      { type: 'private secondary school', words: ['College', 'Grammar', 'School'], roles: [['Teachers', 'classrooms', .4], ['Administration', 'front office', .15], ['Students (BYOD)', 'student wifi, internet only', .4], ['Leadership', 'also work from home', .05]], servers: [['Student records server', 'enrolments and results', 'TCP 8443'], ['File server', 'staff shares', 'TCP 445']], pay: true, iot: 'classroom displays' },
      { type: 'engineering consultancy', words: ['Engineering', 'Design', 'Consulting'], roles: [['Engineers', 'CAD and modelling', .55], ['Project managers', 'office', .15], ['Finance and admin', 'office', .15], ['Directors', 'also work from home', .15]], servers: [['CAD file server', 'drawings and models', 'TCP 445'], ['Project database', 'project tracking', 'TCP 8443'], ['Licence server', 'CAD licences', 'TCP 27000']], pay: false, iot: 'plotters' },
      { type: 'aged care provider', words: ['Care', 'Lodge', 'Aged Care'], roles: [['Nursing and care staff', 'wards and nurse stations', .55], ['Administration', 'front office', .2], ['Kitchen and maintenance', 'shared terminals', .15], ['Management', 'also work from home', .1]], servers: [['Care records server', 'resident records', 'TCP 8443'], ['File server', 'shared documents', 'TCP 445']], pay: true, iot: 'nurse-call devices' }
    ],
    large: [
      { type: 'retail group head office and distribution centre', words: ['Retail', 'Stores', 'Group'], roles: [['Head office staff', 'merchandising, finance, HR', .45], ['Distribution centre staff', 'scanners and kiosks', .3], ['Call centre', 'customer service', .15], ['Executives and managers', 'also work from home', .1]], servers: [['ERP server', 'orders, stock and finance', 'TCP 8443'], ['File server', 'shared documents', 'TCP 445'], ['Database server', 'reporting', 'TCP 1433'], ['Web shop server', 'public storefront', 'TCP 443']], pay: true, iot: 'warehouse scanners', dmz: 'Web shop server' },
      { type: 'regional hospital campus', words: ['Regional Health', 'Medical Centre', 'Hospital'], roles: [['Clinical staff', 'wards and theatres', .5], ['Administration', 'admissions and billing', .2], ['Allied health', 'clinics', .15], ['Executives and IT', 'also work from home', .15]], servers: [['Patient records server', 'electronic medical records', 'TCP 8443'], ['Imaging server', 'radiology images', 'TCP 104'], ['File server', 'shared documents', 'TCP 445'], ['Database server', 'reporting', 'TCP 1433']], pay: true, iot: 'medical devices', dmz: 'Patient portal server' },
      { type: 'manufacturing company with two buildings', words: ['Manufacturing', 'Industries', 'Works'], roles: [['Factory floor operators', 'shared terminals and HMIs', .4], ['Office and engineering', 'office building', .35], ['Sales and customer service', 'office', .15], ['Executives', 'also work from home', .1]], servers: [['ERP server', 'orders and production', 'TCP 8443'], ['File server', 'drawings and documents', 'TCP 445'], ['Database server', 'production reporting', 'TCP 1433'], ['Public website server', 'customer portal', 'TCP 443']], pay: false, iot: 'production line controllers', dmz: 'Public website server' }
    ]
  };

  const FIRST = ['Harbour', 'Summit', 'Bluegum', 'Ironbark', 'Coastal', 'Northern', 'Riverbend', 'Granite', 'Wattle', 'Kestrel', 'Banksia', 'Southern', 'Redgum', 'Pinnacle', 'Lakeside'];
  const STREET = ['George Street', 'King Road', 'Station Lane', 'Mill Street', 'Park Avenue', 'Ocean Drive', 'Industrial Way', 'High Street'];
  const SUBURB = ['Parramatta NSW 2150', 'Newcastle NSW 2300', 'Geelong VIC 3220', 'Brisbane QLD 4000', 'Perth WA 6000', 'Adelaide SA 5000', 'Wollongong NSW 2500', 'Hobart TAS 7000'];
  const PEOPLE = ['Alex Morgan', 'Sam Nguyen', 'Jordan Patel', 'Casey Brown', 'Riley Chen', 'Taylor Singh', 'Morgan Lee', 'Jamie Walker'];
  const ENGINEERS = ['Priya Raman', 'Chris Dalton', 'Mei Tan', 'Luke Fraser'];
  const ISP = ['NBN business fibre', 'business fibre', 'fixed wireless business service', 'business-grade ethernet'];

  const round5 = n => Math.max(5, Math.ceil(n / 5) * 5);

  function generate(size, seed) {
    if (SIZES.indexOf(size) < 0) size = 'small';
    seed = (seed == null ? Math.floor(Math.random() * 4294967295) : seed) >>> 0;
    const r = rng(seed ^ (SIZES.indexOf(size) * 7919));
    const ind = r.pick(INDUSTRY[size]);
    const first = r.pick(FIRST), word = r.pick(ind.words);
    const name = first + ' ' + word;
    const staff = size === 'small' ? r.int(8, 22) : size === 'medium' ? r.int(45, 140) : r.int(220, 520);
    const roles = ind.roles.map(([n, d, f]) => ({ name: n, desc: d, count: Math.max(1, Math.round(staff * f)) }));
    const student = roles.find(x => /BYOD/.test(x.name));
    const internalStaff = roles.reduce((s, x) => s + (x === student ? 0 : x.count), 0);
    const visitors = size === 'small' ? r.int(15, 40) : size === 'medium' ? r.int(40, 120) : r.int(100, 300);
    const wanCount = size === 'small' ? 1 : 2;
    const wanKind = r.pick(ISP);
    const wanMode = size === 'small' ? 'DHCP from the ISP' : r.pick(['static address, /29 block from the ISP', 'DHCP from the ISP']);
    const remoteN = size === 'small' ? r.int(1, 3) : size === 'medium' ? r.int(5, 15) : r.int(30, 80);
    const siteVpn = size !== 'small' && r.chance(size === 'large' ? 1 : .5);
    const branch = siteVpn ? r.pick(['a branch office (about ' + r.int(8, 25) + ' staff)', 'a second depot (about ' + r.int(10, 30) + ' staff)']) : '';

    const dev = [];
    dev.push(Math.round(internalStaff * 1.0) + ' staff PCs and laptops');
    if (size !== 'small') dev.push(Math.round(internalStaff * .25) + ' tablets and mobile devices');
    dev.push((size === 'small' ? r.int(1, 2) : size === 'medium' ? r.int(4, 8) : r.int(12, 24)) + ' office printers (print and scan-to-folder)');
    if (ind.pay) dev.push((size === 'small' ? 2 : size === 'medium' ? r.int(3, 6) : r.int(10, 20)) + ' EFTPOS card terminals');
    if (ind.iot) dev.push((size === 'medium' ? r.int(10, 30) : r.int(40, 120)) + ' ' + ind.iot);
    dev.push((size === 'small' ? r.int(2, 4) : size === 'medium' ? r.int(6, 14) : r.int(20, 40)) + ' wireless access points (staff and guest SSIDs)');
    if (size === 'large') dev.push(r.int(40, 90) + ' IP phones and ' + r.int(30, 80) + ' CCTV cameras');
    const num = s => +/^\d+/.exec(s)[0];
    const printers = num(dev.find(x => /printers/.test(x))), payTerms = ind.pay ? num(dev.find(x => /EFTPOS/.test(x))) : 0;
    const iotN = ind.iot ? num(dev.find(x => x.indexOf(ind.iot) > 0)) : 0;
    const aps = num(dev.find(x => /access points/.test(x)));

    // VLANs. Each has a role key so the flows below can refer to it.
    const v = [];
    const add = (id, nm, key, members, n) => v.push({ id, name: nm, key, members, size: round5(n) });
    add(10, 'Staff', 'staff', 'staff PCs, laptops' + (size === 'small' ? ', tablets' : ', tablets and phones'), (internalStaff + (size === 'small' ? 0 : Math.round(internalStaff * .25))) * 1.2);
    add(20, 'Servers', 'servers', ind.servers.map(s => s[0]).join(', '), ind.servers.length + (size === 'small' ? 4 : 8));
    add(30, 'Printers', 'printers', 'office printers', printers + 4);
    add(40, 'Guest', 'guest', (student ? 'student and ' : '') + 'guest wifi, internet only', student ? student.count + visitors : visitors);
    if (ind.pay) add(50, 'Payments', 'pay', 'EFTPOS terminals', payTerms + 2);
    if (size === 'large') add(60, 'Voice', 'voice', 'IP phones', 120);
    if (ind.iot) add(70, 'IoT', 'iot', ind.iot, iotN * 1.2);
    if (size === 'large') add(75, 'CCTV', 'cctv', 'cameras and recorder', 120);
    if (ind.dmz) add(80, 'DMZ', 'dmz', ind.dmz + ' (public)', 10);
    add(99, 'Mgmt', 'mgmt', 'FortiGate, switches, ' + aps + ' access points, IT admin laptop', aps + (size === 'small' ? 8 : 20));
    const nm = key => (v.find(x => x.key === key) || {}).name;
    const has = key => !!v.find(x => x.key === key);

    // Flows. Default is deny; only these are allowed.
    const f = [];
    const F = t => f.push(t);
    F('Staff -> Internet: allow web, DNS, HTTPS with web filter and antivirus; NAT out ' + (wanCount > 1 ? 'both WAN ports' : 'port1'));
    F('Staff -> Servers: allow ' + ind.servers.map(s => s[2]).filter((x, i, a) => a.indexOf(x) === i).join(' and ') + ' only');
    F('Staff -> Printers: allow print (TCP 9100, IPP 631)');
    F('Printers -> Servers: allow SMB for scan-to-folder');
    F('Printers -> Internet: deny');
    F('Servers -> Internet: allow HTTPS, DNS, NTP for updates and cloud backup');
    F('Guest -> Internet: allow web and DNS only, web filter on');
    F('Guest -> All internal VLANs: deny');
    if (has('pay')) F('Payments -> Internet: allow HTTPS (TCP 443) and DNS only to the payment provider');
    if (has('voice')) F('Voice -> Internet: allow SIP and RTP to the voice provider only');
    if (has('iot')) F('IoT -> Servers: allow TCP 8443 only; IoT -> Internet: deny');
    if (has('cctv')) F('CCTV -> Servers: allow RTSP (TCP 554) to the recorder; CCTV -> Internet: deny');
    if (has('dmz')) F('Internet -> DMZ: allow HTTPS (TCP 443) to the public server only; DMZ -> Servers: deny');
    F('Staff -> Mgmt: deny (ping only)');
    F('Mgmt -> Servers, Printers: allow RDP (TCP 3389) and HTTPS for admin');
    F('VPN users -> Servers: allow ' + ind.servers.map(s => s[2]).filter((x, i, a) => a.indexOf(x) === i).join(' and ') + '; no printers');
    if (siteVpn) F('Branch -> Servers: allow ' + ind.servers[0][2] + ' and SMB over the site-to-site VPN; no Mgmt');

    // Done-when checks
    const d = [];
    d.push('A guest phone gets internet but cannot ping any staff, server or printer');
    d.push('A staff PC opens the ' + ind.servers[0][0].toLowerCase() + ' (' + ind.servers[0][2].replace('TCP ', '') + ') and browses the web');
    if (has('pay')) d.push('An EFTPOS terminal reaches the provider on 443 and nothing else');
    d.push('A printer scans to the server but cannot reach the internet');
    d.push('A VPN user opens the ' + ind.servers[0][0].toLowerCase() + ' from home but cannot reach a printer');
    d.push('FortiGate admin login fails from Staff and WAN, works from Mgmt with MFA');
    if (wanCount > 1) d.push('Pulling the primary WAN cable moves internet traffic to the second line within a few seconds');
    if (siteVpn) d.push('The branch tunnel is up and a branch PC reaches the ' + ind.servers[0][0].toLowerCase());
    d.push('Forward traffic log shows the denies above, and the config backup file exists');

    const admins = size === 'small' ? ['Owner (read-only wanted)', 'One outside IT contractor (full access)'] : size === 'medium' ? ['IT manager (super_admin)', 'Outside IT contractor (super_admin)', 'Service desk (read-only profile)'] : ['Network team (super_admin, 3 people)', 'Security team (read-only and log access, 4 people)', 'Outside IT contractor (limited profile)'];
    const logDays = size === 'small' ? 30 : size === 'medium' ? 90 : 180;
    const contact = r.pick(PEOPLE), engineer = r.pick(ENGINEERS);
    const slug = (first + word).toLowerCase().replace(/[^a-z]/g, '');
    const d0 = new Date(Date.UTC(2027, r.int(0, 11), r.int(1, 28)));
    const sub = r.pick(SUBURB);
    const details = {
      contact, phone: '02 5550 ' + String(r.int(1000, 9999)), email: contact.split(' ')[0].toLowerCase() + '@' + slug + '.example',
      address: r.int(1, 240) + ' ' + r.pick(STREET) + ', ' + sub,
      date: d0.toISOString().slice(0, 10), engineer
    };

    const L = [];
    L.push('CLIENT BRIEF: ' + name + ' (fictional)', '');
    L.push(name + ' is a ' + staff + '-person ' + ind.type + (size === 'large' ? ' across one campus' : ' in ' + (size === 'small' ? 'one rented shopfront' : 'one site')) + '. They want a new FortiGate (FortiOS 8) as the only firewall. '
      + (wanCount > 1 ? 'port1 is the WAN: primary ' + wanKind + ' (' + wanMode + '), and port2 is a second WAN with a backup service.' : 'port1 is the WAN: one ' + wanKind + ' line, ' + wanMode + '.') + ' Nothing is built yet.', '');
    L.push('PEOPLE (user groups)');
    roles.forEach(x => L.push('- ' + x.name + ': ' + x.count + ', ' + x.desc));
    L.push('- Visitors: guests on wifi, up to ' + visitors + ' phones', '');
    L.push('DEVICES'); dev.forEach(x => L.push('- ' + x)); L.push('');
    L.push('SERVERS'); ind.servers.forEach(s => L.push('- ' + s[0] + ': ' + s[1] + ', ' + s[2])); L.push('');
    L.push('ADMINS'); admins.forEach(x => L.push('- ' + x)); L.push('');
    L.push('NETWORK NEEDS (separate VLANs so sensitive data stays away from guests; pick the subnets yourself)');
    v.forEach(x => L.push('- VLAN ' + x.id + ' ' + x.name + ': ' + x.members + '. Size for ' + x.size));
    L.push('');
    L.push('FLOWS (who, what, how). Default is deny. Allow only these.');
    f.forEach((x, i) => L.push((i + 1) + '. ' + x));
    L.push('');
    L.push('ADMIN');
    L.push('Admin login only from the Mgmt VLAN, never from the WAN. All admins need MFA. Nightly config backup; time from NTP; logs kept ' + logDays + ' days.' + (size === 'large' ? ' Logs also sent to a syslog server.' : ''));
    L.push('');
    L.push('REMOTE VPN');
    L.push(remoteN + ' users on FortiClient. Split tunnel: only the Servers VLAN goes through the tunnel. MFA with FortiToken. They reach the servers only, no printers.');
    if (siteVpn) { L.push('', 'SITE VPN'); L.push('Site-to-site IPsec tunnel to ' + branch + '. Branch traffic to the Servers VLAN only.'); }
    L.push('');
    L.push('DONE WHEN (prove it)'); d.forEach(x => L.push('- ' + x));
    const text = L.join('\n') + '\n';

    return {
      size, seed, sizeName: SIZE_NAME[size], name, type: ind.type, staff, visitors, roles, devices: dev, servers: ind.servers,
      admins, vlans: v, flows: f, logDays, remote: remoteN, wanCount, wanKind, wanMode, siteVpn, branch, done: d,
      details, site: sub.replace(/\s+[A-Z]{2,3}\s+\d+$/, ''), text
    };
  }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Printable client contract page: Print > Save as PDF in the browser. Everything is escaped.
  function contractHtml(b) {
    const li = a => '<ul>' + a.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    const rows = (h, r) => '<table><thead><tr>' + h.map(x => '<th>' + esc(x) + '</th>').join('') + '</tr></thead><tbody>' + r.map(c => '<tr>' + c.map(x => '<td>' + esc(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    const d = b.details;
    return '<article class="contract">'
      + '<p class="ctag">SAMPLE ONLY. Made-up client for testing SubnetPal. Not a real contract.</p>'
      + '<h1>Network Security Services Agreement</h1>'
      + '<p class="cmeta">' + esc(b.sizeName) + ' sample · Reference SP-' + String(b.seed % 100000).padStart(5, '0') + ' · Date ' + esc(d.date) + '</p>'
      + '<h2>1. Parties</h2>' + rows(['', 'Client', 'Supplier'], [['Name', b.name + ' (fictional)', 'Example Network Services Pty Ltd'], ['Contact', d.contact + ', ' + d.phone, d.engineer + ', engineer'], ['Email', d.email, 'support@example-network.example'], ['Site', d.address, 'Remote and on-site']])
      + '<h2>2. Background</h2><p>' + esc(b.name) + ' is a ' + esc(String(b.staff)) + '-person ' + esc(b.type) + '. The Client wants a new FortiGate (FortiOS 8) as its only firewall. '
      + (b.wanCount > 1 ? 'Internet comes from two lines: a primary ' + esc(b.wanKind) + ' (' + esc(b.wanMode) + ') on port1 and a backup service on port2.' : 'Internet comes from one ' + esc(b.wanKind) + ' line on port1 (' + esc(b.wanMode) + ').') + ' Nothing is built yet.</p>'
      + '<h2>3. People and devices</h2>' + rows(['Group', 'Users', 'Notes'], b.roles.map(x => [x.name, String(x.count), x.desc]).concat([['Visitors', 'up to ' + b.visitors, 'guest wifi']])) + li(b.devices)
      + '<h2>4. Servers</h2>' + rows(['Server', 'Purpose', 'Port'], b.servers.map(s => [s[0], s[1], s[2]]))
      + '<h2>5. Networks (VLANs)</h2><p>The Supplier chooses the address ranges.</p>' + rows(['VLAN', 'Name', 'Contains', 'Size for'], b.vlans.map(x => [String(x.id), x.name, x.members, String(x.size)]))
      + '<h2>6. Traffic rules</h2><p>Default is deny. Allow only these flows.</p><ol>' + b.flows.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>'
      + '<h2>7. Administration</h2>' + li(b.admins) + '<p>Admin login only from the Mgmt VLAN, never from the WAN. All admins need MFA. Nightly config backup, time from NTP, logs kept ' + esc(String(b.logDays)) + ' days.</p>'
      + '<h2>8. Remote access</h2><p>' + esc(String(b.remote)) + ' users on FortiClient. Split tunnel: only the Servers VLAN goes through the tunnel. MFA with FortiToken. They reach the servers only, no printers.</p>'
      + (b.siteVpn ? '<h2>9. Site VPN</h2><p>Site-to-site IPsec tunnel to ' + esc(b.branch) + '. Branch traffic to the Servers VLAN only.</p>' : '')
      + '<h2>' + (b.siteVpn ? '10' : '9') + '. Acceptance (done when)</h2>' + li(b.done)
      + '<h2>Signatures</h2><div class="csign"><div><span></span>' + esc(d.contact) + ', ' + esc(b.name) + '</div><div><span></span>' + esc(d.engineer) + ', Example Network Services</div></div>'
      + '</article>';
  }

  return { SIZES, SIZE_NAME, generate, contractHtml, rng };
});
