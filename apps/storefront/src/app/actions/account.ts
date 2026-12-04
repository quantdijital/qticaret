"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"
import type { ChallengeResult } from "@qticaret/ui"
import {
  claimCart,
  confirmVerification,
  createCustomer,
  login,
  refreshToken,
  registerIdentity,
  requestPasswordReset,
  requestVerification,
  resetPassword,
} from "@/lib/account/auth"
import { accountToken } from "@/lib/account/complete"
import { accountError, safeNext } from "@/lib/account/errors"
import { CLAIM_NOTICE, claimInvite, inviteOf } from "@/lib/account/invite"
import {
  claimsOf,
  endSession,
  forgetPending,
  pendingToken,
  rememberInvite,
  rememberPending,
  startSession,
  takeInvite,
} from "@/lib/account/session"
import { forgetResetLink } from "@/lib/account/reset-cookie"
import { cartIdFromCookie, forgetCart } from "@/lib/cart/cookie"
import { isStoreApiError } from "@/lib/store-api/errors"
import { storeCall } from "@/lib/store-api/server"
import { gateAsk, gated, gateHeaders, underGate } from "@/lib/store-api/gate"
import { routeTo } from "@qticaret/ui/routes"
import { requestLocale } from "@/lib/i18n/request"

const NONE = null
const failed = (error: string): ChallengeResult => ({ ok: false, error, challenge: NONE })

const Email = z.email().max(254)
// The backend's policy decides (adr/0043); this only keeps nonsense from the wire
const Password = z.string().min(1).max(256)
const Challenge = z
  .string()
  .regex(/^[\w.-]{1,300}$/)
  .optional()
  .or(z.literal("").transform(() => undefined))

/** What the bot checks want of the form (a proof of work, Turnstile), or the refusal in words' key. */
function answered(error: unknown, fallback: string): ChallengeResult {
  return gateAsk(error) ?? failed(accountError(error, fallback))
}

/** The key that names the account (`complete.ts`), or the refusal in words' key. */
async function withAccount(token: string): Promise<string | ChallengeResult> {
  const answer = await accountToken(token)
  return "token" in answer ? answer.token : failed(answer.refused)
}

/** Signed in: the session, the open cart made the customer's, the page the shopper came for. */
async function signedIn(token: string, next: string | null): Promise<never> {
  const locale = await requestLocale()
  await startSession(token)
  await forgetPending()
  const cartId = await cartIdFromCookie()
  if (cartId) {
    // A cart that cannot move (ordered, another's) stays as it is
    await claimCart(cartId, token).catch(() => undefined)
  }
  // An invited customer's old shop's orders, reviews and addresses (F14 G6)
  const invite = await takeInvite()
  const taken = invite ? await claimInvite(invite, token) : null
  revalidatePath("/", "layout")
  const account = routeTo("account", locale)
  // The account page says how an invite's claim went, unless the shopper came for another page
  redirect(
    safeNext(next) ??
      (taken === null
        ? account
        : `${account}?davet=${taken ? CLAIM_NOTICE.taken : CLAIM_NOTICE.failed}`)
  )
}

const Login = z.object({
  email: Email,
  password: Password,
  challenge: Challenge,
  next: z.string().max(300).optional(),
  // A migration invite's key from the sign-in link (`?davet=`); one that is not a key is ignored
  davet: z.string().max(1000).optional(),
})

export async function loginAction(
  _state: ChallengeResult,
  form: FormData
): Promise<ChallengeResult> {
  const locale = await requestLocale()
  const parsed = Login.safeParse(Object.fromEntries(form))
  if (!parsed.success) {
    return failed("account.login_failed")
  }
  const { email, password, next } = parsed.data
  let answer: Awaited<ReturnType<typeof login>>
  try {
    answer = await login(email, password, gateHeaders(form))
    // Kept once the login is known: taken when the session starts (now, or after the code)
    const invite = inviteOf(parsed.data.davet)
    if (invite) {
      await rememberInvite(invite)
    }
    if (answer.kind === "verify") {
      const asking = answer.token
      await underGate("verification", () =>
        requestVerification(asking, email, gateHeaders(form, "verification"), locale)
      )
      await rememberPending(answer.token)
    }
  } catch (error) {
    return answered(error, "account.login_failed")
  }
  if (answer.kind === "verify") {
    redirect(`${routeTo("accountVerify", locale)}?gonderildi=1`)
  }
  // A login with no customer behind it gets one here; never a silent way back to the form
  const account = await withAccount(answer.token)
  if (typeof account !== "string") {
    return account
  }
  return signedIn(account, next ?? null)
}

