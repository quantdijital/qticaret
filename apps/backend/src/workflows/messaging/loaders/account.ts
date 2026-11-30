import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { logger } from "../../../lib/logging"
import type { AnnouncementVars, ResetVars, VerifyVars } from "../../../lib/messaging/templates"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import type { StoreSettings } from "../../../modules/platform-settings/sections"
import { brandOf } from "../brand"
import type { MessageLocale } from "../../../lib/errors/messages"
import {
  DATE_LOCALE_TAGS,
  DEFAULT_MESSAGE_LOCALE,
  isMessageLocale,
} from "../../../lib/messaging/locale"
import type { Loaded } from "./types"
import { localeField } from "./types"

type Container = Pick<MedusaContainer, "resolve">
type Extra = Readonly<Record<string, string>>

/** The storefront page a reset link opens (F18 builds it), with the token and the address. */
export const RESET_PATH = "/hesap/sifre-yenile"

/** The same page per storefront language (the route map's `accountReset`, `packages/ui/src/routes.ts`). */
const RESET_PATHS: Readonly<Record<MessageLocale, string>> = {
  tr: RESET_PATH,
  en: "/en/account/reset",
}

/** The storefront page that confirms an address (F18 builds it), with Medusa's code. */
export const VERIFY_PATH = "/hesap/dogrula"

/** The same page per storefront language (the route map's `accountVerify`). */
const VERIFY_PATHS: Readonly<Record<MessageLocale, string>> = {
  tr: VERIFY_PATH,
  en: "/en/account/verify",
}

/**
 * A customer's reset link (auth.password_reset). The link needs the
 * storefront's address: without a domain there is nowhere to send them,
 * and nothing is sent.
 */
export async function loadPasswordReset(
  container: Container,
  _resourceId: string,
  extra: Extra
): Promise<Loaded<ResetVars> | null> {
  const { email, token } = extra
  // The language its request named (docs/24 E3): the e-mail's and the page's
  const locale = isMessageLocale(extra["locale"]) ? extra["locale"] : DEFAULT_MESSAGE_LOCALE
  const { storefrontUrl } = await brandOf(container)
  if (!email || !token || !storefrontUrl) {
    logger.info({
      event: "messaging.not_sent",
      template: "account.password_reset",
      reason: "no_link",
    })
    return null
  }
  return {
    vars: {
      resetUrl: `${storefrontUrl}${RESET_PATHS[locale]}#${new URLSearchParams({ token, email }).toString()}`,
    },
    recipients: { email },
    receiverId: null,
    resourceType: "auth_identity",
    ...localeField(locale),
  }
}

/**
 * The code to confirm an e-mail address (auth.verification_requested), to
 * the address itself: a link to the storefront's page once there is a
 * domain, and the code to paste either way.
 */
export async function loadVerification(
  container: Container,
  _resourceId: string,
  extra: Extra
): Promise<Loaded<VerifyVars> | null> {
  const { email, code, expires_at: expiresAt } = extra
  if (!email || !code) {
    return null
  }
  // The language its request named (docs/24 E): the e-mail's, the page's and the date's
  const locale = isMessageLocale(extra["locale"]) ? extra["locale"] : DEFAULT_MESSAGE_LOCALE
  const store = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("store")) as unknown as StoreSettings
  const { storefrontUrl } = await brandOf(container)
  const expires = expiresAt ? new Date(expiresAt) : null
  return {
    vars: {
      code,
      verifyUrl: storefrontUrl
        ? `${storefrontUrl}${VERIFY_PATHS[locale]}?${new URLSearchParams({ code }).toString()}`
        : null,
      expiresAt:
        expires && !Number.isNaN(expires.getTime())
          ? new Intl.DateTimeFormat(DATE_LOCALE_TAGS[locale], {
              dateStyle: "long",
              timeStyle: "short",
              timeZone: store.timezone,
            }).format(expires)
          : null,
    },
    recipients: { email },
    receiverId: null,
    resourceType: "auth_identity",
    ...localeField(locale),
  }
}

/**
 * A shop's announcement to one customer (F9.5): the words come with the
 * send (F10's campaigns), the addresses from the customer. Whether it may
 * go is deliver()'s: commercial, so only with consent on the channel.
 */
export async function loadAnnouncement(
  container: Container,
  customerId: string,
  extra: Extra
): Promise<Loaded<AnnouncementVars> | null> {
  const { title, body, url } = extra
  if (!title || !body) {
    return null
  }
  const { data } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "customer", fields: ["email", "phone"], filters: { id: customerId } })
  const customer = data[0] as { email: string | null; phone: string | null } | undefined
  if (!customer) {
    return null
  }
  return {
    vars: { title, body, url: url ?? null },
    recipients: { email: customer.email, sms: customer.phone },
    receiverId: customerId,
    resourceType: "customer",
  }
}
