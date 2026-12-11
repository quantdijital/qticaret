import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { fakeObjectStoreHttp } from "./object-store-fake"
import { fakeShopRoles } from "./shop-roles-fake"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DockerProvisioner } from "../docker/docker-provisioner"
import { DEFAULT_LIMITS, limitsOf } from "../docker/limits"
import { codeWebAliasOf, dockerShopOf, webAliasOf } from "../docker/names"
import { storefrontKeyOf, webEnv } from "../docker/web"
import type { StatusOf } from "../docker/web"
import { ProvisioningError } from "../provisioner"
import { generateRuntimeSecrets } from "../../vault/tenant-secrets"

jest.setTimeout(30_000)

const TENANT = "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0V"
const target = {
  tenant_id: TENANT,
  slug: "atolye",
  shop_no: "482913",
  port: 9231,
  public_keys: "k",
}
const shop = dockerShopOf(target)
// Stand-in keys: the schema's shape, no real key's
const KEY = "pk_standinstorefront"
const keyLine = (result: object) => `QT_TENANT_RESULT ${JSON.stringify(result)}`
const rt = {
  bin: "/usr/bin/docker",
  image: "i",
  redisImage: "r",
  network: "qt-platform",
  pgTls: false,
  pooler: null,
  limits: DEFAULT_LIMITS,
}
const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (error) {
    return error instanceof ProvisioningError ? error.code : "other"
  }
  return undefined
}
const commandResult = (result: unknown, ok = true) => ({
  ok,
  exit_code: ok ? 0 : 1,
  timed_out: false,
  duration_ms: 1,
  result,
})

describe("a Docker shop's storefront: its settings (F16)", () => {
  it("names it s<no>-web and <code>.v under the zone: nginx's upstreams", () => {
    expect(webAliasOf(shop, "tenants.internal")).toBe("s482913-web.tenants.internal")
    expect(codeWebAliasOf(shop, "tenants.internal")).toBe("atolye.v.tenants.internal")
    expect(codeOf(() => webAliasOf(shop, "evil.com"))).toBe("provisioning.docker_name_invalid")
  })

  it("gives it its own settings only, its backend by name on the shop's network", () => {
    const store = {
      STOREFRONT_IP_SECRET: "s".repeat(40),
      JWT_SECRET: "jwt-value",
      DATABASE_URL: "postgres://u:p@postgres/db",
    }
    const settings = { publicDomain: "platform.example", storefrontDomain: null, key: KEY }
    expect(webEnv(rt, shop, "shared", store, settings)).toEqual({
      NODE_ENV: "production",
      MEDUSA_BACKEND_URL: "http://qt-s482913-shared-api:9000",
      STOREFRONT_ORIGIN: "https://atolye-vitrin.platform.example",
      STOREFRONT_PUBLISHABLE_KEY: KEY,
      STOREFRONT_IP_SECRET: "s".repeat(40),
      STOREFRONT_TRUSTED_PROXY_HOPS: "0",
      PANEL_ORIGIN: "https://atolye.platform.example",
      // `/yonetim` goes to PANEL_ORIGIN: no entry page address (adr/0091 addendum §4.5)
      PLATFORM_DOMAINS: "platform.example",
      NODE_OPTIONS: "--max-old-space-size=256",
    })
    // With the storefront domain set: its fallback host there, the panel unchanged
    const moved = webEnv(rt, shop, "shared", store, {
      ...settings,
      storefrontDomain: "vitrin.example",
    })
    expect(moved["STOREFRONT_ORIGIN"]).toBe("https://atolye.vitrin.example")
    expect(moved["PANEL_ORIGIN"]).toBe("https://atolye.platform.example")
    expect(moved["PLATFORM_DOMAINS"]).toBe("platform.example vitrin.example")
    // Split: the server answers HTTP, never the worker
    expect(webEnv(rt, shop, "split", store, settings)["MEDUSA_BACKEND_URL"]).toBe(
      "http://qt-s482913-server-api:9000"
    )
    expect(codeOf(() => webEnv(rt, shop, "shared", {}, settings))).toBe(
      "provisioning.secrets_missing"
    )
  })

  it("takes the key from the command's result only when the schema says so", () => {
    expect(storefrontKeyOf(commandResult({ status: "ready", publishable_key: KEY }))).toBe(KEY)
    expect(codeOf(() => storefrontKeyOf(commandResult({ status: "no_sales_channel" })))).toBe(
      "provisioning.storefront_no_sales_channel"
    )
    for (const bad of [
      commandResult({ status: "ready", publishable_key: "pk_short" }),
      commandResult({ status: "ready", publishable_key: `${KEY}\nNODE_OPTIONS=x` }),
      commandResult({ status: "ready", publishable_key: KEY, extra: 1 }),
      commandResult(null),
      commandResult({ status: "ready", publishable_key: KEY }, false),
    ]) {
      expect(codeOf(() => storefrontKeyOf(bad))).toBe("provisioning.storefront_key_failed")
    }
  })

  it("runs under the measured limits, overridable by CP_DOCKER_LIMITS_WEB", () => {
    expect(DEFAULT_LIMITS.web).toEqual({
      memory: "384m",
      cpus: "1",
      pids: 128,
      tmp: "64m",
      heap_mb: 256,
    })
    expect(limitsOf({ CP_DOCKER_LIMITS_WEB: "memory=512m,heap=320" }).web).toEqual({
      ...DEFAULT_LIMITS.web,
      memory: "512m",
      heap_mb: 320,
    })
    // A heap too close to its memory: the default stays
    expect(limitsOf({ CP_DOCKER_LIMITS_WEB: "memory=256m,heap=250" }).web).toEqual(
      DEFAULT_LIMITS.web
    )
  })
})