const Register = z.object({
  first_name: z.string().trim().min(1).max(60),
  last_name: z.string().trim().min(1).max(60),
  email: Email,
  phone: z
    .string()
    .transform((value) => value.replace(/[\s()-]/g, ""))
    .pipe(z.string().regex(/^$|^(?:\+90|0090|90|0)?5\d{9}$/)),
  password: Password,
  accept: z.literal("on").optional(),
  terms: z.literal("1").optional(),
  davet: z.string().max(200).optional(),
  challenge: Challenge,
})

/**
 * A new account: the login, the customer behind it, then the verification
 * mail; the browser keeps the login's key a quarter of an hour so the link
 * (or the code) confirms without the password again.
 */
export async function registerAction(
  _state: ChallengeResult,
  form: FormData
): Promise<ChallengeResult> {
  const locale = await requestLocale()
  const parsed = Register.safeParse(Object.fromEntries(form))
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "")
    return failed(
      field === "phone"
        ? "checkout.phone_invalid"
        : field === "email"
          ? "checkout.email_invalid"
          : field === "first_name" || field === "last_name"
            ? "checkout.name_required"
            : "account.register_failed"
    )
  }
  const input = parsed.data
  if (input.terms === "1" && input.accept !== "on") {
    return failed("account.terms_required")
  }
  let token: string
  try {
    token = await registerIdentity(input.email, input.password, gateHeaders(form))
    await createCustomer(token, {
      first_name: input.first_name,
      last_name: input.last_name,
      ...(input.phone ? { phone: input.phone } : {}),
    })
    // Kept before the code is asked: a send again after the code's own check resumes here
    await rememberPending(token)
  } catch (error) {
    const kept = await resumedRegistration(error)
    if (!kept) {
      return answered(error, "account.register_failed")
    }
    token = kept
  }
  try {
    await underGate("verification", () =>
      requestVerification(token, input.email, gateHeaders(form, "verification"), locale)
    )
    if (input.davet) {
      await rememberInvite(input.davet)
    }
  } catch (error) {
    return answered(error, "account.register_failed")
  }
  // `yeni`: the account was just made (the sign-up event, docs/20)
  redirect(`${routeTo("accountVerify", locale)}?gonderildi=1&yeni=1`)
}

/**
 * The same form sent again after its verification code's check (a
 * Turnstile token, or its stand-in while Cloudflare cannot answer): the
 * login and its account were made by the first send, which kept the
 * login's key. The backend now says the address is taken; the key kept
 * is taken up instead, so the shopper goes on to the code and is never
 * stuck. Only a refusal for an existing address, and only with a live key
 * this browser kept (the code request is bound to that login's own address).
 */
async function resumedRegistration(error: unknown): Promise<string | null> {
  if (
    !isStoreApiError(error) ||
    accountError(error, "account.register_failed") !== "account.email_taken"
  ) {
    return null
  }
  const kept = await pendingToken()
  if (!kept) {
    return null
  }
  const { exp } = claimsOf(kept)
  return exp === undefined || exp * 1000 > Date.now() ? kept : null
}

const Verify = z.object({
  code: z.string().regex(/^[\w-]{10,128}$/),
  email: Email.optional().or(z.literal("").transform(() => undefined)),
  password: Password.optional().or(z.literal("").transform(() => undefined)),
  challenge: Challenge,
})

