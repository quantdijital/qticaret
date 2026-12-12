import { parseAgeRecipients } from "@qticaret/server-kit/escrow"
import { parseEnv } from "../env"
import { join } from "node:path"
import { accessSync, constants } from "node:fs"
import { DockerProvisioner } from "./docker/docker-provisioner"
import { limitsOf } from "./docker/limits"
import { FakeProvisioner } from "./fake-provisioner"
import { repoRoot } from "./local/layout"
import { LocalProvisioner } from "./local/local-provisioner"
import { ProvisioningError } from "./provisioner"
import { roleLimitsOf } from "./role-limits"
import type { TenantProvisioner } from "./provisioner"

/** Where a local shop reaches the control plane (adr/0061 §6.3: this machine's port 9100). */
export const LOCAL_CONTROL_PLANE_URL = "http://localhost:9100"

let held: { key: string; provisioner: TenantProvisioner } | undefined

/**
 * The provisioner `CP_PROVISIONER` names (Ek C10); its own checks run when
 * it is made (local: development and a Postgres here only; fake: tests
 * only). None configured: `cp.provisioner_unavailable`.
 */
export function provisioner(): TenantProvisioner {
  const env = parseEnv()
  const key = [
    env.CP_PROVISIONER,
    env.NODE_ENV,
    env.CP_LOCAL_PG_ADMIN_URL,
    env.REDIS_URL,
    env.MAILPIT_URL,
    env.CP_LOCAL_CONTROL_PLANE_URL,
    env.CP_LOCAL_PG_EXEC,
    env.CP_ESCROW_RECIPIENTS,
    env.CP_LOCAL_PG_POOLER,
    env.CP_LOCAL_SHOP_SPLIT,
    // The Docker shops' panel and storefront domains (review L1)
    env.PLATFORM_DOMAIN,
    env.STOREFRONT_DOMAIN,
    env.STAFF_APP_ORIGINS,
    JSON.stringify(roleLimitsOf(env)),
    JSON.stringify(Object.entries(env).filter(([name]) => name.startsWith("CP_DOCKER_"))),
  ].join("|")
  if (held?.key === key) {
    return held.provisioner
  }
  let made: TenantProvisioner
  switch (env.CP_PROVISIONER) {
    case "local":
      made = new LocalProvisioner({
        nodeEnv: env.NODE_ENV,
        adminUrl: env.CP_LOCAL_PG_ADMIN_URL ?? "",
        redisUrl: env.REDIS_URL ?? null,
        mailpitUrl: env.EMAIL_TRANSPORT === "mailpit" ? (env.MAILPIT_URL ?? null) : null,
        controlPlaneUrl: new URL(env.CP_LOCAL_CONTROL_PLANE_URL ?? LOCAL_CONTROL_PLANE_URL).origin,
        staffAppOrigins: env.STAFF_APP_ORIGINS ?? null,
        // Audit 3.2: backups go to the same offline keys as the escrow
        backupRecipients: parseAgeRecipients(env.CP_ESCROW_RECIPIENTS, "CP_ESCROW_RECIPIENTS"),
        pgExec: env.CP_LOCAL_PG_EXEC ?? null,
        pooler: env.CP_LOCAL_PG_POOLER ?? null,
        roleLimits: roleLimitsOf(env),
        split: env.CP_LOCAL_SHOP_SPLIT === "on",
      })
      break
    case "fake":
      made = new FakeProvisioner(env.NODE_ENV)
      break
    case "docker":
      made = dockerProvisioner(env)
      break
    case undefined:
      throw new ProvisioningError("cp.provisioner_unavailable")
  }
  held = { key, provisioner: made }
  return made
}

/** F16.4: the env's checks (lib/env.ts, docker-env.ts) passed; the provisioner checks again. */
function dockerProvisioner(env: ReturnType<typeof parseEnv>): DockerProvisioner {
  const required = (value: string | undefined): string => {
    if (value === undefined) {
      throw new ProvisioningError("cp.provisioner_unavailable")
    }
    return value
  }
  return new DockerProvisioner({
    adminUrl: required(env.CP_DOCKER_PG_ADMIN_URL),
    redisAdminUrl: required(env.CP_DOCKER_REDIS_ADMIN_URL),
    s3AdminUrl: required(env.CP_DOCKER_S3_ADMIN_URL),
    image: required(env.CP_DOCKER_IMAGE),
    redisImage: required(env.CP_DOCKER_REDIS_IMAGE),
    storefrontImage: required(env.CP_DOCKER_STOREFRONT_IMAGE),
    network: required(env.CP_DOCKER_NETWORK),
    stateDir: required(env.CP_DOCKER_STATE_DIR),
    zone: env.CP_DOCKER_TENANT_ZONE ?? "tenants.internal",
    // The shops' panels under the platform's domain, their fallback storefronts under
    // STOREFRONT_DOMAIN when set (adr/0091 addendum 2026-12-02 §1)
    publicDomain: env.PLATFORM_DOMAIN,
    storefrontDomain: env.STOREFRONT_DOMAIN ?? null,
    controlPlaneUrl: new URL(required(env.CP_DOCKER_CONTROL_PLANE_URL)).origin,
    sharedEnvFile: env.CP_DOCKER_SHOP_ENV_FILE ?? null,
    // adr/0094 Ek 2026-12-11: the staff app's origins, every shop's CORS
    staffAppOrigins: env.STAFF_APP_ORIGINS ?? null,
    pgTls: env.CP_DOCKER_PG_TLS !== "off",
    pooler: env.CP_DOCKER_PG_POOLER ?? null,
    layout: env.CP_DOCKER_SHOP_LAYOUT ?? "shared",
    splitShops: new Set((env.CP_DOCKER_SPLIT_SHOPS ?? "").split(",").filter(Boolean)),
    // Audit 3.2: backups go to the same offline keys as the escrow
    backupRecipients: parseAgeRecipients(env.CP_ESCROW_RECIPIENTS, "CP_ESCROW_RECIPIENTS"),
    backupScript: env.CP_DOCKER_BACKUP_SCRIPT ?? join(repoRoot(), "infra", "backup", "backup.sh"),
    roleLimits: roleLimitsOf(env),
    limits: limitsOf(env),
    dockerBin: env.CP_DOCKER_BIN ?? dockerOnPath(),
  })
}

/** `docker` on PATH, as an absolute path (no host path is written in the code). */
export function dockerOnPath(): string {
  for (const dir of (process.env["PATH"] ?? "").split(":").filter((each) => each.startsWith("/"))) {
    try {
      accessSync(join(dir, "docker"), constants.X_OK)
      return join(dir, "docker")
    } catch {
      // Not here
    }
  }
  throw new ProvisioningError("cp.provisioner_unavailable")
}
