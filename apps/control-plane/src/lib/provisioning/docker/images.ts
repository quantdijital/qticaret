import { ProvisioningError } from "../provisioner"
import type {
  BuiltRelease,
  ImageControl,
  ImageRef,
  ProvisionTarget,
  ShopImages,
} from "../provisioner"
import { releaseOfLabels } from "./command-run"
import { docker } from "./docker-cli"
import { containerName, imageRefProblem } from "./names"
import type { DockerShop } from "./names"
import { rolesOf } from "./run-args"
import type { ShopLayout } from "./run-args"
import { ownedContainers } from "./runtime"
import type { Runtime } from "./runtime"

/**
 * What a Docker shop runs, by image (F16, adr/0091 §5): its backend's and
 * its storefront's image as asked for (`ref`, digest-pinned in production)
 * and as this host holds it (`id`). A shop recorded on images is started
 * by their ids, so a tag moved since (or the control plane's configured
 * image changed) never changes what an existing shop runs: only an
 * upgrade (migrations first) or a rollback does.
 */

const QUICK_MS = 30_000
const PULL_MS = 10 * 60_000
const IMAGE_ID = /^sha256:[a-f0-9]{64}$/

const invalid = (): never => {
  throw new ProvisioningError("provisioning.image_invalid")
}

/** An image's id and labels; the reference checked (never an option). */
export function imageInspectArgs(ref: string): string[] {
  if (imageRefProblem(ref)) {
    invalid()
  }
  return ["image", "inspect", "--format", "{{.Id}}\t{{json .Config.Labels}}", ref]
}

/** A digest-pinned image fetched from its registry (the only kind pulled: immutable). */
export function pullArgs(ref: string): string[] {
  if (imageRefProblem(ref) || !isPinned(ref)) {
    invalid()
  }
  return ["pull", "--quiet", ref]
}

/** A container's image id and the reference it was run with. */
export function containerImageArgs(name: string): string[] {
  return ["container", "inspect", "--format", "{{.Image}}\t{{.Config.Image}}", name]
}

export const isPinned = (ref: string): boolean => /@sha256:[a-f0-9]{64}$/.test(ref)

/** The image's id and release on this host; null when it is not here. */
export async function inspectImage(
  bin: string,
  ref: string
): Promise<{ id: string; release: BuiltRelease | null } | null> {
  const answer = await docker(bin, imageInspectArgs(ref), QUICK_MS)
  if (answer.code !== 0) {
    return null
  }
  const [id = "", labels = ""] = answer.stdout.trim().split("\t")
  return IMAGE_ID.test(id) ? { id, release: releaseOfLabels(labels) } : null
}

/** `ref` on this host (pulled first when pinned and absent): its id and release. */
async function present(
  bin: string,
  ref: string
): Promise<{ id: string; release: BuiltRelease | null }> {
  const found = await inspectImage(bin, ref)
  if (found) {
    return found
  }
  if (isPinned(ref) && (await docker(bin, pullArgs(ref), PULL_MS)).code === 0) {
    const pulled = await inspectImage(bin, ref)
    if (pulled) {
      return pulled
    }
  }
  throw new ProvisioningError("provisioning.image_missing")
}

/**
 * An image reference's registry host (`docker.io` when it names none), as
 * Docker reads it: the first part when it has a dot or a port or is `localhost`.
 */
export function registryOf(ref: string): string {
  const first = ref.split("/")[0] ?? ""
  return ref.includes("/") && (/[.:]/.test(first) || first === "localhost") ? first : "docker.io"
}

/**
 * The recorded image still here by its id, or pulled again by its pinned
 * reference: only from a registry the control plane's configured images
 * come from (`registries`; review L3: a row of the table never sends the
 * daemon to another host).
 */
export async function heldImage(
  bin: string,
  image: ImageRef,
  registries: ReadonlySet<string>
): Promise<{ id: string; release: BuiltRelease | null }> {
  if (!IMAGE_ID.test(image.id)) {
    invalid()
  }
  const found = await inspectImage(bin, image.id)
  if (found?.id === image.id) {
    return found
  }
  if (isPinned(image.ref) && registries.has(registryOf(image.ref))) {
    const pulled = await present(bin, image.ref).catch(() => null)
    if (pulled?.id === image.id) {
      return pulled
    }
  }
  throw new ProvisioningError("provisioning.image_missing")
}

/**
 * The images the shop's containers run now: its HTTP process's (the
 * worker's too when split, the same or none) and its storefront's. Null
 * unless every one of them runs.
 */
export async function runningImages(
  rt: Runtime,
  shop: DockerShop,
  layout: ShopLayout
): Promise<ShopImages | null> {
  const running = new Set(
    (await ownedContainers(rt, shop))
      .filter((each) => each.state === "running")
      .map((each) => each.name)
  )
  const backends: ImageRef[] = []
  for (const role of rolesOf(layout)) {
    const seen = await containerImage(rt.bin, containerName(shop, role), running)
    if (!seen) {
      return null
    }
    backends.push(seen)
  }
  const storefront = await containerImage(rt.bin, containerName(shop, "web"), running)
  const backend = backends[0]
  if (!backend || !storefront || backends.some((each) => each.id !== backend.id)) {
    return null
  }
  return { backend, storefront }
}

async function containerImage(
  bin: string,
  name: string,
  running: ReadonlySet<string>
): Promise<ImageRef | null> {
  if (!running.has(name)) {
    return null
  }
  const answer = await docker(bin, containerImageArgs(name), QUICK_MS)
  if (answer.code !== 0) {
    return null
  }
  const [id = "", ref = ""] = answer.stdout.trim().split("\t")
  return IMAGE_ID.test(id) && !imageRefProblem(ref) ? { id, ref } : null
}

export interface DockerImageDeps {
  bin: string
  /** `CP_DOCKER_IMAGE`, `CP_DOCKER_STOREFRONT_IMAGE`. */
  configured: { backend: string; storefront: string }
  running: (t: ProvisionTarget) => Promise<ShopImages | null>
  switchTo: (t: ProvisionTarget, images: ShopImages) => Promise<{ down_ms: number }>
}

/** The Docker provisioner's `images` (provisioner.ts `ImageControl`). */
export function dockerImageControl(deps: DockerImageDeps): ImageControl {
  const registries = new Set([deps.configured.backend, deps.configured.storefront].map(registryOf))
  return {
    configured: async () => {
      const backend = await present(deps.bin, deps.configured.backend)
      const storefront = await present(deps.bin, deps.configured.storefront)
      return {
        backend: { ref: deps.configured.backend, id: backend.id },
        storefront: { ref: deps.configured.storefront, id: storefront.id },
        release: backend.release,
      }
    },
    resolve: async (images) => {
      const backend = await heldImage(deps.bin, images.backend, registries)
      await heldImage(deps.bin, images.storefront, registries)
      return { ...images, release: backend.release }
    },
    running: deps.running,
    switchTo: deps.switchTo,
  }
}
