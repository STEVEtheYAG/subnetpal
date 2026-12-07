/* SubnetPal - address classification for parent blocks (IPv4) and site prefixes (IPv6). Pure, no DOM. window.AddrClass / Node.
   Source: IANA IPv4 and IPv6 Special-Purpose Address Registries (RFC 6890 and updates, incl. RFC 9637 3fff::/20) plus the IANA multicast
   and IPv6 address-space registries. The registry copies are in tests/data and tests/oracle/addr_oracle.py cross-checks this file.
   The WHOLE block is checked, not its first address: a block that contains any unusable range is unusable.
   kind: invalid (not usable for a LAN plan) > special (usable but needs care) > lab (documentation/benchmarking, fine for a lab only)
         > public (outside private space: confirm it is yours) > private (ordinary private/local space). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AddrClass = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RANK = { invalid: 4, special: 3, lab: 2, public: 1, private: 0 };
  const W = { invalid: 'error', special: 'warn', lab: 'warn', public: 'warn', private: '' };

  // [cidr, kind, name, why]
  const R4 = [
    ['0.0.0.0/8', 'invalid', 'This network (0.0.0.0/8)', 'is "this network", only valid as a source address while a device has no address yet.'],
    ['127.0.0.0/8', 'invalid', 'Loopback (127.0.0.0/8)', 'is loopback space and never leaves a device.'],
    ['169.254.0.0/16', 'invalid', 'Link-local (169.254.0.0/16)', 'is link-local space (self-assigned addresses) and is not routed.'],
    ['192.0.0.0/24', 'invalid', 'IETF protocol assignments (192.0.0.0/24)', 'is reserved for IETF protocol assignments.'],
    ['192.31.196.0/24', 'invalid', 'AS112-v4 (192.31.196.0/24)', 'is a public anycast service block.'],
    ['192.52.193.0/24', 'invalid', 'AMT (192.52.193.0/24)', 'is a public anycast service block.'],
    ['192.88.99.0/24', 'invalid', '6to4 relay anycast (192.88.99.0/24)', 'is deprecated 6to4 relay space.'],
    ['192.175.48.0/24', 'invalid', 'AS112 delegation (192.175.48.0/24)', 'is a public anycast service block.'],
    ['224.0.0.0/4', 'invalid', 'Multicast (224.0.0.0/4)', 'is multicast space, which cannot be used for hosts.'],
    ['240.0.0.0/4', 'invalid', 'Reserved (240.0.0.0/4)', 'is reserved for future use and unusable on most equipment.'],
    ['255.255.255.255/32', 'invalid', 'Limited broadcast (255.255.255.255)', 'is the limited broadcast address.'],
    ['100.64.0.0/10', 'special', 'Shared address space (100.64.0.0/10)', 'is carrier-grade NAT space (RFC 6598). It can clash with an ISP or carrier network, so use it only when the client knows it is free.'],
    ['192.0.2.0/24', 'lab', 'Documentation TEST-NET-1 (192.0.2.0/24)', 'is reserved for documentation and examples and must not be routed. Fine for a lab only.'],
    ['198.51.100.0/24', 'lab', 'Documentation TEST-NET-2 (198.51.100.0/24)', 'is reserved for documentation and examples and must not be routed. Fine for a lab only.'],
    ['203.0.113.0/24', 'lab', 'Documentation TEST-NET-3 (203.0.113.0/24)', 'is reserved for documentation and examples and must not be routed. Fine for a lab only.'],
    ['198.18.0.0/15', 'lab', 'Benchmarking (198.18.0.0/15)', 'is reserved for network benchmarking and is not meant for production. Fine for a lab only.'],
    ['10.0.0.0/8', 'private', 'Private (10.0.0.0/8)', 'is private space (RFC 1918).'],
    ['172.16.0.0/12', 'private', 'Private (172.16.0.0/12)', 'is private space (RFC 1918).'],
    ['192.168.0.0/16', 'private', 'Private (192.168.0.0/16)', 'is private space (RFC 1918).'],
  ];
  // Sub-blocks of the above that the registry lists separately (kept so the table matches the registry row for row; all are invalid inside 192.0.0.0/24).
  const R4_SUB = [['0.0.0.0/32', 'invalid'], ['192.0.0.0/29', 'invalid'], ['192.0.0.8/32', 'invalid'], ['192.0.0.9/32', 'invalid'], ['192.0.0.10/32', 'invalid'], ['192.0.0.170/32', 'invalid'], ['192.0.0.171/32', 'invalid'], ['192.88.99.2/32', 'invalid']];

  const R6 = [
    ['::1/128', 'invalid', 'Loopback (::1)', 'is the loopback address.'],
    ['::/128', 'invalid', 'Unspecified (::)', 'is the unspecified address.'],
    ['::ffff:0:0/96', 'invalid', 'IPv4-mapped (::ffff:0:0/96)', 'is IPv4-mapped space and is not a real network.'],
    ['64:ff9b::/96', 'invalid', 'NAT64 (64:ff9b::/96)', 'is the NAT64 translation prefix.'],
    ['64:ff9b:1::/48', 'invalid', 'Local NAT64 (64:ff9b:1::/48)', 'is local-use NAT64 translation space.'],
    ['100::/64', 'invalid', 'Discard-only (100::/64)', 'is the discard-only block: traffic to it is dropped.'],
    ['100:0:0:1::/64', 'invalid', 'Dummy prefix (100:0:0:1::/64)', 'is a dummy prefix.'],
    ['2001::/23', 'invalid', 'IETF protocol assignments (2001::/23)', 'is reserved for IETF protocol assignments.'],
    ['2001::/32', 'invalid', 'Teredo (2001::/32)', 'is Teredo tunnel space.'],
    ['2001:1::1/128', 'invalid', 'Port Control Protocol anycast', 'is an anycast service address.'],
    ['2001:1::2/128', 'invalid', 'TURN anycast', 'is an anycast service address.'],
    ['2001:1::3/128', 'invalid', 'DNS-SD SRP anycast', 'is an anycast service address.'],
    ['2001:3::/32', 'invalid', 'AMT (2001:3::/32)', 'is a public anycast service block.'],
    ['2001:4:112::/48', 'invalid', 'AS112-v6 (2001:4:112::/48)', 'is a public anycast service block.'],
    ['2001:10::/28', 'invalid', 'Deprecated ORCHID (2001:10::/28)', 'is deprecated space.'],
    ['2001:20::/28', 'invalid', 'ORCHIDv2 (2001:20::/28)', 'is identifier space and is not for networks.'],
    ['2001:30::/28', 'invalid', 'Drone Remote ID (2001:30::/28)', 'is identifier space and is not for networks.'],
    ['2002::/16', 'invalid', '6to4 (2002::/16)', 'is 6to4 transition space (deprecated).'],
    ['2620:4f:8000::/48', 'invalid', 'AS112 delegation (2620:4f:8000::/48)', 'is a public anycast service block.'],
    ['5f00::/16', 'invalid', 'SRv6 SIDs (5f00::/16)', 'is Segment Routing SID space.'],
    ['fe80::/10', 'invalid', 'Link-local (fe80::/10)', 'is link-local space and is not routed.'],
    ['ff00::/8', 'invalid', 'Multicast (ff00::/8)', 'is multicast space, which cannot be used for hosts.'],
    ['fc00::/8', 'special', 'ULA, L=0 (fc00::/8)', 'is Unique-Local space with the local bit unset, which RFC 4193 leaves undefined. Use fd00::/8.'],
    ['2001:db8::/32', 'lab', 'Documentation (2001:db8::/32)', 'is reserved for documentation and examples and must not be routed. Fine for a lab only.'],
    ['3fff::/20', 'lab', 'Documentation (3fff::/20)', 'is the newer documentation prefix (RFC 9637) and must not be routed. Fine for a lab only.'],
    ['2001:2::/48', 'lab', 'Benchmarking (2001:2::/48)', 'is reserved for network benchmarking and is not meant for production. Fine for a lab only.'],
    ['fc00::/7', 'private', 'Unique-Local (fc00::/7)', 'is Unique-Local space (private).'],
  ];
  // Small private parsers so this file stands alone (calc.js and calc6.js both use it).
  const ip4 = t => t.split('.').reduce((n, x) => n * 256 + Number(x), 0);
  const ip6 = t => {
    const dbl = t.split('::'), grp = x => (x === '' ? [] : x.split(':')), head = grp(dbl[0]), tail = dbl.length === 2 ? grp(dbl[1]) : [];
    const all = head.concat(new Array(8 - head.length - tail.length).fill('0'), tail); let v = 0n;
    all.forEach(g => { v = (v << 16n) | BigInt(parseInt(g, 16)); }); return v;
  };
  const parse4 = c => { const m = /^([\d.]+)\/(\d+)$/.exec(c), prefix = Number(m[2]), size = Math.pow(2, 32 - prefix), start = Math.floor(ip4(m[1]) / size) * size; return { cidr: c, start, end: start + size - 1, prefix }; };
  const parse6 = c => {            // any prefix length
    const m = /^([^/]+)\/(\d+)$/.exec(c), ip = ip6(m[1]), prefix = Number(m[2]), host = (1n << BigInt(128 - prefix)) - 1n;
    return { cidr: c, start: ip & ~host & ((1n << 128n) - 1n), end: (ip & ~host & ((1n << 128n) - 1n)) | host, prefix };
  };
  const BLOCKS4 = R4.map(r => Object.assign(parse4(r[0]), { kind: r[1], name: r[2], why: r[3] })).concat(R4_SUB.map(r => Object.assign(parse4(r[0]), { kind: r[1], name: r[0], why: 'is a reserved special-purpose address.' })));
  const BLOCKS6 = R6.map(r => Object.assign(parse6(r[0]), { kind: r[1], name: r[2], why: r[3] }));
  const ALLOWED6 = [parse6('2000::/3'), parse6('fc00::/7')];

  const inside = (a, b) => a.start >= b.start && a.end <= b.end;           // a inside b
  const overlap = (a, b) => a.start <= b.end && a.end >= b.start;

  // Subtract blocks from a range; true if anything is left.
  function leftover(range, holes) {
    let rem = [{ start: range.start, end: range.end }];
    holes.forEach(h => {
      const out = [];
      rem.forEach(r => {
        if (!overlap(r, h)) { out.push(r); return; }
        if (r.start < h.start) out.push({ start: r.start, end: h.start - (typeof h.start === 'bigint' ? 1n : 1) });
        if (r.end > h.end) out.push({ start: h.end + (typeof h.end === 'bigint' ? 1n : 1), end: r.end });
      });
      rem = out;
    });
    return rem;
  }

  function classify(range, blocks, extraInvalid) {
    const hits = [];
    const containing = blocks.filter(b => inside(range, b)).sort((x, y) => y.prefix - x.prefix);
    if (containing.length) hits.push(containing[0]);
    blocks.forEach(b => { if (inside(b, range) && !(b.start === range.start && b.end === range.end) && !hits.includes(b)) hits.push(b); });
    let kind = hits.reduce((k, b) => RANK[b.kind] > RANK[k] ? b.kind : k, 'private');
    const messages = hits.filter(b => b.kind !== 'private').map(b => ({ level: W[b.kind], kind: b.kind, block: b.cidr, text: `${b.name} ${b.why}` }));
    const notes = extraInvalid ? extraInvalid(range, hits) : [];
    notes.forEach(n => { messages.push(n); if (RANK[n.kind] > RANK[kind]) kind = n.kind; });
    return { kind, level: W[kind], messages, hits: hits.map(b => b.cidr) };
  }

  function classify4(start, end) {
    const range = { start, end };
    const r = classify(range, BLOCKS4);
    if (leftover(range, BLOCKS4).length) {
      r.messages.push({ level: 'warn', kind: 'public', block: '', text: 'Part or all of this block is public address space, not private space. Confirm it is allocated to the client (or use 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16).' });
      if (RANK.public > RANK[r.kind]) { r.kind = 'public'; r.level = W.public; }
    }
    if (!r.messages.length) r.messages.push({ level: '', kind: 'private', block: '', text: 'Private address space (RFC 1918): suitable for an internal network.' });
    return r;
  }

  function classify6(start, end) {
    const range = { start, end };
    const r = classify(range, BLOCKS6);
    const outside = leftover(range, ALLOWED6);
    if (outside.length) {
      r.messages.push({ level: 'error', kind: 'invalid', block: '', text: 'Part or all of this prefix is outside the space IANA has allocated for global unicast (2000::/3) and Unique-Local addresses (fc00::/7), so it is reserved or unallocated.' });
      r.kind = 'invalid'; r.level = 'error';
    } else if (leftover(range, BLOCKS6).some(x => overlap(x, ALLOWED6[0]))) {
      r.messages.push({ level: 'warn', kind: 'public', block: '', text: 'This is global unicast (public) space. Confirm it was delegated to the client by their ISP or registry; for an internal-only plan use a Unique-Local prefix (fd00::/8).' });
      if (RANK.public > RANK[r.kind]) { r.kind = 'public'; r.level = W.public; }
    }
    if (!r.messages.length) r.messages.push({ level: '', kind: 'private', block: '', text: 'Unique-Local space (fd00::/8): suitable for an internal network.' });
    return r;
  }

  return { RANK, BLOCKS4, BLOCKS6, classify4, classify6 };
}));
