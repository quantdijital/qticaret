import { z } from "@medusajs/framework/zod"

/**
 * The Docker provisioner's variables (F16.4, adr/0091 §2), part of the
 * control plane's env schema (lib/env.ts). The provisioner itself is not
 * written yet: `CP_PROVISIONER=docker` stays refused, and these are read
 * with it only.
 *
 * `CP_DOCKER_PG_ADMIN_URL`: the shared Postgres server's administrative
 * login, used to make and drop `qt_tenant_<…>` and its role, nothing else.
 * Straight to Postgres, never through PgBouncer (DDL, adr/0091 §7.2). A
 * name on the platform's internal network only (a Docker service,
 * `postgres`, or a name under `.internal`/`.local`): never this
 * container's loopback, an address or a public name. No query string or
 * fragment: the pg driver reads connection settings from it (`host=`,
 * `sslmode=`…), which could send the connection elsewhere than the host
 * checked here (C10 review L4). Never the control plane's own
 * `DATABASE_URL`. The answers name the variable, never the value.
 */
export const DOCKER_PROVISIONER_ENV = {
  CP_DOCKER_PG_ADMIN_URL: z
    .url({ protocol: /^postgres(ql)?$/, error: "must be a postgres:// URL" })
    .optional(),
}

const LABEL = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
// A service name, or a name in a zone of its own under .internal/.local
const INTERNAL_HOST = new RegExp(`^(?:${LABEL}|(?:${LABEL}\\.){2,}(?:internal|local))$`)
// The host and the cloud's metadata service, never a database here
const HOST_NAMES = /(?:^|\.)(?:docker\.internal|metadata\.google\.internal)$/
// A number the resolver reads as an address (`2130706433`, `0x7f000001`)
const NUMERIC = /^(?:0x[0-9a-f]*|\d+)$/
const LOOPBACK_NAMES = new Set(["localhost", "ip6-localhost", "ip6-loopback"])

/** Why `value` may not be the Docker provisioner's admin URL, or null. */
export function dockerAdminUrlProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "must be a postgres:// URL"
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return "must be a postgres:// URL"
  }
  if (url.search !== "" || url.hash !== "" || value.includes("?") || value.includes("#")) {
    return "must have no query string or fragment"
  }
  const host = url.hostname.toLowerCase()
  if (
    !INTERNAL_HOST.test(host) ||
    LOOPBACK_NAMES.has(host) ||
    NUMERIC.test(host) ||
    HOST_NAMES.test(host)
  ) {
    return "must name a host on the internal network (a service name or in a zone under .internal/.local)"
  }
  if (url.username === "" || url.pathname.length <= 1) {
    return "must name a user and a database"
  }
  return null
}

/** The same server and user (scheme, case, default port and encoding aside). */
function sameLogin(a: string, b: string): boolean {
  const login = (value: string): string | null => {
    try {
      const url = new URL(value)
      const user = decodeURIComponent(url.username)
      return `${url.hostname.toLowerCase()}:${url.port || "5432"}:${user}`
    } catch {
      return null
    }
  }
  const first = login(a)
  return first !== null && first === login(b)
}

interface DockerEnv {
  CP_PROVISIONER?: string | undefined
  CP_DOCKER_PG_ADMIN_URL?: string | undefined
  DATABASE_URL?: string | undefined
}

/** The cross-variable rules, added to the control plane's schema; messages name variables only. */
export function checkDockerProvisionerEnv(
  env: DockerEnv,
  issue: (path: "CP_PROVISIONER" | "CP_DOCKER_PG_ADMIN_URL", message: string) => void
): void {
  const admin = env.CP_DOCKER_PG_ADMIN_URL
  if (env.CP_PROVISIONER === "docker") {
    issue("CP_PROVISIONER", "docker is not implemented yet (F16.4: no DockerProvisioner)")
    if (admin === undefined) {
      issue("CP_DOCKER_PG_ADMIN_URL", "is required with CP_PROVISIONER=docker")
    }
  }
  if (admin === undefined) {
    return
  }
  if (env.CP_PROVISIONER !== "docker") {
    issue("CP_DOCKER_PG_ADMIN_URL", "is read with CP_PROVISIONER=docker only")
  }
  const problem = dockerAdminUrlProblem(admin)
  if (problem) {
    issue("CP_DOCKER_PG_ADMIN_URL", problem)
  }
  if (env.DATABASE_URL !== undefined && sameLogin(admin, env.DATABASE_URL)) {
    issue("CP_DOCKER_PG_ADMIN_URL", "must differ from DATABASE_URL")
  }
}
