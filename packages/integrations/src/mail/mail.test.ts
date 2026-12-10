import { describe, expect, it } from "vitest";
import { parseAddressList } from "./addresses";
import { NetworkGuardError, isPublicAddress, resolveMailEndpoint } from "./network-guard";
import {
  PROVIDERS,
  detectProvider,
  detectProviderForDomain,
  suggestedUsername,
  usernameFor,
  type DnsResolver,
} from "./providers";
import { sanitizeEmailHtml, snippetFrom, textToHtml } from "./sanitize";
import { SecretError, decryptSecret, encryptSecret, generateKey, parseKey } from "./secrets";
import { normalizeMessageId, normalizeSubject, parseReferences, threadKey } from "./threads";

describe("credential encryption", () => {
  const key = parseKey(generateKey());

  it("round-trips a secret bound to its account", () => {
    const payload = encryptSecret("abcd-efgh-ijkl-mnop", key, "account-1");
    expect(payload).toMatch(/^v1:/);
    expect(payload).not.toContain("abcd");
    expect(decryptSecret(payload, key, "account-1")).toBe("abcd-efgh-ijkl-mnop");
  });

  it("uses a fresh IV every time", () => {
    expect(encryptSecret("same", key, "a")).not.toBe(encryptSecret("same", key, "a"));
  });

  it("refuses a ciphertext moved to another account", () => {
    const payload = encryptSecret("secret", key, "account-1");
    expect(() => decryptSecret(payload, key, "account-2")).toThrow(SecretError);
  });

  it("refuses tampered ciphertexts and wrong keys", () => {
    const payload = encryptSecret("secret", key, "a");
    const parts = payload.split(":");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join(":"), key, "a")).toThrow(SecretError);
    expect(() => decryptSecret(payload, parseKey(generateKey()), "a")).toThrow(SecretError);
    expect(() => decryptSecret("v0:x:y:z", key, "a")).toThrow(SecretError);
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => parseKey(undefined)).toThrow(SecretError);
    expect(() => parseKey(Buffer.alloc(16).toString("base64"))).toThrow(SecretError);
  });
});

describe("network guard (SSRF protection)", () => {
  const resolveTo = (address: string) => () => Promise.resolve([{ address, family: address.includes(":") ? 6 : 4 }]);

  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.5",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
  ])("rejects the internal address %s", async (address) => {
    await expect(
      resolveMailEndpoint("imap", "mail.example.com", 993, { resolve: resolveTo(address) }),
    ).rejects.toMatchObject({ code: "address_not_allowed" });
  });

  it("rejects host names that resolve to any internal address", async () => {
    const mixed = () =>
      Promise.resolve([
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ]);
    await expect(resolveMailEndpoint("imap", "mail.example.com", 993, { resolve: mixed })).rejects.toBeInstanceOf(
      NetworkGuardError,
    );
  });

  it("allows only encrypted mail ports", async () => {
    for (const port of [25, 80, 110, 443, 5432, 6379]) {
      await expect(
        resolveMailEndpoint("smtp", "mail.example.com", port, { resolve: resolveTo("93.184.216.34") }),
      ).rejects.toMatchObject({ code: "port_not_allowed" });
    }
    await expect(
      resolveMailEndpoint("imap", "mail.example.com", 587, { resolve: resolveTo("93.184.216.34") }),
    ).rejects.toMatchObject({ code: "port_not_allowed" });
  });

  it("returns the checked address and keeps the host name for TLS", async () => {
    const endpoint = await resolveMailEndpoint("imap", "IMAP.Example.com.", 993, {
      resolve: resolveTo("93.184.216.34"),
    });
    expect(endpoint).toEqual({ hostname: "imap.example.com", address: "93.184.216.34", port: 993, security: "tls" });
    const smtp = await resolveMailEndpoint("smtp", "smtp.example.com", 587, { resolve: resolveTo("93.184.216.34") });
    expect(smtp.security).toBe("starttls");
  });

  it("rejects malformed host names and DNS failures", async () => {
    await expect(resolveMailEndpoint("imap", "bad host/../x", 993)).rejects.toMatchObject({ code: "invalid_host" });
    const failing = () => Promise.reject(new Error("ENOTFOUND"));
    await expect(resolveMailEndpoint("imap", "mail.example.com", 993, { resolve: failing })).rejects.toMatchObject({
      code: "dns_failed",
    });
  });

  it("only allows a loopback test server when explicitly enabled outside production", async () => {
    const options = { resolve: resolveTo("127.0.0.1"), allowLocalTestServer: true };
    const local = await resolveMailEndpoint("imap", "localhost", 3993, options);
    expect(local).toMatchObject({ address: "127.0.0.1", security: "tls", insecureTls: true });
    // The wider private network stays blocked, and test ports stay closed for public hosts.
    await expect(
      resolveMailEndpoint("imap", "nas.example.com", 993, { ...options, resolve: resolveTo("192.168.1.2") }),
    ).rejects.toMatchObject({ code: "address_not_allowed" });
    await expect(
      resolveMailEndpoint("imap", "mail.example.com", 3993, { ...options, resolve: resolveTo("93.184.216.34") }),
    ).rejects.toMatchObject({ code: "port_not_allowed" });
    await expect(
      resolveMailEndpoint("imap", "localhost", 3993, { resolve: resolveTo("127.0.0.1") }),
    ).rejects.toMatchObject({
      code: "port_not_allowed",
    });
    const previous = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    try {
      await expect(resolveMailEndpoint("imap", "localhost", 993, options)).rejects.toMatchObject({
        code: "address_not_allowed",
      });
    } finally {
      if (previous === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = previous;
    }
  });

  it("knows public addresses", () => {
    expect(isPublicAddress("17.57.152.5")).toBe(true);
    expect(isPublicAddress("2a01:4f8::1")).toBe(true);
    expect(isPublicAddress("not-an-ip")).toBe(false);
  });
});

