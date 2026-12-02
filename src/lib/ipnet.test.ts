import { describe, expect, it } from "vitest";
import { addressKind, formatIp, ipClass, maskPrefix, parseCidr, parseIp, parsePrefix, prefixForHosts, prefixMask, splitNetwork, subnet, toBits, usableHosts } from "./ipnet";

const ip = (s: string) => parseIp(s)!;

describe("IPv4 subnetting", () => {
  it("parses and prints addresses, and refuses bad ones", () => {
    expect(formatIp(ip("192.168.1.10"))).toBe("192.168.1.10");
    expect(formatIp(ip("255.255.255.255"))).toBe("255.255.255.255");
    expect(parseIp("256.1.1.1")).toBeUndefined();
    expect(parseIp("1.2.3")).toBeUndefined();
    expect(parseIp("1.2.3.x")).toBeUndefined();
  });

  it("reads a prefix as /n, n or a mask, and refuses broken masks", () => {
    expect(parsePrefix("/27")).toBe(27);
    expect(parsePrefix("24")).toBe(24);
    expect(parsePrefix("255.255.255.240")).toBe(28);
    expect(parsePrefix("255.255.0.255")).toBeUndefined();
    expect(parsePrefix("33")).toBeUndefined();
    expect(formatIp(prefixMask(27))).toBe("255.255.255.224");
    expect(maskPrefix(ip("255.255.252.0"))).toBe(22);
    expect(parseCidr("10.0.0.5/30")).toEqual({ ip: ip("10.0.0.5"), prefix: 30 });
    expect(parseCidr("10.0.0.5 255.0.0.0")).toEqual({ ip: ip("10.0.0.5"), prefix: 8 });
  });

  it("works out network, usable range and broadcast", () => {
    const s = subnet(ip("192.168.10.77"), 27);
    expect(formatIp(s.network)).toBe("192.168.10.64");
    expect(formatIp(s.first)).toBe("192.168.10.65");
    expect(formatIp(s.last)).toBe("192.168.10.94");
    expect(formatIp(s.broadcast)).toBe("192.168.10.95");
    expect(formatIp(s.mask)).toBe("255.255.255.224");
    expect(formatIp(s.wildcard)).toBe("0.0.0.31");
    expect(s.usable).toBe(30);
    expect(s.total).toBe(32);
  });

  it("handles the edges: /31, /32 and /0", () => {
    expect(usableHosts(31)).toBe(2);
    expect(usableHosts(32)).toBe(1);
    const p2p = subnet(ip("10.0.0.1"), 31);
    expect([formatIp(p2p.first), formatIp(p2p.last)]).toEqual(["10.0.0.0", "10.0.0.1"]);
    expect(formatIp(subnet(ip("8.8.8.8"), 0).broadcast)).toBe("255.255.255.255");
  });

  it("sizes a subnet for a number of users", () => {
    expect(prefixForHosts(50)).toBe(26);
    expect(prefixForHosts(62)).toBe(26);
    expect(prefixForHosts(63)).toBe(25);
    expect(prefixForHosts(254)).toBe(24);
    expect(prefixForHosts(255)).toBe(23);
    expect(prefixForHosts(1)).toBe(30);
    expect(prefixForHosts(0)).toBeUndefined();
  });

  it("splits a network largest first on proper boundaries", () => {
    const r = splitNetwork(ip("192.168.1.0"), 24, [
      { name: "Ops", hosts: 20 },
      { name: "HQ", hosts: 100 },
      { name: "Link", hosts: 2 },
    ]);
    expect(r.error).toBeUndefined();
    expect(r.subnets.map((s) => `${s.name} ${formatIp(s.subnet.network)}/${s.subnet.prefix}`)).toEqual(["HQ 192.168.1.0/25", "Ops 192.168.1.128/27", "Link 192.168.1.160/30"]);
    expect(formatIp(r.freeFrom!)).toBe("192.168.1.164");
    expect(splitNetwork(ip("192.168.1.0"), 26, [{ name: "Big", hosts: 100 }]).error).toMatch(/more than/);
    expect(splitNetwork(ip("192.168.1.0"), 26, [{ name: "A", hosts: 30 }, { name: "B", hosts: 30 }, { name: "C", hosts: 2 }]).error).toMatch(/Out of room/);
  });

  it("names classes and special ranges", () => {
    expect(ipClass(ip("10.1.1.1"))).toBe("A");
    expect(ipClass(ip("172.20.1.1"))).toBe("B");
    expect(ipClass(ip("192.168.1.1"))).toBe("C");
    expect(ipClass(ip("224.0.0.5"))).toBe("D");
    expect(addressKind(ip("169.254.12.7")).name).toMatch(/APIPA/);
    expect(addressKind(ip("172.31.255.1")).name).toBe("Private");
    expect(addressKind(ip("172.32.0.1")).name).toBe("Public");
    expect(addressKind(ip("127.0.0.1")).name).toBe("Loopback");
    expect(toBits(ip("192.168.1.1"))).toBe("11000000101010000000000100000001");
  });
});
