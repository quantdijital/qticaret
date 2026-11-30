/**
 * A tenant's name for keys in a shared Redis. Tenants that share a Redis
 * (instance-per-tenant, one database each), and local dev and test runs on
 * one Redis, must not see each other's keys.
 *
 * With `tenantId` (a deployed shop's control-plane id, adr/0091) the name is
 * that id: the running shop reaches its database through PgBouncer while
 * `db:migrate` and `medusa exec` scripts connect directly, and both must
 * meet on the same locks and cache versions. Without it the name is the
 * database server and name, as before. The two forms cannot meet: an id has
 * no `:`, a database name always does.
 *
 * Medusa's test runner works in databases of its own but leaves
 * DATABASE_URL as the env file has it, often dev's: a test run
 * (`NODE_ENV=test`) is named apart, or its sign-ups would use up dev's
 * login limit. An integration test file is named apart from every other
 * (`testRun`, QT_TEST_RUN in integration-tests/setup.js): two runs at once
 * on one machine would otherwise wait on each other's locks (a fixed key
 * like `catalog:successors`) and read each other's cache versions.
 */
export function tenantNamespace(
  databaseUrl: string,
  nodeEnv?: string,
  testRun?: string,
  tenantId?: string
): string {
  const namespace = tenantId === undefined ? databaseNamespace(databaseUrl) : idNamespace(tenantId)
  if (nodeEnv !== "test") {
    return namespace
  }
  return testRun ? `${namespace}/test/${testRun}` : `${namespace}/test`
}

// Part of every key: letters, digits, `_` and `-` only, never empty
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/

function idNamespace(tenantId: string): string {
  if (!SAFE_ID.test(tenantId)) {
    // The rule only: the value stays out of logs
    throw new Error("tenant id for the Redis namespace must be 1-64 of [A-Za-z0-9_-]")
  }
  return tenantId
}

function databaseNamespace(databaseUrl: string): string {
  const url = new URL(databaseUrl)
  const raw = url.pathname.slice(1)
  let name = raw
  try {
    name = decodeURIComponent(raw)
  } catch {
    // A malformed escape is kept as written rather than failing
  }
  return `${url.hostname}:${url.port || "5432"}/${name || "default"}`
}
