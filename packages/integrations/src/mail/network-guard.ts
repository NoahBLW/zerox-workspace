import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/**
 * Server-side request forgery (SSRF) protection for user-supplied mail servers.
 *
 * People can enter any IMAP/SMTP host. Without checks, the server could be
 * made to connect to internal services: localhost, the private network, or a
 * cloud metadata endpoint. Every connection therefore:
 *   1. allows only the standard encrypted mail ports,
 *   2. resolves the host name once and rejects private, loopback, link-local
 *      and other reserved addresses,
 *   3. connects to exactly the address that was checked (the host name is kept
 *      only for TLS verification), so DNS rebinding cannot swap it afterwards.
 */

export type MailProtocol = "imap" | "smtp";

/** Port → how TLS is negotiated. Plain-text mail protocols are not supported. */
export const ALLOWED_PORTS: Record<MailProtocol, Record<number, "tls" | "starttls">> = {
  imap: { 993: "tls", 143: "starttls" },
  smtp: { 465: "tls", 587: "starttls" },
};

export class NetworkGuardError extends Error {
  constructor(public readonly code: "invalid_host" | "port_not_allowed" | "dns_failed" | "address_not_allowed") {
    super(`Mail server rejected: ${code}`);
    this.name = "NetworkGuardError";
  }
}

const blocked = new BlockList();
// IPv4 special-purpose ranges (RFC 6890 and friends).
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, includes cloud metadata 169.254.169.254
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved and broadcast
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
// IPv6 special-purpose ranges. IPv4-mapped addresses (::ffff:a.b.c.d) are not listed here — Node
// would then match every IPv4 address — but unwrapped and checked as IPv4 in isPublicAddress.
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped?.[1]) return !blocked.check(mapped[1], "ipv4");
    return !blocked.check(address, "ipv6");
  }
  return false;
}

const HOSTNAME = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i;

export interface ResolvedEndpoint {
  /** Host name as entered, used for TLS certificate verification (SNI). */
  hostname: string;
  /** The checked address to connect to. */
  address: string;
  port: number;
  security: "tls" | "starttls";
  /** Only for the local test server: its certificate is self-signed. */
  insecureTls?: true;
}

/** Ports of the local GreenMail test server (implicit TLS). */
export const TEST_SERVER_PORTS: Record<MailProtocol, number> = { imap: 3993, smtp: 3465 };

export interface GuardOptions {
  /**
   * Development and automated tests only: allow a mail server on this machine
   * (loopback addresses only, never the wider private network) on the test
   * server ports, with its self-signed certificate. Ignored in production
   * deployments regardless of the setting.
   */
  allowLocalTestServer?: boolean;
  /** Injectable resolver for tests. */
  resolve?: (hostname: string) => Promise<{ address: string; family: number }[]>;
}

const isLoopback = (address: string) => /^127\./.test(address) || address === "::1" || /^::ffff:127\./i.test(address);

export function localTestServerAllowed(requested: boolean | undefined): boolean {
  return requested === true && process.env.VERCEL_ENV !== "production";
}

export async function resolveMailEndpoint(
  protocol: MailProtocol,
  host: string,
  port: number,
  options: GuardOptions = {},
): Promise<ResolvedEndpoint> {
  const hostname = host.trim().toLowerCase().replace(/\.$/, "");
  const testServer = localTestServerAllowed(options.allowLocalTestServer);
  const security =
    ALLOWED_PORTS[protocol][port] ?? (testServer && port === TEST_SERVER_PORTS[protocol] ? "tls" : undefined);
  if (!security) throw new NetworkGuardError("port_not_allowed");
  if (!HOSTNAME.test(hostname) && !isIP(hostname)) throw new NetworkGuardError("invalid_host");

  let addresses: { address: string; family: number }[];
  try {
    addresses = isIP(hostname)
      ? [{ address: hostname, family: isIP(hostname) }]
      : await (options.resolve ?? ((name) => lookup(name, { all: true, verbatim: true })))(hostname);
  } catch {
    throw new NetworkGuardError("dns_failed");
  }
  if (addresses.length === 0) throw new NetworkGuardError("dns_failed");

  if (testServer && addresses.every(({ address }) => isLoopback(address))) {
    return { hostname, address: addresses[0]!.address, port, security, insecureTls: true };
  }
  // Every address must be public; a host that also resolves to an internal address is rejected.
  if (addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new NetworkGuardError("address_not_allowed");
  }
  // Test ports are only ever valid for the local test server.
  if (!ALLOWED_PORTS[protocol][port]) throw new NetworkGuardError("port_not_allowed");
  return { hostname, address: addresses[0]!.address, port, security };
}
