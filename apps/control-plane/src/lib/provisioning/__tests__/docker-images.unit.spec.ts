import { appendFile, chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DockerProvisioner } from "../docker/docker-provisioner"
import { imageInspectArgs, pullArgs, registryOf } from "../docker/images"
import { ProvisioningError } from "../provisioner"
import type { ShopImages } from "../provisioner"
import { generateRuntimeSecrets } from "../../vault/tenant-secrets"
import { fakeObjectStoreHttp } from "./object-store-fake"
import { fakeShopRoles } from "./shop-roles-fake"

jest.setTimeout(30_000)

const TENANT = "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0V"
const target = {
  tenant_id: TENANT,
  slug: "atolye",
  shop_no: "482913",
  port: 9231,
  public_keys: "k",
}
// Stand-in ids and digests: hex of one repeated letter, no real image's
const id = (c: string) => `sha256:${c.repeat(64)}`
const DIGEST = "d".repeat(64)
const KEY = "pk_standinstorefront"
const labels = (version: string, commit: string) =>
  JSON.stringify({
    "org.opencontainers.image.version": version,
    "org.opencontainers.image.revision": commit,
  })

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (error) {
    return error instanceof ProvisioningError ? error.code : "other"
  }
  return undefined
}

describe("a Docker shop's images: the arguments (F16)", () => {
  it("inspects only an image reference, and pulls only a digest-pinned one", () => {
    expect(imageInspectArgs("qticaret-backend:1.2.0")).toEqual([
      "image",
      "inspect",
      "--format",
      "{{.Id}}\t{{json .Config.Labels}}",
      "qticaret-backend:1.2.0",
    ])
    expect(imageInspectArgs(id("a")).at(-1)).toBe(id("a"))
    for (const bad of ["--help", "http://x/y", "Upper:1", "a b"]) {
      expect(codeOf(() => imageInspectArgs(bad))).toBe("provisioning.image_invalid")
    }
    expect(pullArgs(`ghcr.io/q/backend@sha256:${DIGEST}`)).toEqual([
      "pull",
      "--quiet",
      `ghcr.io/q/backend@sha256:${DIGEST}`,
    ])
    // A tag can move: never pulled
    expect(codeOf(() => pullArgs("ghcr.io/q/backend:1.2.0"))).toBe("provisioning.image_invalid")
    expect(registryOf("ghcr.io/q/backend:1.2.0")).toBe("ghcr.io")
    expect(registryOf("registry.internal:5000/q/web")).toBe("registry.internal:5000")
    expect(registryOf("localhost/web")).toBe("localhost")
    expect(registryOf("qticaret-backend:1.2.0")).toBe("docker.io")
    expect(registryOf("library/redis")).toBe("docker.io")
  })
})

