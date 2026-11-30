import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { hashPii, parseKey } from "@qticaret/server-kit"
import { parseEnv } from "../../lib/env"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type { ConsentEvidence } from "../../modules/messaging/types"
import type MessagingModuleService from "../../modules/messaging/service"

type Container = Pick<MedusaContainer, "resolve">

/** Where a customer's messages go: their e-mail, their phone. */
export async function customerAddresses(container: Container, customerId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "customer",
    fields: ["email", "phone"],
    filters: { id: customerId },
  })
  const customer = data[0] as { email: string | null; phone: string | null } | undefined
  if (!customer) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "customers.unknown")
  }
  return { email: customer.email, sms: customer.phone }
}

/**
 * The customer's answer on each channel, and whether they have an address
 * there. `emailUnproven`: the shopper has not shown the account's address
 * is theirs (`provenCustomer`), so its owner's answer is not shown to them.
 */
export async function customerConsents(
  container: Container,
  customerId: string,
  options: { emailUnproven?: boolean } = {}
) {
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  const addresses = await customerAddresses(container, customerId)
  const read = (channel: "email" | "sms") => {
    const address = addresses[channel]
    return address && !(channel === "email" && options.emailUnproven)
      ? messaging.consentRecordOf(channel, address)
      : Promise.resolve(null)
  }
  const [email, sms] = await Promise.all([read("email"), read("sms")])
  return {
    email: { address: addresses.email !== null, consent: email },
    sms: { address: addresses.sms !== null, consent: sms },
  }
}

/**
 * The panel's view (docs/27 M5): the channels, and the customer's consent
 * to person-level e-mail measurement, kept against their e-mail.
 */
export async function customerConsentsForStaff(container: Container, customerId: string) {
  const consents = await customerConsents(container, customerId)
  const addresses = await customerAddresses(container, customerId)
  const tracking = addresses.email
    ? await container
        .resolve<MessagingModuleService>(MESSAGING_MODULE)
        .consentRecordOf("email_tracking", addresses.email)
    : null
  return { ...consents, email_tracking: { address: addresses.email !== null, consent: tracking } }
}

/**
 * What a storefront consent is kept with (adr/0038 §2): the consent text's
 * version and a keyed hash of the IP it came from, never the IP itself.
 */
export function storefrontEvidence(
  ip: string,
  textVersion: string,
  more: ConsentEvidence = {}
): ConsentEvidence {
  const key = parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY")
  return {
    text_version: textVersion,
    ...(ip ? { ip_hash: hashPii(ip, key, "messaging.ip").slice(0, 32) } : {}),
    ...more,
  }
}
