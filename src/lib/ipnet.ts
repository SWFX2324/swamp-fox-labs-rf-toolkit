// IPv4 addressing for the IP Networks tool: parsing, subnet math, sizing a
// subnet for a number of users, splitting a network into subnets of different
// sizes (largest first), and what kind of address an address is.
//
// Addresses are unsigned 32-bit numbers. Usable hosts follow the usual rule:
// the network and broadcast addresses are taken, except /31 (two hosts on a
// point-to-point link) and /32 (one host).

export type Ip = number;

/** A dotted-quad address as a number, or undefined when it isn't one. */
export function parseIp(text: string): Ip | undefined {
  const parts = text.trim().split(".");
  if (parts.length !== 4) return undefined;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return undefined;
    const v = Number(p);
    if (v > 255) return undefined;
    n = n * 256 + v;
  }
  return n;
}

export const formatIp = (n: Ip): string => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");

/** The mask for a prefix length, as a number. */
export const prefixMask = (prefix: number): Ip => (prefix <= 0 ? 0 : (2 ** 32 - 2 ** (32 - prefix)));

/** The prefix length for a mask, or undefined when its ones aren't all on the left. */
export function maskPrefix(mask: Ip): number | undefined {
  for (let p = 0; p <= 32; p++) if (prefixMask(p) === mask) return p;
  return undefined;
}