describe("a Docker shop's images with a stand-in docker CLI (F16)", () => {
  let dir: string
  let fake: string
  let roleCalls: string[] = []

  const provisioner = (image = "qticaret-backend:1.2.0", storefrontImage = "qticaret-web:1.2.0") =>
    new DockerProvisioner({
      adminUrl: "postgres://qt_provisioner:pw@postgres:5432/postgres",
      redisAdminUrl: "redis://qt-provisioner:adminpw@redis:6379",
      s3AdminUrl: "https://FAKEADMINKEY:fake-admin-secret@files.platform.example",
      objectStoreHttp: fakeObjectStoreHttp(),
      shopRoles: fakeShopRoles(roleCalls),
      redisAdmin: () => ({
        call: (command: string) =>
          Promise.resolve(command === "INFO" ? "redis_version:7.4.11\r\n" : "OK"),
        quit: () => Promise.resolve("OK"),
      }),
      image,
      redisImage: "redis:7.4.11-alpine",
      storefrontImage,
      statusOf: () => Promise.resolve(200),
      waits: { backendMs: 20, webMs: 20 },
      network: "qt-platform",
      stateDir: join(dir, "state"),
      zone: "tenants.internal",
      publicDomain: "platform.example",
      storefrontDomain: null,
      controlPlaneUrl: "http://control-plane:9100",
      sharedEnvFile: null,
      pgTls: true,
      pooler: null,
      layout: "shared",
      splitShops: new Set(),
      backupRecipients: [],
      backupScript: "/opt/qt/infra/backup/backup.sh",
      dockerBin: fake,
    })

  /**
   * Records argv; answers `image inspect` from images.tsv (ref, id,
   * labels), `container inspect` from containers.tsv (name, id, ref), a
   * listing from ps.tsv, a pull by adding the ref under `pullable`'s id.
   */
  beforeEach(async () => {
    roleCalls = []
    dir = await mkdtemp(join(tmpdir(), "qt-f16img-"))
    fake = join(dir, "docker")
    await writeFile(join(dir, "images.tsv"), "")
    await writeFile(join(dir, "containers.tsv"), "")
    await writeFile(
      fake,
      [
        "#!/bin/sh",
        `D="${dir}"`,
        'printf \'%s\\n\' "$*" >> "$D/calls"',
        'eval "last=\\${$#}"',
        'look() { awk -F "\\t" -v r="$last" \'$1==r {print $2 "\\t" $3; f=1} END {exit f?0:1}\' "$1"; }',
        'case "$1" in',
        "  info) echo false; exit 0;;",
        '  image) look "$D/images.tsv"; exit $?;;',
        '  container) look "$D/containers.tsv"; exit $?;;',
        '  pull) [ -f "$D/pullable" ] || exit 1; printf "%s\\t%s\\t{}\\n" "$last" "$(cat "$D/pullable")" >> "$D/images.tsv"; exit 0;;',
        '  ps) case " $* " in *" --format "*) cat "$D/ps.tsv" 2>/dev/null;; esac; exit 0;;',
        "esac",
        `case " $* " in *storefront-key*) echo 'QT_TENANT_RESULT ${JSON.stringify({ status: "ready", publishable_key: KEY })}'; exit 0;; esac`,
        'if [ "$1" = "run" ]; then echo 0123abcd; fi',
        "exit 0",
        "",
      ].join("\n")
    )
    await chmod(fake, 0o755)
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const image = (ref: string, imageId: string, version = "1.2.0", commit = "abcdef1") =>
    appendFile(join(dir, "images.tsv"), `${ref}\t${imageId}\t${labels(version, commit)}\n`)
  const calls = () => readFile(join(dir, "calls"), "utf8")

  it("resolves the configured images to their ids and the backend's release", async () => {
    await image("qticaret-backend:1.2.0", id("a"), "1.2.0", "abcdef1")
    await image("qticaret-web:1.2.0", id("b"))
    await expect(provisioner().images.configured()).resolves.toEqual({
      backend: { ref: "qticaret-backend:1.2.0", id: id("a") },
      storefront: { ref: "qticaret-web:1.2.0", id: id("b") },
      release: { version: "1.2.0", commit: "abcdef1" },
    })
  })

  it("pulls a missing image only when pinned by digest; a missing tag is refused", async () => {
    const pinned = `ghcr.io/q/backend@sha256:${DIGEST}`
    await image("qticaret-web:1.2.0", id("b"))
    await writeFile(join(dir, "pullable"), id("c"))
    const got = await provisioner(pinned).images.configured()
    expect(got.backend).toEqual({ ref: pinned, id: id("c") })
    expect(await calls()).toContain(`pull --quiet ${pinned}`)

    await rm(join(dir, "calls"))
    await expect(provisioner("qticaret-backend:9.9.9").images.configured()).rejects.toMatchObject({
      code: "provisioning.image_missing",
    })
    expect(await calls()).not.toContain("pull")
  })

  it("finds recorded images by id, never by a tag that moved", async () => {
    // The tag now names another image: the recorded id is what counts
    await image("qticaret-backend:1.2.0", id("e"))
    await image(id("a"), id("a"))
    await image(id("b"), id("b"))
    const recorded: ShopImages = {
      backend: { ref: "qticaret-backend:1.2.0", id: id("a") },
      storefront: { ref: "qticaret-web:1.2.0", id: id("b") },
    }
    await expect(provisioner().images.resolve(recorded)).resolves.toMatchObject(recorded)
    await expect(
      provisioner().images.resolve({ ...recorded, backend: { ...recorded.backend, id: id("f") } })
    ).rejects.toMatchObject({ code: "provisioning.image_missing" })

    // A recorded image gone is pulled again by its digest, only from the configured registry
    await writeFile(join(dir, "pullable"), id("f"))
    const foreign = { ref: `elsewhere.example/q/backend@sha256:${DIGEST}`, id: id("f") }
    await expect(
      provisioner().images.resolve({ ...recorded, backend: foreign })
    ).rejects.toMatchObject({ code: "provisioning.image_missing" })
    expect(await calls()).not.toContain("pull")
    const ours = { ref: `qticaret-backend@sha256:${DIGEST}`, id: id("f") }
    await expect(
      provisioner().images.resolve({ ...recorded, backend: ours })
    ).resolves.toMatchObject({ backend: ours })
    expect(await calls()).toContain(`pull --quiet ${ours.ref}`)
  })

  it("reads what the shop runs from its own containers, null unless all of them run", async () => {
    const p = provisioner()
    const rows = (web: string) =>
      writeFile(
        join(dir, "ps.tsv"),
        `qt-s482913-shared\trunning\tshared\nqt-s482913-redis\trunning\tredis\nqt-s482913-web\t${web}\tweb\n`
      )
    await writeFile(
      join(dir, "containers.tsv"),
      `qt-s482913-shared\t${id("a")}\tqticaret-backend:1.2.0\nqt-s482913-web\t${id("b")}\t${id("b")}\n`
    )
    await rows("running")
    await expect(p.images.running(target)).resolves.toEqual({
      backend: { id: id("a"), ref: "qticaret-backend:1.2.0" },
      storefront: { id: id("b"), ref: id("b") },
    })
    await rows("exited")
    await expect(p.images.running(target)).resolves.toBeNull()
  })

  it("starts a recorded shop, its key command and its storefront by image id", async () => {
    await image(id("a"), id("a"))
    await image(id("b"), id("b"))
    const p = provisioner()
    await p.writeRuntimeSecrets(target, generateRuntimeSecrets())
    const recorded: ShopImages = {
      backend: { ref: "qticaret-backend:1.1.0", id: id("a") },
      storefront: { ref: "qticaret-web:1.1.0", id: id("b") },
    }
    const { down_ms } = await p.images.switchTo(target, recorded)
    expect(down_ms).toBeGreaterThanOrEqual(0)
    const lines = (await calls()).split("\n")
    const runOf = (name: string) => lines.find((line) => line.includes(`--name ${name} `)) ?? ""
    expect(runOf("qt-s482913-shared").endsWith(` ${id("a")}`)).toBe(true)
    expect(runOf("qt-s482913-web").endsWith(` ${id("b")}`)).toBe(true)
    const key = lines.find((line) => line.includes("storefront-key")) ?? ""
    expect(key).toContain(` ${id("a")} `)
    // The configured references are never what a recorded shop runs
    expect(
      lines.some((line) => line.startsWith("run") && line.includes("qticaret-backend:1.2.0"))
    ).toBe(false)

    // Its commands too; an image gone from the host refuses before any container
    await rm(join(dir, "calls"))
    roleCalls.length = 0
    await p.runTenantCommand({ ...target, images: recorded }, { name: "order-count" })
    // Its roles converged first, then the command as the owner for its own time only
    expect(roleCalls.map((call) => call.split(" ")[0])).toEqual(["ensure", "open", "close"])
    expect(await calls()).toMatch(new RegExp(`run .* ${id("a")} timeout .* medusa exec`))
    const gone = { ...recorded, backend: { ...recorded.backend, id: id("9") } }
    await rm(join(dir, "calls"))
    await expect(p.start({ ...target, images: gone })).rejects.toMatchObject({
      code: "provisioning.image_missing",
    })
    expect(await calls()).not.toMatch(/^run /m)
  })
})
