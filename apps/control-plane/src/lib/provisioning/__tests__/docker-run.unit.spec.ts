import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { fakeObjectStoreHttp } from "./object-store-fake"
import { fakeShopRoles } from "./shop-roles-fake"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DockerProvisioner } from "../docker/docker-provisioner"
import { dockerShopOf } from "../docker/names"
import { DEFAULT_LIMITS, limitsOf, parseLimits } from "../docker/limits"
import { backendRunArgs, redisRunArgs, rolesOf } from "../docker/run-args"
import { allRunning, backendEnv } from "../docker/runtime"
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
// A stand-in key: the schema's shape, no real key's
const KEY_LINE = 'QT_TENANT_RESULT {"status":"ready","publishable_key":"pk_standinstorefront"}'
const pairs = (args: string[], flag: string) =>
  args.flatMap((arg, i) => (arg === flag ? [args[i + 1]] : []))

describe("running a Docker shop: arguments (F16.4 part 2)", () => {
  it("runs the events Redis small, hardened, persistent, on the shop's network only", () => {
    const args = redisRunArgs({
      name: "qt-s482913-redis",
      image: "redis:7.4.11-alpine",
      network: "qt-s482913",
      volume: "qt-s482913-redis-data",
      labels: { "com.quantticaret.tenant": TENANT },
      limits: DEFAULT_LIMITS.redis,
    })
    expect(pairs(args, "--network")).toEqual(["qt-s482913"])
    expect(pairs(args, "--user")).toEqual(["999:999"])
    expect(pairs(args, "--cap-drop")).toEqual(["ALL"])
    expect(pairs(args, "--memory")).toEqual([DEFAULT_LIMITS.redis.memory])
    expect(args).toContain("--read-only")
    expect(pairs(args, "--mount")).toEqual([
      "type=volume,source=qt-s482913-redis-data,target=/data",
    ])
    expect(args.slice(args.indexOf("redis:7.4.11-alpine"))).toEqual([
      "redis:7.4.11-alpine",
      "redis-server",
      "--maxmemory",
      "64mb",
      "--maxmemory-policy",
      "noeviction",
      "--appendonly",
      "yes",
      "--appendfsync",
      "everysec",
      "--save",
      "",
      "--protected-mode",
      "no",
    ])
    expect(args).not.toContain("--publish")
  })

  it("runs a backend on both networks, its aliases on the platform's, names for its env", () => {
    const args = backendRunArgs({
      name: "qt-s482913-shared",
      image: "qticaret-backend:0.1.0",
      network: "qt-platform",
      aliases: ["s482913.tenants.internal", "atolye.k.tenants.internal"],
      shopNetwork: "qt-s482913",
      labels: { "com.quantticaret.role": "shared" },
      envNames: ["DATABASE_URL", "JWT_SECRET"],
      limits: DEFAULT_LIMITS.shared,
    })
    expect(pairs(args, "--network")).toEqual([
      "name=qt-platform,alias=s482913.tenants.internal,alias=atolye.k.tenants.internal",
      "name=qt-s482913",
    ])
    expect(pairs(args, "--restart")).toEqual(["unless-stopped"])
    expect(pairs(args, "--user")).toEqual(["node"])
    expect(pairs(args, "-e")).toEqual(["DATABASE_URL", "JWT_SECRET"])
    expect(pairs(args, "--security-opt")).toEqual(["no-new-privileges=true"])
    expect(args.at(-1)).toBe("qticaret-backend:0.1.0")
    for (const flag of ["--privileged", "-v", "--volume", "-p", "--publish", "--cap-add"]) {
      expect(args).not.toContain(flag)
    }
    expect(() =>
      backendRunArgs({
        name: "qt-s482913-shared",
        image: "x",
        network: "qt-platform",
        aliases: ["s1.tenants.internal", "s1.tenants.internal,alias=evil"],
        shopNetwork: "qt-s482913",
        labels: {},
        envNames: [],
        limits: DEFAULT_LIMITS.shared,
      })
    ).toThrow(ProvisioningError)
  })

  it("runs one shared process for a small shop, server + worker when split", () => {
    expect(rolesOf("shared")).toEqual(["shared"])
    expect(rolesOf("split")).toEqual(["server", "worker"])
    const owned = (states: Record<string, string>) =>
      Object.entries(states).map(([role, state]) => ({ name: `qt-s482913-${role}`, state, role }))
    const up = { redis: "running", web: "running" }
    expect(allRunning(owned({ shared: "running", ...up }), "shared")).toBe(true)
    expect(
      allRunning(owned({ shared: "running", redis: "exited", web: "running" }), "shared")
    ).toBe(false)
    // Its storefront is part of a running shop
    expect(allRunning(owned({ shared: "running", redis: "running" }), "shared")).toBe(false)
    expect(allRunning(owned({ server: "running", ...up }), "split")).toBe(false)
    expect(allRunning(owned({ server: "running", worker: "running", ...up }), "split")).toBe(true)
    expect(allRunning(owned({ server: "running", worker: "restarting", ...up }), "split")).toBe(
      false
    )
  })

  it("gives the backend the pooler's URL, its events Redis, its role and a heap under its limit", () => {
    const env = backendEnv(
      {
        bin: "/usr/bin/docker",
        image: "i",
        redisImage: "r",
        network: "n",
        pgTls: false,
        pooler: "pgbouncer:6432",
        limits: DEFAULT_LIMITS,
      },
      shop,
      { DATABASE_URL: "postgres://qt_tenant_s482913:pw@postgres:5432/qt_tenant_s482913" },
      "worker"
    )
    expect(env).toMatchObject({
      DATABASE_URL:
        "postgres://qt_tenant_s482913:pw@pgbouncer:6432/qt_tenant_s482913?sslmode=disable",
      EVENTS_REDIS_URL: "redis://qt-s482913-redis:6379",
      MEDUSA_WORKER_MODE: "worker",
      NODE_OPTIONS: "--conditions=qt-compiled --max-old-space-size=576",
    })
  })
})

