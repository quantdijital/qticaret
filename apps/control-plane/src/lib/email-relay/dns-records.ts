import type { EmailDnsRecord } from "@qticaret/types/control-plane"
import { mailFromDomainOf } from "./ses-api"

/**
 * The DNS records a shop adds for its sending domain (adr/0090 §2): Easy
 * DKIM's three CNAMEs, the MAIL FROM subdomain's MX and SPF, and a DMARC
 * record to start from (`p=none`: the shop tightens it once mail flows).
 * As SES documents them: `<token>._domainkey.<domain>` →
 * `<token>.dkim.amazonses.com`; MAIL FROM MX `feedback-smtp.<region>.amazonses.com`.
 */
export function dnsRecordsFor(
  domain: string,
  dkimTokens: readonly string[],
  region: string
): EmailDnsRecord[] {
  const mailFrom = mailFromDomainOf(domain)
  return [
    ...dkimTokens.slice(0, 3).map((token): EmailDnsRecord => ({
      type: "CNAME",
      name: `${token}._domainkey.${domain}`,
      value: `${token}.dkim.amazonses.com`,
      purpose: "dkim",
    })),
    {
      type: "MX",
      name: mailFrom,
      value: `10 feedback-smtp.${region}.amazonses.com`,
      purpose: "mail_from_mx",
    },
    {
      type: "TXT",
      name: mailFrom,
      value: "v=spf1 include:amazonses.com ~all",
      purpose: "mail_from_spf",
    },
    { type: "TXT", name: `_dmarc.${domain}`, value: "v=DMARC1; p=none;", purpose: "dmarc" },
  ]
}

// A registrable host name: letters, digits, dashes, at least two labels, no IP literal
const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** A sending domain as typed: lower-cased and trimmed, or null when not one. */
export function sendingDomainOf(raw: string): string | null {
  const domain = raw.trim().toLowerCase().replace(/\.$/, "")
  return DOMAIN.test(domain) ? domain : null
}

/**
 * Whether an address's domain is the shop's sending domain or one of its
 * subdomains (`news.<domain>` for marketing, adr/0090 §2); never a domain
 * that merely ends the same way (`evil-shop.com` for `shop.com`).
 */
export function addressOnDomain(address: string, domain: string): boolean {
  const at = address.lastIndexOf("@")
  if (at < 1) {
    return false
  }
  const host = address.slice(at + 1).toLowerCase()
  return host === domain || host.endsWith(`.${domain}`)
}