/** A prefix typed as "/27", "27" or "255.255.255.224". */
export function parsePrefix(text: string): number | undefined {
  const t = text.trim().replace(/^\//, "");
  if (/^\d{1,2}$/.test(t)) {
    const p = Number(t);
    return p >= 0 && p <= 32 ? p : undefined;
  }
  const mask = parseIp(t);
  return mask === undefined ? undefined : maskPrefix(mask);
}

/** "10.1.2.3/24" or "10.1.2.3 255.255.255.0" split into address and prefix. */
export function parseCidr(text: string): { ip: Ip; prefix?: number } | undefined {
  const m = text.trim().split(/\s*\/\s*|\s+/);
  const ip = parseIp(m[0] ?? "");
  if (ip === undefined) return undefined;
  if (m.length === 1) return { ip };
  const prefix = parsePrefix(m[1]);
  return prefix === undefined ? undefined : { ip, prefix };
}

/** Addresses in a block of this prefix. */
export const blockSize = (prefix: number) => 2 ** (32 - prefix);
/** Hosts a block of this prefix can address. */
export const usableHosts = (prefix: number) => (prefix >= 32 ? 1 : prefix === 31 ? 2 : blockSize(prefix) - 2);

export type IpClass = "A" | "B" | "C" | "D" | "E";
/** The old classful class, by the first octet. */
export function ipClass(ip: Ip): IpClass {
  const first = Math.floor(ip / 2 ** 24);
  return first < 128 ? "A" : first < 192 ? "B" : first < 224 ? "C" : first < 240 ? "D" : "E";
}
/** The class's default prefix; none for D and E. */
export const classPrefix = (c: IpClass) => (c === "A" ? 8 : c === "B" ? 16 : c === "C" ? 24 : undefined);

/** Special ranges, most specific first. */
export const SPECIAL_RANGES: { cidr: string; name: string; what: string }[] = [
  { cidr: "255.255.255.255/32", name: "Limited broadcast", what: "Every host on the local network. Routers don't forward it." },
  { cidr: "0.0.0.0/8", name: "This network", what: "0.0.0.0 means \"no address yet\" or \"any address\". Not used on hosts." },
  { cidr: "127.0.0.0/8", name: "Loopback", what: "The device itself. 127.0.0.1 tests its own network stack." },
  { cidr: "169.254.0.0/16", name: "APIPA (link-local)", what: "What a device gives itself when no DHCP server answers. Seeing it usually means DHCP failed." },
  { cidr: "10.0.0.0/8", name: "Private", what: "Private range (RFC 1918). Free to use inside; not routed on the internet." },
  { cidr: "172.16.0.0/12", name: "Private", what: "Private range (RFC 1918): 172.16.0.0 to 172.31.255.255." },
  { cidr: "192.168.0.0/16", name: "Private", what: "Private range (RFC 1918). Common on home and small office networks." },
  { cidr: "100.64.0.0/10", name: "Shared (carrier NAT)", what: "Used by service providers between their NAT and customers. Not private, not public." },
  { cidr: "224.0.0.0/4", name: "Multicast", what: "Class D. One sender to a group of listeners." },
  { cidr: "240.0.0.0/4", name: "Reserved", what: "Class E. Experimental; not used on networks." },
];

/** Whether an address is inside a CIDR block. */
export function inBlock(ip: Ip, cidr: string): boolean {
  const c = parseCidr(cidr);
  if (!c || c.prefix === undefined) return false;
  const size = blockSize(c.prefix);
  return Math.floor(ip / size) === Math.floor(c.ip / size);
}

/** What kind of address this is: a special range, or public. */
export function addressKind(ip: Ip): { name: string; what: string } {
  return SPECIAL_RANGES.find((r) => inBlock(ip, r.cidr)) ?? { name: "Public", what: "Routed on the internet. Assigned by a provider." };
}

export interface Subnet {
  prefix: number;
  network: Ip;
  broadcast: Ip;
  /** First and last usable host; the same as network and broadcast for /31 and /32. */
  first: Ip;
  last: Ip;
  mask: Ip;
  wildcard: Ip;
  total: number;
  usable: number;
}

/** The subnet an address is in, at a prefix length. */
export function subnet(ip: Ip, prefix: number): Subnet {
  const size = blockSize(prefix);
  const network = Math.floor(ip / size) * size;
  const broadcast = network + size - 1;
  const small = prefix >= 31;
  const mask = prefixMask(prefix);
  return {
    prefix,
    network,
    broadcast,
    first: small ? network : network + 1,
    last: small ? broadcast : broadcast - 1,
    mask,
    wildcard: 2 ** 32 - 1 - mask,
    total: size,
    usable: usableHosts(prefix),
  };
}

/** The longest prefix (smallest subnet) with room for this many hosts; /30 at the least, undefined past /1. */
export function prefixForHosts(hosts: number): number | undefined {
  if (!(hosts >= 1) || !Number.isFinite(hosts)) return undefined;
  for (let p = 30; p >= 1; p--) if (usableHosts(p) >= hosts) return p;
  return undefined;
}

export interface SplitRequest {
  name: string;
  hosts: number;
}
export interface SplitResult {
  name: string;
  hosts: number;
  subnet: Subnet;
}

/**
 * Splits a network into subnets for each request, largest first, each on its
 * own boundary (variable-length subnet masks). Returns the subnets in the
 * order placed, what's left over, or the first request that doesn't fit.
 */
export function splitNetwork(network: Ip, prefix: number, requests: SplitRequest[]): { subnets: SplitResult[]; freeFrom?: Ip; error?: string } {
  const base = subnet(network, prefix);
  const sorted = requests.map((r, i) => ({ ...r, i })).sort((a, b) => b.hosts - a.hosts || a.i - b.i);
  const out: SplitResult[] = [];
  let next = base.network;
  for (const r of sorted) {
    const p = prefixForHosts(r.hosts);
    if (p === undefined || p < prefix) return { subnets: out, error: `${r.name} needs ${r.hosts} hosts, more than /${prefix} holds.` };
    const size = blockSize(p);
    // Each subnet starts on a multiple of its own size.
    const start = Math.ceil(next / size) * size;
    if (start + size - 1 > base.broadcast) return { subnets: out, error: `Out of room at ${r.name}: /${prefix} is full.` };
    out.push({ name: r.name, hosts: r.hosts, subnet: subnet(start, p) });
    next = start + size;
  }
  return { subnets: out, freeFrom: next <= base.broadcast ? next : undefined };
}

/** The address as four 8-bit groups, for drawing network and host bits. */
export const toBits = (ip: Ip): string => [24, 16, 8, 0].map((s) => (Math.floor(ip / 2 ** s) % 256).toString(2).padStart(8, "0")).join("");