describe("a Docker shop's storefront with a stand-in docker CLI (F16)", () => {
  let dir: string
  let fake: string

  const provisioner = (statusOf: StatusOf) =>
    new DockerProvisioner({
      adminUrl: "postgres://qt_provisioner:pw@postgres:5432/postgres",
      redisAdminUrl: "redis://qt-provisioner:adminpw@redis:6379",
      s3AdminUrl: "https://FAKEADMINKEY:fake-admin-secret@files.platform.example",
      objectStoreHttp: fakeObjectStoreHttp(),
      shopRoles: fakeShopRoles(),
      redisAdmin: () => ({
        call: (command: string) =>
          Promise.resolve(command === "INFO" ? "redis_version:7.4.11\r\n" : "OK"),
        quit: () => Promise.resolve("OK"),
      }),
      image: "qticaret-backend:0.1.0",
      redisImage: "redis:7.4.11-alpine",
      storefrontImage: "qticaret-storefront:0.1.0",
      statusOf,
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

  /** Records argv, and the storefront run's env as it reached the CLI; answers the key command. */
  const writeFake = async (keyResult: object) => {
    await writeFile(
      fake,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$*" >> "${dir}/calls"`,
        'if [ "$1" = "info" ]; then echo false; exit 0; fi',
        `case " $* " in *storefront-key*) echo '${keyLine(keyResult)}'; exit 0;; esac`,
        'case " $* " in *" --name qt-s482913-web "*)',
        `  printf '%s|%s|%s\\n' "$STOREFRONT_PUBLISHABLE_KEY" "$JWT_SECRET" "$DATABASE_URL" > "${dir}/web-env";;`,
        "esac",
        'if [ "$1" = "run" ]; then echo 0123abcd; fi',
        "exit 0",
        "",
      ].join("\n")
    )
    await chmod(fake, 0o755)
  }
  const calls = () => readFile(join(dir, "calls"), "utf8")

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "qt-f16web-"))
    fake = join(dir, "docker")
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("starts the storefront once the backend answers, with the key and nothing of the store", async () => {
    await writeFake({ status: "ready", publishable_key: KEY })
    const asked: string[] = []
    const p = provisioner((url) => {
      asked.push(url)
      return Promise.resolve(200)
    })
    const secrets = generateRuntimeSecrets()
    await p.writeRuntimeSecrets(target, secrets)
    await p.start(target)
    expect(asked).toEqual([
      "http://s482913.tenants.internal:9000/health",
      "http://s482913-web.tenants.internal:8000/icon.svg",
      "http://atolye.v.tenants.internal:8000/icon.svg",
    ])
    const made = await calls()
    expect(made).toMatch(/--memory 384m --memory-swap 384m --cpus 1 --pids-limit 128/)
    expect(made).toContain("--tmpfs /tmp:rw,nosuid,nodev,noexec,size=64m")
    expect(made).toContain("--label com.quantticaret.role=web")
    // Its own network with the backend's HTTP process; never the shop's (its events Redis)
    const webRun = made.split("\n").find((line) => line.includes("--name qt-s482913-web ")) ?? ""
    expect(webRun).toContain("--network name=qt-s482913-web ")
    // Both names on the platform network: by number (an own domain) and by code (its fallback host)
    expect(webRun).toContain(
      "--network name=qt-platform,alias=s482913-web.tenants.internal,alias=atolye.v.tenants.internal "
    )
    expect(webRun).not.toContain("--network name=qt-s482913 ")
    expect(made).toContain("-e STOREFRONT_PUBLISHABLE_KEY")
    expect(made).not.toContain(KEY)
    for (const value of Object.values(secrets.values)) {
      expect(made).not.toContain(value)
    }
    // The key reached the container by name; the store's other values never
    expect(await readFile(join(dir, "web-env"), "utf8")).toBe(`${KEY}||\n`)
  })

  it("starts nothing of the shop when it has no sales channel yet", async () => {
    await writeFake({ status: "no_sales_channel" })
    const p = provisioner(() => Promise.resolve(200))
    await p.writeRuntimeSecrets(target, generateRuntimeSecrets())
    await expect(p.start(target)).rejects.toMatchObject({
      code: "provisioning.storefront_no_sales_channel",
    })
    expect(await calls()).not.toMatch(/run --detach --name qt-s482913-(?:shared|web) /)
  })

  it("undoes the whole start when the backend or the storefront never answers", async () => {
    await writeFake({ status: "ready", publishable_key: KEY })
    const p = provisioner(() => Promise.resolve(null))
    await p.writeRuntimeSecrets(target, generateRuntimeSecrets())
    await expect(p.start(target)).rejects.toMatchObject({ code: "provisioning.health_timeout" })
    let made = await calls()
    expect(made).not.toContain("--name qt-s482913-web ")
    expect(made).toContain("rm --force --volumes qt-s482913-shared")

    await rm(join(dir, "calls"))
    const healthy = provisioner((url) => Promise.resolve(url.endsWith("/health") ? 200 : 502))
    await expect(healthy.start(target)).rejects.toMatchObject({
      code: "provisioning.storefront_unhealthy",
    })
    made = await calls()
    expect(made).toContain("--name qt-s482913-web ")
    for (const role of ["shared", "redis", "web"]) {
      expect(made).toContain(`rm --force --volumes qt-s482913-${role}`)
    }
  })
})
