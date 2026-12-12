import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { parseEnv } from "../env"
import { docker } from "../provisioning/docker/docker-cli"
import { dockerOnPath } from "../provisioning/provider"
import { tenantsIn } from "../../workflows/modules"
import type { DomainRecord, TenantRecord } from "../../modules/tenants/types"
import { EDGE_MAP_FILES, renderEdgeMaps } from "./edge-maps"
import type { EdgeDomainRow, EdgeMaps } from "./edge-maps"

/**
 * Keeps the platform nginx's own-domain maps (edge-maps.ts) in step with
 * the records: written into `CP_EDGE_MAPS_DIR` (compose's `edge-maps`
 * volume, read-only in nginx) only when their text changed, each file
 * whole (a temporary file renamed over it), then nginx is told to reload
 * (SIGHUP through the Docker CLI, to the container labelled
 * `com.quantticaret.role=edge`). A reload whose files nginx refuses keeps
 * the running configuration (nginx's own rule), and the values are checked
 * before they are written (edge-maps.ts).
 *
 * Run by the `cp-edge-maps` job every minute and right after a domain
 * changes (`requestEdgeMapsSync`); one run at a time.
 */

export const EDGE_MAPS_LOCK = "cp-edge-maps"
export const EDGE_LABEL = "com.quantticaret.role=edge"
const PAGE = 500
const DOCKER_TIMEOUT_MS = 15_000

/**
 * A reload still owed: files written but nginx not told (Docker did not
 * answer), or this process just started (what nginx loaded is not known).
 * The next run reloads even when nothing changed.
 */
let reloadOwed = true

export type EdgeMapsSync =
  | { state: "off" }
  | { state: "unchanged" }
  | { state: "written"; reloaded: number; skipped: number }

type Container = Pick<MedusaContainer, "resolve">

async function customRows(container: Container): Promise<EdgeDomainRow[]> {
  const service = tenantsIn(container)
  const domains: Pick<
    DomainRecord,
    "hostname" | "kind" | "verification" | "is_primary" | "tenant_id"
  >[] = []
  for (let skip = 0; ; skip += PAGE) {
    const page = (await service.listTenantDomains(
      { kind: "custom" },
      {
        select: ["hostname", "kind", "verification", "is_primary", "tenant_id"],
        order: { hostname: "ASC" },
        skip,
        take: PAGE,
      }
    )) as unknown as typeof domains
    domains.push(...page)
    if (page.length < PAGE) {
      break
    }
  }
  const ids = [...new Set(domains.map((each) => each.tenant_id))]
  const tenants = ids.length
    ? ((await service.listTenants(
        { id: ids },
        { select: ["id", "slug", "shop_no", "status"], take: ids.length }
      )) as unknown as Pick<TenantRecord, "id" | "slug" | "shop_no" | "status">[])
    : []
  const byId = new Map(tenants.map((each) => [each.id, each]))
  return domains.flatMap((domain) => {
    const tenant = byId.get(domain.tenant_id)
    return tenant
      ? [
          {
            hostname: domain.hostname,
            kind: domain.kind,
            verification: domain.verification,
            is_primary: domain.is_primary,
            shop_no: tenant.shop_no,
            code: tenant.slug,
            status: tenant.status,
          },
        ]
      : []
  })
}

const readOr = (path: string) => readFile(path, "utf8").catch(() => null)

/** Each file whose text changed, written whole; whether any was. */
async function writeChanged(dir: string, maps: EdgeMaps): Promise<boolean> {
  await mkdir(dir, { recursive: true })
  let changed = false
  for (const [key, name] of Object.entries(EDGE_MAP_FILES) as [keyof EdgeMaps, string][]) {
    const path = join(dir, name)
    if ((await readOr(path)) === maps[key]) {
      continue
    }
    const temporary = join(dir, `.${name}.${String(process.pid)}.tmp`)
    await writeFile(temporary, maps[key], { encoding: "utf8", mode: 0o644 })
    await rename(temporary, path)
    changed = true
  }
  return changed
}

/** SIGHUP to every running edge nginx (normally one); how many took it. */
async function reloadEdge(bin: string): Promise<number> {
  const listed = await docker(
    bin,
    ["ps", "--quiet", "--filter", `label=${EDGE_LABEL}`],
    DOCKER_TIMEOUT_MS
  )
  if (listed.code !== 0) {
    throw new Error("cp.edge_reload_list")
  }
  const ids = listed.stdout.split("\n").filter((id) => /^[a-f0-9]{12,64}$/.test(id))
  let reloaded = 0
  for (const id of ids) {
    const sent = await docker(bin, ["kill", "--signal", "HUP", id], DOCKER_TIMEOUT_MS)
    if (sent.code !== 0) {
      throw new Error("cp.edge_reload_signal")
    }
    reloaded += 1
  }
  return reloaded
}

/** One pass: the maps from the records, written and nginx reloaded if they changed. */
export async function syncEdgeMaps(container: Container): Promise<EdgeMapsSync> {
  const env = parseEnv()
  const dir = env.CP_EDGE_MAPS_DIR
  if (!dir) {
    return { state: "off" }
  }
  // The platform's names as the control plane knows them and as nginx does (compose's
  // QT_DOMAIN, QT_STOREFRONT_DOMAIN): both kept out, should the two drift (review 2026-12-12)
  const platform = [
    env.PLATFORM_DOMAIN,
    env.STOREFRONT_DOMAIN,
    ...(env.CP_EDGE_PLATFORM_DOMAINS ?? "").split(","),
  ].filter((each): each is string => Boolean(each))
  const { maps, skipped } = renderEdgeMaps(await customRows(container), platform)
  if (skipped.length > 0) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`cp.edge_maps_skipped ${JSON.stringify({ count: skipped.length })}`)
  }
  const changed = await writeChanged(dir, maps)
  if (!changed && !reloadOwed) {
    return { state: "unchanged" }
  }
  reloadOwed = true
  const reloaded = await reloadEdge(env.CP_DOCKER_BIN ?? dockerOnPath())
  reloadOwed = false
  return { state: "written", reloaded, skipped: skipped.length }
}

/**
 * A pass asked for while another held the lock: that one runs again before
 * letting go, so a change made after it read the records is not left to
 * the next minute (a removed domain, a closed shop; review 2026-12-12).
 */
let passWanted = false

/** `syncEdgeMaps` under its lock; when the lock is held, the holder makes the pass. */
export async function syncEdgeMapsLocked(container: MedusaContainer): Promise<EdgeMapsSync> {
  passWanted = true
  return container.resolve(Modules.LOCKING).execute(
    EDGE_MAPS_LOCK,
    async () => {
      let result: EdgeMapsSync = { state: "unchanged" }
      while (passWanted) {
        passWanted = false
        const pass = await syncEdgeMaps(container)
        result = pass.state === "unchanged" && result.state !== "unchanged" ? result : pass
      }
      return result
    },
    { timeout: 1 }
  )
}

/**
 * Right after a domain changed (proved, made primary, removed): the maps
 * follow at once, without holding the request; a failure is logged and
 * the job's next run (within a minute) catches up.
 */
export function requestEdgeMapsSync(container: MedusaContainer): void {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  syncEdgeMapsLocked(container).then(
    (result) => {
      if (result.state === "written") {
        logger.info(`cp.edge_maps ${JSON.stringify(result)}`)
      }
    },
    (error: unknown) => {
      logger.warn(`cp.edge_maps_failed ${JSON.stringify({ err: codeSummary(error) })}`)
    }
  )
}