describe("the containers' limits, in one place (F16.4)", () => {
  it("defaults to one shared-process shop on a box with ~8 GB free", () => {
    expect(limitsOf({})).toEqual(DEFAULT_LIMITS)
    expect(DEFAULT_LIMITS.shared).toEqual({
      memory: "1024m",
      cpus: "1.5",
      pids: 512,
      tmp: "256m",
      heap_mb: 640,
    })
    expect(DEFAULT_LIMITS.redis.maxmemory_mb).toBe(64)
  })

  it("takes each role's limits from one variable, over its defaults", () => {
    const limits = limitsOf({
      CP_DOCKER_LIMITS_SHARED: "memory=768m,heap=512",
      CP_DOCKER_LIMITS_REDIS: "memory=64m,maxmemory=32",
    })
    expect(limits.shared).toEqual({ ...DEFAULT_LIMITS.shared, memory: "768m", heap_mb: 512 })
    expect(limits.redis).toEqual({ ...DEFAULT_LIMITS.redis, memory: "64m", maxmemory_mb: 32 })
    expect(limits.worker).toEqual(DEFAULT_LIMITS.worker)
  })

  it("refuses a heap or maxmemory too close to its memory, and anything else", () => {
    expect(parseLimits("memory=512m,heap=500", DEFAULT_LIMITS.shared)).toBeNull()
    expect(parseLimits("maxmemory=120", DEFAULT_LIMITS.redis)).toBeNull()
    expect(parseLimits("heap=64", DEFAULT_LIMITS.redis)).toBeNull()
    expect(parseLimits("memory=1g --privileged", DEFAULT_LIMITS.shared)).toBeNull()
    expect(parseLimits("cpus=0", DEFAULT_LIMITS.shared)).toBeNull()
    expect(parseLimits("pids=5", DEFAULT_LIMITS.shared)).toBeNull()
    expect(parseLimits("memory=2g", DEFAULT_LIMITS.command)).toEqual({
      ...DEFAULT_LIMITS.command,
      memory: "2g",
    })
  })
})

