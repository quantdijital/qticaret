import type { ExecArgs } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { tenantResultLine } from "@qticaret/types/control-plane"
import { logger } from "../lib/logging"
import { createOwnerInvite } from "../lib/staff/owner-invite"
import { readInput } from "./plan-import"

const ARG = "email="
// An address and its line break; anything longer is not one
const MAX_EMAIL_BYTES = 512
const email = z.email().max(254)

/**
 * The owner's address, lower-cased: `email=<address>` from `medusa exec`'s
 * plain arguments (a person at a terminal), else the first line of stdin
 * (the control plane: never on a command line). Throws without one.
 */
export function emailArg(args: readonly string[], input: string | null = null): string {
  const raw =
    args
      .find((value) => value.startsWith(ARG))
      ?.slice(ARG.length)
      .trim() ?? input?.split("\n")[0]?.trim()
  const parsed = email.safeParse(raw?.toLowerCase())
  if (!parsed.success) {
    throw new Error("invite-owner: email=<address> is required")
  }
  return parsed.data
}

/**
 * Usage: pnpm --filter @qticaret/backend tenant:invite-owner email=<address>
 * (the control plane writes the address on stdin instead)
 *
 * The setup's owner invitation (adr/0061 §5.7, Ek C10), one of the
 * provisioner's closed list of commands. Prints one machine-readable line
 * on stdout (`QT_TENANT_RESULT {...}`) and nothing else about it: the
 * provisioner builds the link from the shop panel's known origin, mails it
 * with the control plane's own sender and keeps nothing. Never run it where
 * its output is kept: the line holds the invitation's token. Running it
 * again makes a new one and voids the old.
 */
export default async function inviteOwner({ container, args }: ExecArgs): Promise<void> {
  const given = args.some((value) => value.startsWith(ARG))
  // A person at a terminal without `email=`: the usage, not a wait for Ctrl-D
  if (!given && process.stdin.isTTY) {
    emailArg(args)
  }
  const result = await createOwnerInvite(
    container,
    emailArg(args, given ? null : await readInput(process.stdin, MAX_EMAIL_BYTES))
  )
  // The status alone in the log; the token only on the result line
  logger.info({ event: "staff.owner_invite", status: result.status })
  process.stdout.write(`${tenantResultLine(result)}\n`)
}
