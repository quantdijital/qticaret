import { storefrontKeyResultSchema } from "@qticaret/types/control-plane"
import { ProvisioningError } from "../provisioner"
import type { CommandResult } from "../provisioner"
import { argvOf } from "../local/commands"
import { runShopCommand } from "./command-run"
import { cliRunEnv, docker } from "./docker-cli"
import { webNodeOptions } from "./limits"
import { containerName, labelsOf, webNetworkOf } from "./names"
import type { DockerShop } from "./names"
import { backendRunArgs, rolesOf, webBackendAlias } from "./run-args"
import type { ShopLayout } from "./run-args"
import { ensureEventsRedis, eventsRedisUrl, rollBack } from "./runtime"
import type { Runtime } from "./runtime"
import { panelOrigin, storefrontOrigin } from "./shop-env"

/**
 * The shop's storefront (F16, docs/08 "Vitrin imajı"): one `web` container
 * of the storefront image, `qt-s<no>-web`, whatever the backend's layout.
 * On the platform network under `s<no>-web.<zone>` and `<code>.v.<zone>`
 * (the names nginx asks Docker's DNS for: a bound own domain's, its
 * fallback storefront host's; names.ts) and on its own internal
 * network `qt-s<no>-web` with the backend's HTTP process, which it
 * reaches there by its alias `<container>-api` (`webBackendAlias`): the platform network keeps shops from
 * each other, the shop's own one included, and the shop's network (its
 * events Redis, no password) is never the storefront's.
 *
 * Started after its backend answers `/health` and with the publishable
 * key `tenant:storefront-key` answers at this start (not kept: a key the
 * owner revoked is replaced at the next start). Hardened as the backend's
 * processes (`backendRunArgs`). It gets its own settings only, never the
 * shop's store: of its secrets only `STOREFRONT_IP_SECRET`, by name (`-e`).
 */

const WEB_PORT = 8000
const BACKEND_PORT = 9000
const RUN_MS = 120_000
/** The backend's start (measured 4–6 s; the setup's own health step waits 3 min). */
export const BACKEND_WAIT_MS = 180_000
/** The storefront's first answer (measured ~0.55 s). */
export const WEB_WAIT_MS = 60_000
const EVERY_MS = 1_000

/** An HTTP status of `url`, or null when nothing answered: never its body. */
export type StatusOf = (url: string) => Promise<number | null>

export const httpStatus: StatusOf = async (url) => {
  try {
    const answer = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5_000) })
    await answer.body?.cancel()
    return answer.status
  } catch {
    return null
  }
}

/**
 * The key from `storefront-key`'s result: refused unless the line is the
 * schema's (`pk_` and letters and digits only: nothing reaches the
 * container's environment that the check did not shape).
 */
export function storefrontKeyOf(result: CommandResult): string {
  if (!result.ok) {
    throw new ProvisioningError("provisioning.storefront_key_failed")
  }
  const parsed = storefrontKeyResultSchema.safeParse(result.result)
  if (!parsed.success) {
    throw new ProvisioningError("provisioning.storefront_key_failed")
  }
  if (parsed.data.status !== "ready") {
    // No default sales channel: the setup is not complete; the storefront never opens keyless
    throw new ProvisioningError("provisioning.storefront_no_sales_channel")
  }
  return parsed.data.publishable_key
}

/**
 * `storefront-key` in a one-off container of the shops' image (its events
 * Redis up first, as any command), under the caller's shop lock; its
 * output kept nowhere.
 */
export async function askStorefrontKey(
  rt: Runtime,
  shop: DockerShop,
  env: Record<string, string>,
  cwd: string
): Promise<string> {
  await ensureEventsRedis(rt, shop)
  const cmd = { name: "storefront-key" } as const
  const result = await runShopCommand({
    bin: rt.bin,
    image: rt.image,
    network: rt.network,
    events: { network: shop.network, redisUrl: eventsRedisUrl(shop) },
    shop,
    env,
    pgTls: rt.pgTls,
    // It reads (and makes once) a key: the runtime role through the pooler is enough
    login: { pooler: rt.pooler },
    cmd,
    medusa: argvOf(cmd),
    limits: rt.limits.command,
    cwd,
    logFile: null,
  })
  return storefrontKeyOf(result)
}

export interface WebSettings {
  /** The platform's domain: the panel's origin under it (shop-env.ts). */
  publicDomain: string
  /** `STOREFRONT_DOMAIN`: the fallback storefront's own domain; null while not chosen. */
  storefrontDomain: string | null
  /** The publishable key answered at this start. */
  key: string
}