describe("running a Docker shop with a stand-in docker CLI (F16.4 part 2)", () => {
  let dir: string
  let fake: string
  const provisionerIn = (layout: "shared" | "split", network = "") =>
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
      statusOf: () => Promise.resolve(200),
      network: "qt-platform",
      stateDir: join(dir, `state${network}`),
      zone: "tenants.internal",
      publicDomain: "platform.example",
      storefrontDomain: null,
      controlPlaneUrl: "http://control-plane:9100",
      sharedEnvFile: null,
      pgTls: true,
      pooler: null,
      layout,
      splitShops: new Set(),
      backupRecipients: [],
      backupScript: "/opt/qt/infra/backup/backup.sh",
      dockerBin: fake,
    })

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "qt-f16dk-run-"))
    fake = join(dir, "docker")
    await writeFile(
      fake,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$*" >> "${dir}/calls"`,
        'if [ "$1" = "info" ]; then echo false; exit 0; fi',
        `if [ "$2" = "ls" ]; then [ -f "${dir}/inspect" ] && echo found; exit 0; fi`,
        `if [ "$2" = "inspect" ]; then cat "${dir}/inspect"; exit 0; fi`,
        `case " $* " in *storefront-key*) echo '${KEY_LINE}'; exit 0;; esac`,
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

  it("starts the shop's network, Redis and its process(es), values never on the command line", async () => {
    const provisioner = provisionerIn("split")
    const secrets = generateRuntimeSecrets()
    await provisioner.writeRuntimeSecrets(target, secrets)
    await provisioner.start(target)
    const calls = await readFile(join(dir, "calls"), "utf8")
    expect(calls).toContain("network create --internal --driver bridge")
    expect(calls).toContain("volume create")
    expect(calls).toMatch(/run --detach --name qt-s482913-redis .* redis-server/)
    expect(calls).toMatch(
      /run --detach --name qt-s482913-server .*--network name=qt-platform,alias=s482913\.tenants\.internal,alias=atolye\.k\.tenants\.internal --network name=qt-s482913/
    )
    expect(calls).toMatch(
      /run --detach --name qt-s482913-worker .*--network name=qt-platform --network name=qt-s482913 /
    )
    // The storefront's network: the server's (HTTP) only, never the worker's or the Redis's
    expect(calls).toMatch(
      /run --detach --name qt-s482913-server .*--network name=qt-s482913-web,alias=qt-s482913-server-api /
    )
    expect(calls).not.toMatch(/--name qt-s482913-(?:worker|redis) .*qt-s482913-web/)
    expect(calls).toContain("network create --internal --driver bridge --label")
    // The key asked first, the storefront last, under its own alias
    expect(calls.indexOf("storefront-key.js")).toBeLessThan(calls.indexOf("qt-s482913-server"))
    expect(calls).toMatch(
      /run --detach --name qt-s482913-web .*--network name=qt-platform,alias=s482913-web\.tenants\.internal,alias=atolye\.v\.tenants\.internal --network name=qt-s482913-web .*qticaret-storefront:0\.1\.0\n/
    )
    expect(calls).not.toContain("pk_standinstorefront")
    for (const value of Object.values(secrets.values)) {
      expect(calls).not.toContain(value)
    }
    // Nothing listed as running in this stand-in: not running, health not asked
    await expect(provisioner.probe(target)).resolves.toMatchObject({
      secrets: true,
      running: false,
      healthy: false,
    })
  })

  it("refuses a shop network another shop's labels mark", async () => {
    const provisioner = provisionerIn("shared")
    await provisioner.writeRuntimeSecrets(target, generateRuntimeSecrets())
    await writeFile(
      join(dir, "inspect"),
      JSON.stringify({
        "com.quantticaret.managed-by": "qt-control-plane",
        "com.quantticaret.tenant": "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0W",
      })
    )
    await expect(provisioner.start(target)).rejects.toMatchObject({
      code: "provisioning.foreign_shop",
    })
    // Nothing of the shop was run
    expect(await readFile(join(dir, "calls"), "utf8")).not.toMatch(/^run /m)
  })

  it("undoes a failed start and says so when something of the shop is left", async () => {
    const provisioner = provisionerIn("split")
    await provisioner.writeRuntimeSecrets(target, generateRuntimeSecrets())
    // The worker's run fails: the start fails, every name it may have made is removed
    await writeFile(
      fake,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$*" >> "${dir}/calls"`,
        'if [ "$1" = "info" ]; then echo false; exit 0; fi',
        `case " $* " in *storefront-key*) echo '${KEY_LINE}'; exit 0;; esac`,
        'case " $* " in *" --name qt-s482913-worker "*) exit 125;; esac',
        `if [ "$1" = "ps" ] && [ -f "${dir}/stuck" ]; then echo 0123456789ab; fi`,
        "exit 0",
        "",
      ].join("\n")
    )
    await expect(provisioner.start(target)).rejects.toMatchObject({
      code: "provisioning.start_failed",
    })
    const calls = await readFile(join(dir, "calls"), "utf8")
    for (const role of ["shared", "server", "worker", "redis", "web"]) {
      expect(calls).toContain(`rm --force --volumes qt-s482913-${role}`)
    }
    // A container the daemon will not let go: never reported as a clean failure
    await writeFile(join(dir, "stuck"), "")
    await expect(provisioner.start(target)).rejects.toMatchObject({
      code: "provisioning.start_rollback_incomplete",
    })
  })
})
