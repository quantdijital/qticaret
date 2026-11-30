import { isLocalEnv, tenantNamespace } from "@qticaret/server-kit"

/** The env values the shop's Redis namespace is made from. */
export interface NamespaceEnv {
  DATABASE_URL: string
  NODE_ENV?: string | undefined
  TENANT_ID?: string | undefined
}

/**
 * The shop's Redis namespace (server-kit `tenantNamespace`): every key the
 * shop writes to a shared Redis carries it (locks, cache versions, rate
 * limits, its own stores). Call this, never `tenantNamespace` directly, so
 * every one of them agrees.
 *
 * Deployed, it is the shop's TENANT_ID (required there, control-plane/env):
 * the running shop behind PgBouncer and a script connecting directly name
 * their database differently but are the same shop. On a developer's
 * machine and in tests it stays the database's server and name: no
 * PgBouncer there, and locally provisioned shops, which carry a TENANT_ID
 * too, keep the keys they have. A test file adds its run (QT_TEST_RUN).
 */
export function shopNamespace(
  env: NamespaceEnv,
  testRun: string | undefined = process.env["QT_TEST_RUN"]
): string {
  const tenantId = isLocalEnv(env) ? undefined : env.TENANT_ID
  return tenantNamespace(env.DATABASE_URL, env.NODE_ENV, testRun, tenantId)
}