/** The storefront's environment (apps/storefront/src/lib/env.ts), nothing else of the shop's. */
export function webEnv(
  rt: Runtime,
  shop: DockerShop,
  layout: ShopLayout,
  env: Record<string, string>,
  settings: WebSettings
): Record<string, string> {
  const ipSecret = env["STOREFRONT_IP_SECRET"]
  if (!ipSecret) {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  // The process answering HTTP: `shared`, or `server` when split
  const backend = rolesOf(layout)[0] ?? "shared"
  return {
    NODE_ENV: "production",
    // By its alias on the storefront's network, never the container name (run-args.ts)
    MEDUSA_BACKEND_URL: `http://${webBackendAlias(containerName(shop, backend))}:${String(BACKEND_PORT)}`,
    // The backend's STORE_CORS (composeDockerStore): the same domain, the same rule
    STOREFRONT_ORIGIN: storefrontOrigin(shop, settings.publicDomain, settings.storefrontDomain),
    STOREFRONT_PUBLISHABLE_KEY: settings.key,
    STOREFRONT_IP_SECRET: ipSecret,
    // The platform's nginx in front writes X-Forwarded-For as the visitor's
    // address alone (infra/nginx/snippets/proxy-common.conf): no entry to skip
    STOREFRONT_TRUSTED_PROXY_HOPS: "0",
    // The theme editor's preview frame, and `/yonetim`'s target (adr/0091 addendum §4.5)
    PANEL_ORIGIN: panelOrigin(shop, settings.publicDomain),
    // A host under these is a fallback storefront: GA4's cookies stay on it (addendum §4.1)
    PLATFORM_DOMAINS: [settings.publicDomain, settings.storefrontDomain]
      .filter((domain): domain is string => typeof domain === "string" && domain !== "")
      .join(" "),
    NODE_OPTIONS: webNodeOptions(rt.limits.web),
  }
}

/** Polls `url` until it answers 200, or the time is up. */
export async function answers(statusOf: StatusOf, url: string, waitMs: number): Promise<boolean> {
  const until = Date.now() + waitMs
  for (;;) {
    if ((await statusOf(url)) === 200) {
      return true
    }
    if (Date.now() >= until) {
      return false
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(EVERY_MS, waitMs)))
  }
}

export interface WebStart {
  /** The storefront image, already on the host (`--pull never`). */
  image: string
  /** The backend's base URL on the platform network (`apiBaseUrl`). */
  backendBase: string
  /** `s<no>-web.<zone>`, `<code>.v.<zone>`: its health is asked under each. */
  aliases: readonly string[]
  settings: WebSettings
  statusOf: StatusOf
  backendWaitMs: number
  webWaitMs: number
}

/**
 * The storefront up, once its backend answers; then its own answer
 * (`/icon.svg`, the image's health check: no backend call). Any failure
 * undoes the whole start (the backend's too): all or nothing, as `startShop`.
 */
export async function startWeb(
  rt: Runtime,
  shop: DockerShop,
  layout: ShopLayout,
  env: Record<string, string>,
  run: WebStart
): Promise<void> {
  try {
    if (!(await answers(run.statusOf, `${run.backendBase}/health`, run.backendWaitMs))) {
      throw new ProvisioningError("provisioning.health_timeout")
    }
    const cli = cliRunEnv(webEnv(rt, shop, layout, env, run.settings))
    const args = backendRunArgs({
      name: containerName(shop, "web"),
      image: run.image,
      network: rt.network,
      aliases: run.aliases,
      // Its own network with the backend's HTTP process: never the shop's (its events Redis)
      shopNetwork: webNetworkOf(shop),
      labels: labelsOf(shop, "web"),
      envNames: cli.names,
      limits: rt.limits.web,
    })
    const answer = await docker(rt.bin, args, RUN_MS, cli.env)
    if (answer.code !== 0) {
      throw new ProvisioningError("provisioning.start_failed")
    }
    // Under every name it was given: the code's (nginx's fallback host) as well as the number's
    for (const alias of run.aliases) {
      const health = `http://${alias}:${String(WEB_PORT)}/icon.svg`
      if (!(await answers(run.statusOf, health, run.webWaitMs))) {
        throw new ProvisioningError("provisioning.storefront_unhealthy")
      }
    }
  } catch (error) {
    await rollBack(rt, shop)
    throw error instanceof ProvisioningError
      ? error
      : new ProvisioningError("provisioning.start_failed")
  }
}
