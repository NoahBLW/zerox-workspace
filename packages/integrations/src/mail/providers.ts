import { resolveMx, resolveSrv } from "node:dns/promises";

/**
 * Mail provider detection: from an e-mail address to server settings.
 *
 * Order: well-known domains → MX records (catches custom domains hosted by
 * iCloud+, Google Workspace, Microsoft 365, IONOS …) → DNS SRV records
 * (RFC 6186) → an explicit guess the person must confirm. Everything runs on
 * this server's own DNS resolver; the address is never sent to a third party.
 */

export interface Endpoint {
  host: string;
  port: number;
}

export interface ServerSettings {
  imap: Endpoint;
  smtp: Endpoint;
}

export type ProviderId =
  | "icloud"
  | "gmail"
  | "outlook"
  | "yahoo"
  | "gmx"
  | "webde"
  | "tonline"
  | "posteo"
  | "mailboxorg"
  | "fastmail"
  | "ionos"
  | "zoho"
  | "proton"
  | "custom";

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  settings?: ServerSettings;
  /**
   * How to sign in:
   * - "appPassword": a provider-issued password for apps (never the account password)
   * - "password": the mailbox password
   * - "oauth": the provider's own sign-in; IMAP passwords are not accepted
   * - "unsupported": no standard IMAP access (e.g. Proton without Bridge)
   */
  auth: "appPassword" | "password" | "oauth" | "unsupported";
  /** Which IMAP user name the provider expects. */
  username: "email" | "localPart" | "icloudAddress";
  /** Official help page for creating an app-specific password. */
  appPasswordHelp?: string;
  /** Whether the provider stores messages sent via SMTP in Sent by itself. */
  savesSentMessages: boolean;
}

const P = (info: ProviderInfo) => info;

export const PROVIDERS: Record<Exclude<ProviderId, "custom">, ProviderInfo> = {
  icloud: P({
    id: "icloud",
    name: "iCloud Mail",
    settings: { imap: { host: "imap.mail.me.com", port: 993 }, smtp: { host: "smtp.mail.me.com", port: 587 } },
    auth: "appPassword",
    username: "icloudAddress",
    appPasswordHelp: "https://support.apple.com/102654",
    savesSentMessages: false,
  }),
  gmail: P({
    id: "gmail",
    name: "Gmail",
    settings: { imap: { host: "imap.gmail.com", port: 993 }, smtp: { host: "smtp.gmail.com", port: 465 } },
    auth: "oauth",
    username: "email",
    appPasswordHelp: "https://support.google.com/accounts/answer/185833",
    savesSentMessages: true,
  }),
  outlook: P({
    id: "outlook",
    name: "Outlook",
    auth: "oauth",
    username: "email",
    savesSentMessages: true,
  }),
  yahoo: P({
    id: "yahoo",
    name: "Yahoo Mail",
    settings: { imap: { host: "imap.mail.yahoo.com", port: 993 }, smtp: { host: "smtp.mail.yahoo.com", port: 465 } },
    auth: "appPassword",
    username: "email",
    appPasswordHelp: "https://help.yahoo.com/kb/SLN15241.html",
    savesSentMessages: false,
  }),
  gmx: P({
    id: "gmx",
    name: "GMX",
    settings: { imap: { host: "imap.gmx.net", port: 993 }, smtp: { host: "mail.gmx.net", port: 587 } },
    auth: "password",
    username: "email",
    savesSentMessages: false,
  }),
  webde: P({
    id: "webde",
    name: "WEB.DE",
    settings: { imap: { host: "imap.web.de", port: 993 }, smtp: { host: "smtp.web.de", port: 587 } },
    auth: "password",
    username: "email",
    savesSentMessages: false,
  }),
  tonline: P({
    id: "tonline",
    name: "T-Online",
    settings: {
      imap: { host: "secureimap.t-online.de", port: 993 },
      smtp: { host: "securesmtp.t-online.de", port: 465 },
    },
    auth: "password",
    username: "email",
    savesSentMessages: false,
  }),
  posteo: P({
    id: "posteo",
    name: "Posteo",
    settings: { imap: { host: "posteo.de", port: 993 }, smtp: { host: "posteo.de", port: 587 } },
    auth: "password",
    username: "email",
    savesSentMessages: false,
  }),
  mailboxorg: P({
    id: "mailboxorg",
    name: "mailbox.org",
    settings: { imap: { host: "imap.mailbox.org", port: 993 }, smtp: { host: "smtp.mailbox.org", port: 465 } },
    auth: "password",
    username: "email",
    savesSentMessages: false,
  }),
  fastmail: P({
    id: "fastmail",
    name: "Fastmail",
    settings: { imap: { host: "imap.fastmail.com", port: 993 }, smtp: { host: "smtp.fastmail.com", port: 465 } },
    auth: "appPassword",
    username: "email",
    appPasswordHelp: "https://www.fastmail.help/hc/en-us/articles/360058752854",
    savesSentMessages: false,
  }),
  ionos: P({
    id: "ionos",
    name: "IONOS",
    settings: { imap: { host: "imap.ionos.de", port: 993 }, smtp: { host: "smtp.ionos.de", port: 587 } },
    auth: "password",
    username: "email",
    savesSentMessages: false,
  }),
  zoho: P({
    id: "zoho",
    name: "Zoho Mail",
    settings: { imap: { host: "imap.zoho.com", port: 993 }, smtp: { host: "smtp.zoho.com", port: 465 } },
    auth: "appPassword",
    username: "email",
    savesSentMessages: false,
  }),
  proton: P({
    id: "proton",
    name: "Proton Mail",
    auth: "unsupported",
    username: "email",
    savesSentMessages: false,
  }),
};

