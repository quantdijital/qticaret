import { createHash } from "node:crypto"
import type { Context } from "@medusajs/framework/types"
import { InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import { decryptPii, encryptPii, hashPii, parseKey } from "@qticaret/server-kit"
import { uniqueViolationKeys } from "../../lib/errors"
import { listSourceRowsOnly } from "../../lib/translations/source-rows"
import type { LegalKind } from "../../lib/legal/tokens"
import { AgeDeclaration } from "./models/age-declaration"
import { CookieConsent } from "./models/cookie-consent"
import { LegalConsent } from "./models/legal-consent"
import type { AcceptedDocument } from "./models/legal-consent"
import { LegalDocument } from "./models/legal-document"
import type { LegalStatus } from "./models/legal-document"
import { LegalOrderCopy } from "./models/legal-order-copy"
import { PrivacyRequest } from "./models/privacy-request"

export { LEGAL_STATUSES } from "./models/legal-document"
export type { LegalStatus } from "./models/legal-document"
export type { AcceptedDocument } from "./models/legal-consent"
export {
  PRIVACY_REQUEST_CHANNELS,
  PRIVACY_REQUEST_KINDS,
  PRIVACY_REQUEST_STATUSES,
} from "./models/privacy-request"

export interface LegalModuleOptions {
  /** PII_ENCRYPTION_KEY: the shopper's IP and the order's copies are encrypted with it. */
  encryptionKey: string
  /** PII_HASH_KEY: a visitor is known by this hash of their cookie, never the cookie itself. */
  hashKey: string
}

export interface CookieChoice {
  analytics: boolean
  marketing: boolean
  policy_version: number | null
}

export interface OrderCopyInput {
  order_id: string
  kind: LegalKind
  version: number
  document_id: string
  /** The language of the text accepted; Turkish when not given. */
  locale?: string
  title: string
  html: string
}

const ipContext = (cartId: string) => `legal.consent.ip:${cartId}`
const copyContext = (orderId: string, kind: string) => `legal.copy:${orderId}:${kind}`
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex")

/** The shop's legal texts, their versions and the consents given to them (F13, adr/0041). */
class LegalModuleService extends MedusaService({
  LegalDocument,
  LegalConsent,
  LegalOrderCopy,
  CookieConsent,
  AgeDeclaration,
  PrivacyRequest,
}) {
  private readonly encryptionKey: Buffer
  private readonly hashKey: Buffer

  constructor(container: Record<string, unknown>, options: LegalModuleOptions) {
    // eslint-disable-next-line prefer-rest-params -- MedusaService needs every constructor argument
    super(...arguments)
    this.encryptionKey = parseKey(options.encryptionKey, "legal encryptionKey")
    this.hashKey = parseKey(options.hashKey, "legal hashKey")
    // Every reader sees the Turkish versions only; a language row is asked for by name (docs/24 E1)
    listSourceRowsOnly(this, [["LegalDocuments", "LegalDocument"]])
  }

  /** The keyed hash a visitor is known by; the id itself is never stored or handed on. */
  visitorHash(visitorId: string): string {
    return hashPii(visitorId, this.hashKey, "legal.visitor")
  }

  /** Keeps the visitor's answer to the cookie banner beside the ones before. */
  async recordCookieConsent(visitorHash: string, choice: CookieChoice) {
    return this.createCookieConsents({
      visitor_hash: visitorHash,
      ...choice,
      given_at: new Date(),
    })
  }

  /** The visitor's answer in force: the latest; null when they never answered. */
  async latestCookieConsent(visitorId: string) {
    return this.latestOfHash(this.visitorHash(visitorId))
  }

  /**
   * The answer in force now for the visitor who gave this one: a cart's
   * consent may have been withdrawn before the order was placed.
   */
  async currentCookieConsent(consentId: string) {
    const [given] = await this.listCookieConsents(
      { id: consentId },
      { take: 1, select: ["visitor_hash"] }
    )
    return given ? this.latestOfHash(given.visitor_hash) : null
  }

  private async latestOfHash(visitorHash: string) {
    const [latest] = await this.listCookieConsents(
      { visitor_hash: visitorHash },
      { take: 1, order: { given_at: "DESC" } }
    )
    return latest ?? null
  }

  /** The kind's version in a state (its draft, its published text), or null. */
  async versionOf(kind: LegalKind, status: Exclude<LegalStatus, "retired">) {
    const [row] = await this.listLegalDocuments({ kind, status }, { take: 1 })
    return row ?? null
  }

  /** The number the kind's next version takes; a dropped draft's number is taken again. */
  async nextVersion(kind: LegalKind): Promise<number> {
    const [last] = await this.listLegalDocuments(
      { kind },
      { take: 1, order: { version: "DESC" }, select: ["version"] }
    )
    return (last?.version ?? 0) + 1
  }

  /**
   * Puts the draft in force and retires the version before, in one
   * transaction: the kind is never without a published text in between.
   * A `body` replaces the draft's text in the same write (its starter's
   * note removed), so `body_hash` is always the stored text's.
   */
  @InjectTransactionManager()
  async publishDraft(
    input: {
      draft_id: string
      previous_id: string | null
      body?: Record<string, unknown>
      body_hash: string
      by: string | null
    },
    @MedusaContext() sharedContext: Context = {}
  ) {
    if (input.previous_id) {
      await this.updateLegalDocuments({ id: input.previous_id, status: "retired" }, sharedContext)
    }
    return this.updateLegalDocuments(
      {
        id: input.draft_id,
        status: "published",
        ...(input.body ? { body: input.body } : {}),
        body_hash: input.body_hash,
        published_at: new Date(),
        published_by: input.by,
      },
      sharedContext
    )
  }

  /** Records what the shopper accepted for the cart; the last answer replaces the one before. */
  /** The shopper's IP address sealed for the cart's consent, before it goes anywhere else. */
  sealIp(cartId: string, ip: string | null): string | null {
    return ip ? encryptPii(ip, this.encryptionKey, ipContext(cartId)) : null
  }

  async recordConsent(cartId: string, documents: AcceptedDocument[], ipEncrypted: string | null) {
    const values = {
      documents: documents as unknown as Record<string, unknown>,
      ip_encrypted: ipEncrypted,
      given_at: new Date(),
    }
    const replace = async () => {
      const [existing] = await this.listLegalConsents({ cart_id: cartId }, { take: 1 })
      return existing ? this.updateLegalConsents({ id: existing.id, ...values }) : null
    }
    const replaced = await replace()
    if (replaced) {
      return replaced
    }
    try {
      return await this.createLegalConsents({ cart_id: cartId, ...values })
    } catch (error) {
      // Two answers at once: the one stored first is replaced by this one
      const again = uniqueViolationKeys(error)?.includes("cart_id") ? await replace() : null
      if (!again) {
        throw error
      }
      return again
    }
  }

  /** Records that the cart's buyer declared reaching `minAge`; declared again, the last counts. */
  async recordAgeDeclaration(cartId: string, minAge: number) {
    const values = { min_age: minAge, declared_at: new Date() }
    const [existing] = await this.listAgeDeclarations({ cart_id: cartId }, { take: 1 })
    if (existing) {
      return this.updateAgeDeclarations({ id: existing.id, ...values })
    }
    try {
      return await this.createAgeDeclarations({ cart_id: cartId, ...values })
    } catch (error) {
      if (!uniqueViolationKeys(error)?.includes("cart_id")) {
        throw error
      }
      const [stored] = await this.listAgeDeclarations({ cart_id: cartId }, { take: 1 })
      if (!stored) {
        throw error
      }
      return this.updateAgeDeclarations({ id: stored.id, ...values })
    }
  }

  /** The IP address the consent was given from; null when none was seen or it cannot be read. */
  ipOf(consent: { cart_id: string; ip_encrypted: string | null }): string | null {
    if (!consent.ip_encrypted) {
      return null
    }
    try {
      return decryptPii(consent.ip_encrypted, this.encryptionKey, ipContext(consent.cart_id))
    } catch {
      // A key changed or a value tampered with: shown as unknown, never a failed page
      return null
    }
  }

  /**
   * Keeps the order's copy of a contract once: a copy already kept is
   * returned as it is, never replaced.
   */
  async keepOrderCopy(input: OrderCopyInput): Promise<{ id: string; created: boolean }> {
    const [existing] = await this.listLegalOrderCopies(
      { order_id: input.order_id, kind: input.kind },
      { take: 1, select: ["id"] }
    )
    if (existing) {
      return { id: existing.id, created: false }
    }
    try {
      const created = await this.createLegalOrderCopies({
        order_id: input.order_id,
        kind: input.kind,
        version: input.version,
        document_id: input.document_id,
        ...(input.locale ? { locale: input.locale } : {}),
        title: input.title,
        html_encrypted: encryptPii(
          input.html,
          this.encryptionKey,
          copyContext(input.order_id, input.kind)
        ),
        html_hash: sha256(input.html),
      })
      return { id: created.id, created: true }
    } catch (error) {
      if (!uniqueViolationKeys(error)?.includes("order_id")) {
        throw error
      }
      return this.keepOrderCopy(input)
    }
  }

  /** The order's copy of a contract, its HTML checked against the hash it was kept with. */
  async readOrderCopy(orderId: string, kind: LegalKind) {
    const [row] = await this.listLegalOrderCopies({ order_id: orderId, kind }, { take: 1 })
    if (!row) {
      return null
    }
    let html: string | null = null
    try {
      html = decryptPii(row.html_encrypted, this.encryptionKey, copyContext(orderId, kind))
    } catch {
      // Unreadable (a key changed, the row tampered with): said so, never a failed page
    }
    return {
      kind,
      version: row.version,
      locale: row.locale,
      title: row.title,
      html: html ?? "",
      html_hash: row.html_hash,
      intact: html !== null && sha256(html) === row.html_hash,
      created_at: new Date(row.created_at).toISOString(),
    }
  }
}

export default LegalModuleService
