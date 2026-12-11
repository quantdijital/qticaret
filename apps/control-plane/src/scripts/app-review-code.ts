import type { ExecArgs } from "@medusajs/framework/types"
import { newEntryCode } from "../lib/app-entry/codes"
import { directoryEmailHash, entryCodeHash, normalisedEmail } from "../lib/app-entry/email-hash"

/**
 * Makes App Review's fixed entry code (adr/0094 Ek 2026-12-11 §8): six
 * random digits and their keyed hash for one address, under this server's
 * `CP_HASH_KEY` (run it where the control plane runs: another key makes a
 * hash that never matches). The code is printed once, for App Store
 * Connect's sign-in fields, and kept nowhere; the control plane's env gets
 * the two lines printed. A new run makes a new code (the old one stops
 * once the env is changed); a changed `CP_HASH_KEY` needs a new run.
 *
 * `pnpm --filter control-plane cp:app-review-code email=<reviewer address>`
 */
export default function appReviewCode({ args }: ExecArgs): Promise<void> {
  const email = normalisedEmail(
    args.find((arg) => arg.startsWith("email="))?.slice("email=".length) ?? ""
  )
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("cp:app-review-code: give email=<reviewer address>")
  }
  const code = newEntryCode()
  const hash = entryCodeHash(directoryEmailHash(email), code)
  process.stdout.write(
    [
      "cp:app-review-code: put these two lines in the control plane's env, then restart it:",
      `APP_REVIEW_EMAIL=${email}`,
      `APP_REVIEW_CODE_HASH=${hash}`,
      `The code for App Store Connect's sign-in fields (shown once, kept nowhere): ${code}`,
      "",
    ].join("\n")
  )
  return Promise.resolve()
}