const BY_DOMAIN: Record<string, Exclude<ProviderId, "custom">> = {
  "icloud.com": "icloud",
  "me.com": "icloud",
  "mac.com": "icloud",
  "gmail.com": "gmail",
  "googlemail.com": "gmail",
  "outlook.com": "outlook",
  "outlook.de": "outlook",
  "hotmail.com": "outlook",
  "hotmail.de": "outlook",
  "live.com": "outlook",
  "live.de": "outlook",
  "msn.com": "outlook",
  "yahoo.com": "yahoo",
  "yahoo.de": "yahoo",
  "ymail.com": "yahoo",
  "gmx.de": "gmx",
  "gmx.net": "gmx",
  "gmx.at": "gmx",
  "gmx.ch": "gmx",
  "web.de": "webde",
  "t-online.de": "tonline",
  "posteo.de": "posteo",
  "posteo.net": "posteo",
  "mailbox.org": "mailboxorg",
  "fastmail.com": "fastmail",
  "fastmail.fm": "fastmail",
  "zohomail.com": "zoho",
  "zoho.com": "zoho",
  "proton.me": "proton",
  "protonmail.com": "proton",
  "pm.me": "proton",
};

const BY_MX: [RegExp, Exclude<ProviderId, "custom">][] = [
  [/\.mail\.icloud\.com$/, "icloud"],
  [/(^|\.)google(mail)?\.com$/, "gmail"],
  [/\.mail\.protection\.outlook\.com$/, "outlook"],
  [/\.ionos\.(de|com)$/, "ionos"],
  [/\.zoho\.(com|eu)$/, "zoho"],
  [/\.messagingengine\.com$/, "fastmail"],
  [/\.mailbox\.org$/, "mailboxorg"],
  [/\.protonmail\.ch$/, "proton"],
];

export interface DnsResolver {
  mx: (domain: string) => Promise<{ exchange: string; priority: number }[]>;
  srv: (name: string) => Promise<{ name: string; port: number; priority: number; weight: number }[]>;
}

const systemDns: DnsResolver = { mx: resolveMx, srv: resolveSrv };

export interface Detection {
  provider: ProviderInfo;
  /** How the settings were found. "guess" settings must be confirmed by the person. */
  source: "domain" | "mx" | "srv" | "guess";
}

export function domainOf(email: string): string {
  return email.trim().toLowerCase().split("@").pop() ?? "";
}

export async function detectProvider(email: string, dns: DnsResolver = systemDns): Promise<Detection> {
  return detectProviderForDomain(domainOf(email), dns);
}

export async function detectProviderForDomain(domain: string, dns: DnsResolver = systemDns): Promise<Detection> {
  const known = BY_DOMAIN[domain];
  if (known) return { provider: PROVIDERS[known], source: "domain" };

  try {
    const mx = await dns.mx(domain);
    for (const { exchange } of [...mx].sort((a, b) => a.priority - b.priority)) {
      const match = BY_MX.find(([pattern]) => pattern.test(exchange.toLowerCase().replace(/\.$/, "")));
      if (match) {
        const provider = PROVIDERS[match[1]];
        // Custom domains on iCloud+ sign in with the iCloud address, not the domain address.
        return { provider, source: "mx" };
      }
    }
  } catch {
    // No MX or DNS failure: continue with SRV and the guess.
  }

  const srv = async (name: string) => {
    try {
      const records = await dns.srv(name);
      const best = [...records].sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0];
      return best && best.name !== "." ? { host: best.name.replace(/\.$/, ""), port: best.port } : null;
    } catch {
      return null;
    }
  };
  const [imap, smtp] = await Promise.all([srv(`_imaps._tcp.${domain}`), srv(`_submission._tcp.${domain}`)]);
  const custom = (settings: ServerSettings): ProviderInfo => ({
    id: "custom",
    name: domain,
    settings,
    auth: "password",
    username: "email",
    savesSentMessages: false,
  });
  if (imap && smtp) return { provider: custom({ imap, smtp }), source: "srv" };

  return {
    provider: custom({ imap: { host: `imap.${domain}`, port: 993 }, smtp: { host: `smtp.${domain}`, port: 587 } }),
    source: "guess",
  };
}

/** The IMAP/SMTP user name to suggest for an address. */
export function suggestedUsername(email: string, provider: ProviderInfo): string {
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf("@");
  return at < 0 ? address : usernameFor(address.slice(0, at), address.slice(at + 1), provider);
}

/** iCloud signs in with the name before @ for its own domains, and with the full address on custom domains. */
export function usernameFor(localPart: string, domain: string, provider: ProviderInfo): string {
  const ownDomain = provider.id === "icloud" && ["icloud.com", "me.com", "mac.com"].includes(domain);
  return provider.username === "localPart" || ownDomain ? localPart : `${localPart}@${domain}`;
}