describe("provider detection", () => {
  const dns = (mx: string[] = [], srv: Record<string, { name: string; port: number }> = {}): DnsResolver => ({
    mx: () => Promise.resolve(mx.map((exchange, priority) => ({ exchange, priority }))),
    srv: (name) => {
      const record = srv[name];
      return record ? Promise.resolve([{ ...record, priority: 0, weight: 0 }]) : Promise.reject(new Error("ENODATA"));
    },
  });

  it("recognizes well-known domains", async () => {
    // Domains only: real-domain addresses never appear in this repository, not even invented ones.
    expect((await detectProviderForDomain("icloud.com", dns())).provider.id).toBe("icloud");
    expect((await detectProviderForDomain("gmx.de", dns())).provider.id).toBe("gmx");
    expect((await detectProviderForDomain("outlook.com", dns())).provider.auth).toBe("oauth");
  });

  it("recognizes iCloud+ custom domains by their MX records", async () => {
    const result = await detectProvider(
      "me@example-family.test",
      dns(["mx01.mail.icloud.com.", "mx02.mail.icloud.com."]),
    );
    expect(result).toMatchObject({ source: "mx", provider: { id: "icloud", auth: "appPassword" } });
  });

  it("uses SRV records, then an explicit guess", async () => {
    const srv = await detectProvider(
      "me@example.org",
      dns([], {
        "_imaps._tcp.example.org": { name: "imap.example.net.", port: 993 },
        "_submission._tcp.example.org": { name: "smtp.example.net.", port: 587 },
      }),
    );
    expect(srv).toMatchObject({
      source: "srv",
      provider: { settings: { imap: { host: "imap.example.net", port: 993 } } },
    });
    const guess = await detectProvider("me@example.com", dns());
    expect(guess).toMatchObject({ source: "guess", provider: { settings: { smtp: { host: "smtp.example.com" } } } });
  });

  it("suggests the user name iCloud expects", () => {
    expect(usernameFor("avery", "icloud.com", PROVIDERS.icloud)).toBe("avery");
    expect(usernameFor("avery", "me.com", PROVIDERS.icloud)).toBe("avery");
    expect(suggestedUsername("Me@Example-Family.test", PROVIDERS.icloud)).toBe("me@example-family.test");
    expect(usernameFor("me", "example.org", PROVIDERS.gmx)).toBe("me@example.org");
  });
});

