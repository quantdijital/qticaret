import { SHOP_NO_PATTERN, tenantIdSchema } from "@qticaret/types/control-plane"
import { ProvisioningError } from "../provisioner"
import type { ProvisionTarget } from "../provisioner"

/**
 * Every name the Docker provisioner gives Docker or Postgres (F16.4,
 * adr/0091 §2). Built from the shop's Mağaza No and its id only, both
 * checked against strict patterns here: never from its slug (the owner
 * can change it) or any other text the shop chose. The number is the
 * shop's for good (never changed or reused), so a container, network,
 * database or store made for it never comes to mean another shop.
 *
 * - containers `qt-s<no>-<role>` (`shared`, `server`, `worker`, `redis`,
 *   `web`: its storefront), one-off commands `qt-s<no>-cmd-<random>`
 * - the shop's own network `qt-s<no>` (part 2: its Redis and its processes)
 * - the backend's alias `s<no>.<zone>` on the platform network, the
 *   address the control plane reaches it at (`CP_TENANT_API_HOSTS`)
 * - the storefront's alias `s<no>-web.<zone>` there, the address nginx
 *   expects (infra/nginx/templates/50-storefront.conf.template)
 * - database and role `qt_tenant_s<no>` (the local provisioner's pattern;
 *   local and Docker shops never share a Postgres)
 *
 * Each container carries labels naming the shop (`LABELS`); the
 * provisioner acts only on containers whose labels say it made them for
 * this shop, never on a name alone.
 */

export const LABELS = {
  managed: "com.quantticaret.managed-by",
  tenant: "com.quantticaret.tenant",
  shopNo: "com.quantticaret.shop-no",
  role: "com.quantticaret.role",
} as const

/** The `managed-by` label's value: containers this control plane made. */
export const MANAGED_BY = "qt-control-plane"

export type ContainerRole = "shared" | "server" | "worker" | "redis" | "web" | "command"

export interface DockerShop {
  tenant_id: string
  shop_no: string
  /** `qt_tenant_s<no>`: the shop's database and its role. */
  database: string
  /** `qt-s<no>`: the shop's own network. */
  network: string
  /** `s<no>`: the backend's host label under the zone. */
  host: string
}

// Medusa's ids: `ten_` and a ULID. Docker and DNS names are lower case, so only
// an id whose lower-case form is unique (a ULID's alphabet) is taken
const TENANT_ID = /^ten_[0-9A-Z]{26}$/
const DATABASE = /^qt_tenant_s[1-9][0-9]{5,6}$/

/** The shop's names; refused unless its number and id are well formed. */
export function dockerShopOf(t: Pick<ProvisionTarget, "tenant_id" | "shop_no">): DockerShop {
  if (!tenantIdSchema.safeParse(t.tenant_id).success || !TENANT_ID.test(t.tenant_id)) {
    throw new ProvisioningError("provisioning.tenant_id_invalid")
  }
  const no = t.shop_no
  if (no === undefined || !SHOP_NO_PATTERN.test(no)) {
    throw new ProvisioningError("provisioning.shop_no_invalid")
  }
  const database = `qt_tenant_s${no}`
  if (!DATABASE.test(database)) {
    throw new ProvisioningError("provisioning.shop_no_invalid")
  }
  return {
    tenant_id: t.tenant_id,
    shop_no: no,
    database,
    network: `qt-s${no}`,
    host: `s${no}`,
  }
}

/** A long-running container's name (one per role). */
export function containerName(shop: DockerShop, role: Exclude<ContainerRole, "command">): string {
  return `qt-s${shop.shop_no}-${role}`
}

/** A one-off command's name: the shop's, and a random part a retry never meets. */
export function commandContainerName(shop: DockerShop, random: string): string {
  if (!/^[0-9a-f]{8,16}$/.test(random)) {
    throw new ProvisioningError("provisioning.docker_name_invalid")
  }
  return `qt-s${shop.shop_no}-cmd-${random}`
}

/** The labels a container of the shop carries: ids only, never a secret. */
export function labelsOf(shop: DockerShop, role: ContainerRole): Record<string, string> {
  return {
    [LABELS.managed]: MANAGED_BY,
    [LABELS.tenant]: shop.tenant_id,
    [LABELS.shopNo]: shop.shop_no,
    [LABELS.role]: role,
  }
}

const ZONE_LABEL = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
// A zone of its own under .internal/.local (as push-target.ts's suffix entries)
const ZONE = new RegExp(`^(?:${ZONE_LABEL}\\.)+(?:internal|local)$`)

/** Why `zone` cannot hold the shops' aliases, or null. */
export function zoneProblem(zone: string): string | null {
  return ZONE.test(zone) && zone.length <= 200 && !zone.endsWith("docker.internal")
    ? null
    : "must be a zone of its own under .internal or .local (tenants.internal)"
}

/** The backend's alias on the platform network: `s<no>.<zone>`. */
export function aliasOf(shop: DockerShop, zone: string): string {
  if (zoneProblem(zone)) {
    throw new ProvisioningError("provisioning.docker_name_invalid")
  }
  return `${shop.host}.${zone}`
}

/**
 * `qt-s<no>-web`: the storefront's own internal network, shared with the
 * backend process answering HTTP only. Never the shop's network: its
 * events Redis has no password, and the storefront is the shop's most
 * exposed process (security review M1).
 */
export const webNetworkOf = (shop: DockerShop): string => `${shop.network}-web`

/** The storefront's alias on the platform network: `s<no>-web.<zone>` (nginx's upstream). */
export function webAliasOf(shop: DockerShop, zone: string): string {
  if (zoneProblem(zone)) {
    throw new ProvisioningError("provisioning.docker_name_invalid")
  }
  return `${shop.host}-web.${zone}`
}

// Docker's own rule for container and network names
const DOCKER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/

/** Why `name` cannot be the platform network's name, or null. */
export function networkNameProblem(name: string): string | null {
  return DOCKER_NAME.test(name) ? null : "must be a Docker network name"
}

// [registry[:port]/]path[:tag][@sha256:digest], lower-case path: never an option or a URL
const IMAGE =
  /^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?\/)?[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/

/** Why `ref` cannot be the shops' image, or null. */
export function imageRefProblem(ref: string): string | null {
  return IMAGE.test(ref) && ref.length <= 255 ? null : "must be an image reference"
}
