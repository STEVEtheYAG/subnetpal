#!/usr/bin/env python3
"""Independent oracle for SubnetPal's address classification (NET-01 / IPV6-01).
Reads the IANA special-purpose registry copies in tests/data (never the JS code's own table) and Python's ipaddress module.
stdin: JSON list of {"v":4|6,"cidr":"..","kind":"<what the JS says>"}.  Exit 1 and print every mismatch (with the seed passed as argv[1]) if any."""
import sys, json, ipaddress as ip, os
D = os.path.join(os.path.dirname(__file__), '..', 'data')
RANK = {'invalid': 4, 'special': 3, 'lab': 2, 'public': 1, 'private': 0}

def load(fn, v):
    rows = []
    for line in open(os.path.join(D, fn)):
        if line.startswith('#') or not line.strip():
            continue
        p = line.rstrip('\n').split('\t')
        rows.append((ip.ip_network(p[0]), p[1]))
    return rows

def kind_of_row(name):
    if name.startswith('Private-Use') or name == 'Unique-Local':
        return 'private'
    if name == 'Shared Address Space':
        return 'special'
    if name.startswith('Documentation') or name == 'Benchmarking':
        return 'lab'
    return 'invalid'

def table(v):
    rows = load('iana-ipv4-special.tsv' if v == 4 else 'iana-ipv6-special.tsv', v)
    t = [(n, kind_of_row(nm)) for n, nm in rows]
    if v == 4:
        t.append((ip.ip_network('224.0.0.0/4'), 'invalid'))              # multicast: IANA multicast registry, not in the special-purpose list
    else:
        t.append((ip.ip_network('ff00::/8'), 'invalid'))                  # multicast
        t.append((ip.ip_network('fc00::/8'), 'special'))                  # ULA with L=0: not defined (RFC 4193 uses fd00::/8)
    return t

def subtract(net, holes):
    rem = [net]
    for h in holes:
        nxt = []
        for r in rem:
            if r.version != h.version: nxt.append(r); continue
            if h.overlaps(r):
                if r.subnet_of(h): continue
                nxt.extend(r.address_exclude(h) if h.subnet_of(r) else [r])
            else:
                nxt.append(r)
        rem = nxt
    return rem

def expect(cidr, v):
    P = ip.ip_network(cidr, strict=True)
    T = table(v)
    kinds = []
    containing = [(n, k) for n, k in T if P.subnet_of(n)]
    if containing:
        n, k = max(containing, key=lambda x: x[0].prefixlen)
        kinds.append(k)
    for n, k in T:
        if n.subnet_of(P) and n != P:
            kinds.append(k)
    # space covered by something we classified
    covered = [n for n, k in T]
    if v == 4:
        allowed = []
    else:
        allowed = [ip.ip_network('2000::/3'), ip.ip_network('fc00::/7')]
    if v == 6:
        outside = subtract(P, allowed)
        if outside:
            kinds.append('invalid')
    rem = subtract(P, covered)
    if rem and (v == 4 or any(r.subnet_of(ip.ip_network('2000::/3')) or r.overlaps(ip.ip_network('2000::/3')) for r in rem)):
        kinds.append('public')
    if not kinds:
        kinds.append('private')
    return max(kinds, key=lambda k: RANK[k])

def main():
    seed = sys.argv[1] if len(sys.argv) > 1 else '?'
    cases = json.load(sys.stdin)
    bad = []
    for c in cases:
        try:
            e = expect(c['cidr'], c['v'])
        except Exception as ex:
            bad.append((c['cidr'], 'oracle error ' + str(ex))); continue
        if e != c['kind']:
            bad.append((c['cidr'], 'js=' + c['kind'] + ' oracle=' + e))
    print('checked', len(cases), 'mismatches', len(bad), 'seed', seed)
    for b in bad[:25]:
        print('  ', b)
    sys.exit(1 if bad else 0)
main()
