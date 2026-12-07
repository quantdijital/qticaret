import type { EditSpec } from "../editable/types"
import { messageText } from "../texts"
import { editedBody, withBody } from "./edited-body"
import type { MessageTemplate } from "./types"

/** A password reset: the link only the event knew, so a failed send is not tried again. */
export interface ResetVars {
  resetUrl: string
}

/** Moved from the shop's old platform (F14.5): the storefront's sign-up page, the address filled in. */
export interface MigrationInviteVars {
  registerUrl: string
}

/**
 * Moved from the shop's old platform, with an account here already: the
 * storefront's sign-in page with the claim key (their old records reach
 * the account through the claim).
 */
export interface MigrationInviteSignInVars {
  signInUrl: string
}

/** An e-mail address to confirm: a link to the storefront's page, and the code it carries. */
export interface VerifyVars {
  code: string
  /** The storefront's confirmation page with the code; null until the shop has a domain. */
  verifyUrl: string | null
  /** When the code stops working, as the shopper reads it; null when not given. */
  expiresAt: string | null
}

/**
 * What the shop may reword in an account message (adr/0036 Ek 2026-11-10):
 * its name the one value. A reset and an address check are required: the
 * account cannot work without them.
 */
const accountSpec = <V>(key: string, required: boolean): EditSpec<V> => ({
  group: "account",
  required,
  tokens: { mağaza_adı: "shop" },
  fields: {
    subject: `${key}.subject`,
    preheader: `${key}.preheader`,
    heading: `${key}.heading`,
    intro: `${key}.intro`,
  },
  values: (_vars, brand) => ({ shop: brand.shopName }),
})

const RESET = accountSpec<ResetVars>("password_reset", true)
const VERIFY = accountSpec<VerifyVars>("verify_email", true)
const MIGRATION = accountSpec<MigrationInviteVars>("migration_invite", false)
const MIGRATION_SIGN_IN = accountSpec<MigrationInviteSignInVars>("migration_invite_sign_in", false)

/** "Şifrenizi yenileyin": the storefront's reset page, good for 15 minutes. */
export const passwordReset: MessageTemplate<ResetVars> = {
  name: "account.password_reset",
  kind: "transactional",
  channels: ["email"],
  retry: false,
  editable: RESET,
  ...withBody(
    editedBody(RESET, ["reset_link"], "footer.account", (vars) => ({
      reset_link: [
        { kind: "button", label: messageText("password_reset.button"), url: vars.resetUrl },
        { kind: "note", text: messageText("password_reset.ignore") },
      ],
    }))
  ),
  sample: { resetUrl: "https://magaza.example/hesap/sifre-yenile#token=ornek" },
}

/** "E-posta adresinizi doğrulayın": the code Medusa made (auth.verification_requested). */
export const verifyEmail: MessageTemplate<VerifyVars> = {
  name: "account.verify_email",
  kind: "transactional",
  channels: ["email"],
  retry: false,
  editable: VERIFY,
  ...withBody(
    editedBody(VERIFY, ["verify_code"], "footer.account", (vars) => ({
      verify_code: [
        ...(vars.verifyUrl
          ? [
              {
                kind: "button" as const,
                label: messageText("verify_email.button"),
                url: vars.verifyUrl,
              },
            ]
          : []),
        {
          kind: "details",
          title: messageText("verify_email.code_title"),
          lines: [messageText("verify_email.code_hint"), vars.code],
        },
        ...(vars.expiresAt
          ? [
              {
                kind: "note" as const,
                text: messageText("verify_email.expires", { at: vars.expiresAt }),
              },
            ]
          : []),
        { kind: "note", text: messageText("verify_email.ignore") },
      ],
    }))
  ),
  sample: {
    code: "OrnekDogrulamaKodu",
    verifyUrl: "https://magaza.example/hesap/dogrula?code=OrnekDogrulamaKodu",
    expiresAt: "28 Ekim 2026 18:15",
  },
}

/**
 * "Hesabınızı yeni mağazada açın" (F14.5, adr/0042 §6): a customer moved
 * from the shop's old platform, whose password could not move, asked to
 * open their account here. Nothing of an offer in it: it is about their
 * account and their earlier orders, so it goes as a transactional message.
 */
export const migrationInvite: MessageTemplate<MigrationInviteVars> = {
  name: "account.migration_invite",
  kind: "transactional",
  channels: ["email"],
  retry: true,
  editable: MIGRATION,
  ...withBody(
    editedBody(MIGRATION, ["account_invite"], "footer.account", (vars) => ({
      account_invite: [
        { kind: "paragraph", text: messageText("migration_invite.orders") },
        { kind: "button", label: messageText("migration_invite.button"), url: vars.registerUrl },
        { kind: "note", text: messageText("migration_invite.password") },
      ],
    }))
  ),
  sample: { registerUrl: "https://magaza.example/hesap/kayit?email=ornek%40example.com" },
}

/**
 * "Önceki siparişlerinizi hesabınıza alın" (F14.5, PR #710 security
 * review M2): a moved customer whose address has an account here already.
 * Their old orders never reach the account by the address alone: they
 * sign in with the invitation's key and the claim moves them. Its own
 * subject and intro, editable apart from the sign-up invitation's, so
 * neither one says the other's words.
 */
export const migrationInviteSignIn: MessageTemplate<MigrationInviteSignInVars> = {
  name: "account.migration_invite_sign_in",
  kind: "transactional",
  channels: ["email"],
  retry: true,
  editable: MIGRATION_SIGN_IN,
  ...withBody(
    editedBody(MIGRATION_SIGN_IN, ["account_invite"], "footer.account", (vars) => ({
      account_invite: [
        {
          kind: "button",
          label: messageText("migration_invite_sign_in.button"),
          url: vars.signInUrl,
        },
      ],
    }))
  ),
  sample: { signInUrl: "https://magaza.example/hesap/giris?davet=ornek" },
}
