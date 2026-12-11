/**
 * Proving oneself again for a sensitive change (F12.6, adr/0040 §3): the
 * API answers 428 until the request carries a proof in its headers; the
 * dialog (`ReauthHost`) asks for it and the call is made again with it.
 * The server decides when to ask: after a proof it lets the session's
 * ordinary changes through for a quarter of an hour (adr/0040 Ek
 * 2026-12-07), so every call is first made without one.
 */

// TODO(adr/0094 Ek §4): "Face ID ile onayla" in the store app once the server accepts a
// Face ID–unlocked secret as a proof (features/native/biometric.ts); none exists yet
export type ReauthMethod = "totp" | "recovery_code" | "password"

export interface ReauthProof {
  method: ReauthMethod
  secret: string
}

export interface ReauthOptions {
  /**
   * A strict change (payment accounts, the bank account, a new API key, an
   * owner made or unmade, 2FA off or its codes): with 2FA on, only a code
   * proves it, every time (adr/0040 Ek 2026-12-07).
   */
  strict?: boolean
}

export interface ReauthAsk {
  /** The last proof was refused: say so, ask again. */
  failed: boolean
  /** Only a code will do (with 2FA on): the dialog offers no password. */
  strict: boolean
  answer: (proof: ReauthProof | null) => void
}

/** The person closed the dialog: the change is not made, nothing to report. */
export class ReauthCancelled extends Error {
  readonly cancelled = true
  constructor() {
    super("reauth_cancelled")
  }
}

let asker: ((ask: ReauthAsk) => void) | null = null

/** The dialog registers here; one at a time. */
export function setReauthAsker(next: ((ask: ReauthAsk) => void) | null): void {
  asker = next
}

const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status

/** The headers that carry a proof; the secret percent-encoded, as a password may hold "ş". */
export const reauthHeaders = (proof: ReauthProof): Record<string, string> => ({
  "x-reauth-method": proof.method,
  "x-reauth-secret": encodeURIComponent(proof.secret),
})

/**
 * A call that may need the person to prove themselves: asked on a 428,
 * made again with the proof. `extra` goes into the request's options:
 * nothing the first time, the proof's headers after.
 */
export async function withReauth<T>(
  call: (extra: { headers?: Record<string, string> }) => Promise<T>,
  options: ReauthOptions = {}
): Promise<T> {
  try {
    // No proof the first time: most changes need none
    return await call({})
  } catch (error) {
    if (statusOf(error) !== 428 || !asker) {
      throw error
    }
  }
  // The dialog of the panel's shell, mounted while the person is signed in
  const ask = asker
  let failed = false
  for (;;) {
    const proof = await new Promise<ReauthProof | null>((resolve) => {
      ask({ failed, strict: options.strict === true, answer: resolve })
    })
    if (!proof) {
      throw new ReauthCancelled()
    }
    try {
      return await call({ headers: reauthHeaders(proof) })
    } catch (error) {
      if (statusOf(error) !== 428) {
        throw error
      }
      failed = true
    }
  }
}

/** `withReauth` for a strict change: with 2FA on, the dialog asks the code only. */
export const withStrictReauth = <T>(
  call: (extra: { headers?: Record<string, string> }) => Promise<T>
): Promise<T> => withReauth(call, { strict: true })

export const isReauthCancelled = (error: unknown): boolean =>
  (error as { cancelled?: unknown } | null)?.cancelled === true
