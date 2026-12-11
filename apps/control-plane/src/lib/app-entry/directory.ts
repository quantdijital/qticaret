import { DEFAULT_MAX_SKEW_SECONDS } from "@qticaret/server-kit"
import { staffDirectorySchema } from "@qticaret/types/control-plane"
import { directoryEmailHash } from "./email-hash"

/**
 * What the control plane takes of a shop's signed staff directory (adr/0094
 * Ek 2026-12-11 §5), once its signature passed (the usage report's rules,
 * lib/fleet/usage-rules.ts):
 *
 * - the exact bytes signed, held to the contract's strict schema: 400
 *   `staff_directory.invalid` for anything else
 * - its `tenant_id` is the signer's: another shop's is 403 `staff_directory.wrong_tenant`
 * - its own time within ±5 minutes of ours: else 400 `staff_directory.stale`
 *
 * The addresses become their keyed hashes here, in the route: no address
 * reaches the workflow, a log or a row.
 */

export const DIRECTORY_MAX_SKEW_MS = DEFAULT_MAX_SKEW_SECONDS * 1000

export type DirectoryCheck =
  | { ok: true; emailHashes: string[]; reportedAt: string }
  | { ok: false; status: 400 | 403; message: string }

const refuse = (status: 400 | 403, message: string): DirectoryCheck => ({
  ok: false,
  status,
  message,
})

export function checkStaffDirectory(
  raw: string,
  signerTenantId: string,
  now: Date,
  /** The keyed hash (`directoryEmailHash`; a test passes its own). */
  hash: (email: string) => string = directoryEmailHash
): DirectoryCheck {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return refuse(400, "staff_directory.invalid")
  }
  const parsed = staffDirectorySchema.safeParse(json)
  if (!parsed.success) {
    return refuse(400, "staff_directory.invalid")
  }
  const report = parsed.data
  if (report.tenant_id !== signerTenantId) {
    return refuse(403, "staff_directory.wrong_tenant")
  }
  const at = new Date(report.sent_at)
  if (Math.abs(now.getTime() - at.getTime()) > DIRECTORY_MAX_SKEW_MS) {
    return refuse(400, "staff_directory.stale")
  }
  return {
    ok: true,
    emailHashes: [...new Set(report.emails.map((email) => hash(email)))],
    reportedAt: at.toISOString(),
  }
}