describe("threading", () => {
  it("normalizes ids, references and subjects", () => {
    expect(normalizeMessageId(" <ABC@Example.com> ")).toBe("abc@example.com");
    expect(parseReferences("<a@x> <b@x>")).toEqual(["a@x", "b@x"]);
    expect(normalizeSubject("Re: AW: Fwd:  Quarterly   Plan")).toBe("quarterly plan");
    expect(normalizeSubject("WG: Re[2]: Hello")).toBe("hello");
  });

  it("groups replies under the root message", () => {
    const root = threadKey({ messageId: "<root@x>" });
    const reply = threadKey({ messageId: "<r1@x>", inReplyTo: "<root@x>", references: "<root@x>" });
    const deep = threadKey({ messageId: "<r2@x>", inReplyTo: "<r1@x>", references: "<root@x> <r1@x>" });
    expect(new Set([root, reply, deep])).toEqual(new Set(["root@x"]));
  });
});

describe("HTML mail sanitizing", () => {
  it("removes scripts, handlers, forms, frames and javascript: links", () => {
    const { html } = sanitizeEmailHtml(`
      <p onclick="steal()">Hi</p><script>alert(1)</script>
      <a href="javascript:alert(1)">x</a><iframe src="https://example.com"></iframe>
      <form action="https://example.com"><input name="pw"></form><object data="x"></object>
      <img src="x" onerror="alert(1)">`);
    expect(html).not.toMatch(/script|onclick|onerror|javascript:|<iframe|<form|<input|<object/i);
    expect(html).toContain("<p>Hi</p>");
  });

  it("blocks remote images by default and counts them", () => {
    const { html, blockedImages } = sanitizeEmailHtml(
      '<img src="https://tracker.example.com/open.gif"><img src="data:image/png;base64,AAAA">',
    );
    expect(blockedImages).toBe(1);
    expect(html).toContain('data-remote-src="https://tracker.example.com/open.gif"');
    expect(html).not.toMatch(/ src="https:/);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(sanitizeEmailHtml('<img src="https://example.com/a.png">', { allowRemoteImages: true }).blockedImages).toBe(
      0,
    );
  });

  it("opens links safely in a new tab", () => {
    const { html } = sanitizeEmailHtml('<a href="https://example.com">site</a>');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it("drops style blocks that import remote stylesheets", () => {
    expect(sanitizeEmailHtml("<style>@import url(https://x.example/a.css);</style><p>x</p>").html).not.toContain(
      "@import",
    );
    expect(sanitizeEmailHtml("<style>p{color:red}</style><p>x</p>").html).toContain("p{color:red}");
  });

  it("escapes plain text and links URLs", () => {
    const html = textToHtml('<b>hi</b> see https://example.com/page. "quote"');
    expect(html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(html).toContain('<a href="https://example.com/page"');
    expect(html).toContain("&quot;quote&quot;");
  });

  it("builds short single-line snippets without quoted text", () => {
    expect(snippetFrom("Hello\n\n> quoted reply\nworld")).toBe("Hello world");
    expect(snippetFrom("x".repeat(300), 20)).toHaveLength(20);
  });
});

describe("address fields", () => {
  it("parses names, commas and semicolons", () => {
    expect(
      parseAddressList('Avery Example <Avery@Example.com>, blake@example.org; "Doe, Casey" <casey@example.net>'),
    ).toEqual([
      { name: "Avery Example", address: "avery@example.com" },
      { name: null, address: "blake@example.org" },
      { name: "Doe, Casey", address: "casey@example.net" },
    ]);
    expect(parseAddressList("  ")).toEqual([]);
  });

  it("rejects anything that is not clearly an address", () => {
    expect(parseAddressList("avery")).toBeNull();
    expect(parseAddressList("avery@example")).toBeNull();
    expect(parseAddressList("a@example.com\r\nBcc: x@example.com")).toBeNull();
    expect(parseAddressList("a@example.com, b@example.com", 1)).toBeNull();
  });
});
