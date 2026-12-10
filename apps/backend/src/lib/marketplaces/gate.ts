import { createHash } from "node:crypto"
import { parseEnv } from "../env"
import type { Env } from "../env"
import { shopNamespace } from "../redis"

/**
 * Whether a channel's work may run here and now (adr/0092 §7, §10;
 * docs/entegrasyonlar/pazaryeri.md §9).
 *
 * The instance: a copy restored from a backup (staging, a developer's
 * machine) holds the sealed key and `enabled` too, and would write stock to
 * the real marketplace and take its orders twice. The account binds the
 * channel to the instance that connected it; elsewhere nothing runs until
 * it is connected again there. The instance's identity is the
 * installation's own INSTANCE_ID when set (the control plane makes one per
 * installation; a copy restored from a backup into the same tenant does
 * not carry it: security review O1), else the shop's Redis namespace
 * hashed (`shopNamespace`: the TENANT_ID where deployed, the database's
 * server and name on a developer's machine). Setting INSTANCE_ID later
 * changes the identity: the channels are connected again once.
 */

export type ChannelWork =
  | "catalog"
  | "listings"
  | "stock"
  | "orders"
  | "fulfillment"
  | "webhook"
  | "questions"
  | "settlements"
  /** The product import (adr/0092 Ek 2026-12-03): reads the marketplace, writes our catalogue. */
  | "import"

export type GateRefusal = "instance_unbound" | "not_connected" | "paused" | "suspended_auth"

export interface GateInput {
  state: string
  bound_instance: string | null
}

/** Paused by the shop, or by the plan (its flag off, the package suspended: adr/0092 §7). */
const PAUSED_STATES: ReadonlySet<string> = new Set(["paused", "paused_zero", "suspended_plan"])

/** The work a paused channel still does: a sold order is fetched and its package told. */
const RUNS_WHEN_PAUSED: ReadonlySet<ChannelWork> = new Set([
  "orders",
  "fulfillment",
  "webhook",
  "catalog",
  // Reads and the shop's answers to its buyers (T-P9): a paused channel still sells what it sold
  "questions",
  "settlements",
  // Reads only on the marketplace; the shop brings its own products in
  "import",
])

/**
 * Null when the work may run. A channel connected before S1 has no
 * binding: its catalogue reads still run (they write nothing anywhere);
 * any other work waits for the account to be saved again.
 */
export function gateRefusal(
  gate: GateInput | null,
  instance: string,
  work: ChannelWork
): GateRefusal | null {
  if (!gate?.bound_instance) {
    return work === "catalog" ? null : "not_connected"
  }
  if (gate.bound_instance !== instance) {
    return "instance_unbound"
  }
  if (gate.state === "suspended_auth") {
    // The thirty-minute account check (and its order fetch) is the way back, not the jobs
    return "suspended_auth"
  }
  if (PAUSED_STATES.has(gate.state) && !RUNS_WHEN_PAUSED.has(work)) {
    return "paused"
  }
  return null
}

/** This instance's identity, as `bound_instance` keeps it. */
export function currentInstance(env: Env = parseEnv()): string {
  const source = env.INSTANCE_ID ? `instance:${env.INSTANCE_ID}` : shopNamespace(env)
  return createHash("sha256").update(source).digest("hex").slice(0, 32)
}