/**
 * The e-mail confirmed with its code, by the login that asked for it: the
 * key this browser kept, or a fresh sign-in when it has none. Then the
 * key, refreshed, names the account and the session starts.
 */
export async function verifyAction(
  _state: ChallengeResult,
  form: FormData
): Promise<ChallengeResult> {
  const locale = await requestLocale()
  const parsed = Verify.safeParse(Object.fromEntries(form))
  if (!parsed.success) {
    return failed("account.code_invalid")
  }
  const { code, email, password } = parsed.data
  let token = await pendingToken()
  let fresh: string
  try {
    if (!token) {
      if (!email || !password) {
        return failed("account.login_failed")
      }
      const answer = await login(email, password, gateHeaders(form))
      // Verified already (a second click on the link): nothing to confirm
      token = answer.token
      if (answer.kind === "verify") {
        await confirmVerification(token, code)
      }
    } else {
      await confirmVerification(token, code)
    }
    fresh = await refreshToken(token)
  } catch (error) {
    return answered(error, "account.code_invalid")
  }
  // Confirmed: a login with no customer behind it gets one now (`complete.ts`)
  const account = await withAccount(fresh)
  if (typeof account !== "string") {
    await forgetPending()
    return account
  }
  return signedIn(account, `${routeTo("account", locale)}?hosgeldin=1`)
}

export async function forgotAction(
  _state: ChallengeResult,
  form: FormData
): Promise<ChallengeResult> {
  const locale = await requestLocale()
  const parsed = Email.safeParse(form.get("email"))
  if (!parsed.success) {
    return failed("checkout.email_invalid")
  }
  try {
    await requestPasswordReset(parsed.data, gateHeaders(form), locale)
  } catch (error) {
    // Whether the address has an account is not told (the answer is the same)
    const result = answered(error, "account.reset_failed")
    if (result.challenge || result.turnstile || result.error === "errors.too_many_requests") {
      return result
    }
  }
  redirect(`${routeTo("accountRecover", locale)}?gonderildi=1`)
}

const Reset = z.object({
  token: z
    .string()
    .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/)
    .max(4096),
  password: Password,
})

export async function resetAction(
  _state: ChallengeResult,
  form: FormData
): Promise<ChallengeResult> {
  const locale = await requestLocale()
  const parsed = Reset.safeParse(Object.fromEntries(form))
  if (!parsed.success) {
    return failed("account.reset_link_invalid")
  }
  try {
    await resetPassword(parsed.data.token, parsed.data.password)
  } catch (error) {
    return answered(error, "account.reset_link_invalid")
  }
  await endSession()
  await forgetResetLink()
  redirect(`${routeTo("accountLogin", locale)}?sifre=1`)
}

/** Signs out: the session goes, and the cart with it (it is the customer's now). */
export async function logoutAction(): Promise<void> {
  await endSession()
  await forgetPending()
  await forgetCart()
  revalidatePath("/", "layout")
  redirect("/")
}

const Lookup = z.object({
  display_id: z
    .string()
    .transform((value) => value.replace(/^#/, "").trim())
    .pipe(z.string().regex(/^\d{1,10}$/)),
  email: Email,
  challenge: Challenge,
})

/**
 * "Find my order" (adr/0037 §2): the order's number and its e-mail; the
 * backend mails the order's link when they match and answers the same
 * either way, so nothing is told here.
 */
export async function lookupAction(
  _state: ChallengeResult,
  form: FormData
): Promise<ChallengeResult> {
  const locale = await requestLocale()
  const parsed = Lookup.safeParse(Object.fromEntries(form))
  if (!parsed.success) {
    return failed("account.lookup_failed")
  }
  const { display_id, email } = parsed.data
  try {
    await storeCall("/store/order-lookup", {
      method: "POST",
      body: { display_id: Number(display_id), email },
      ...gated(form),
    })
  } catch (error) {
    return answered(error, "account.lookup_failed")
  }
  redirect(`${routeTo("orderLookup", locale)}?gonderildi=1`)
}
