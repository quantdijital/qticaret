import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { fakeObjectStoreHttp } from "./object-store-fake"
import { FAKE_OWNER, fakeShopRoles } from "./shop-roles-fake"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { commandRunArgs, countedLines, hardeningArgs, listedContainers } from "../docker/args"
import { withShopLock } from "../docker/shop-lock"
import { DEFAULT_LIMITS } from "../docker/limits"

const COMMAND_LIMITS = DEFAULT_LIMITS.command
import { runCommand } from "../local/commands"
import { LOG_MAX_BYTES } from "../local/private-files"
import { cliBaseEnv, cliRunEnv } from "../docker/docker-cli"
import { DockerProvisioner, releaseOfLabels } from "../docker/docker-provisioner"
import {
  aliasOf,
  codeAliasOf,
  codeWebAliasOf,
  commandContainerName,
  containerName,
  dockerShopOf,
  imageRefProblem,
  labelsOf,
  networkNameProblem,
  zoneProblem,
} from "../docker/names"
import {
  composeDockerStore,
  dockerDatabaseUrl,
  mergeShopEnv,
  panelOrigin,
  platformShopEnv,
  storefrontOrigin,
} from "../docker/shop-env"
import { ProvisioningError } from "../provisioner"
import { generateRuntimeSecrets } from "../../vault/tenant-secrets"

jest.setTimeout(30_000)

const TENANT = "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0V"
const target = {
  tenant_id: TENANT,
  slug: "atolye-bicak",
  shop_no: "482913",
  port: 9231,
  public_keys: "k1,k2",
}
const settings = {
  pg_host: "postgres:5432",
  pg_tls: false,
  control_plane_url: "http://control-plane:9100",
  public_domain: "platform.example",
  storefront_domain: null,
  redis_admin_url: "redis://qt-provisioner:adminpw@redis:6379",
}

const codeOf = (run: () => unknown): string => {
  try {
    run()
  } catch (error) {
    return error instanceof ProvisioningError ? error.code : "other"
  }
  return "none"
}

describe("the Docker provisioner's names (F16.4)", () => {
  it("names everything by the shop's number; its code only its by-code aliases", () => {
    const shop = dockerShopOf(target)
    expect(shop).toEqual({
      tenant_id: TENANT,
      shop_no: "482913",
      database: "qt_tenant_s482913",
      network: "qt-s482913",
      host: "s482913",
      code: "atolye-bicak",
    })
    expect(aliasOf(shop, "tenants.internal")).toBe("s482913.tenants.internal")
    // A label of their own under the zone (adr/0091 addendum §4.4)
    expect(codeAliasOf(shop, "tenants.internal")).toBe("atolye-bicak.k.tenants.internal")
    expect(codeWebAliasOf(shop, "tenants.internal")).toBe("atolye-bicak.v.tenants.internal")
    expect(codeOf(() => codeAliasOf(shop, "evil.com"))).toBe("provisioning.docker_name_invalid")
    expect(codeOf(() => codeWebAliasOf(shop, "evil.com"))).toBe("provisioning.docker_name_invalid")
    // A code shaped like a number's label still never meets that shop's alias
    const coded = dockerShopOf({ ...target, slug: "s100001" })
    expect(codeAliasOf(coded, "tenants.internal")).toBe("s100001.k.tenants.internal")
    expect(codeAliasOf(coded, "tenants.internal")).not.toBe(
      aliasOf(dockerShopOf({ ...target, shop_no: "100001" }), "tenants.internal")
    )
    // Every internal name: the number's, never the code's
    for (const name of [shop.database, shop.network, shop.host, containerName(shop, "web")]) {
      expect(name).not.toContain("atolye")
    }
    expect(commandContainerName(shop, "0a1b2c3d4e5f")).toBe("qt-s482913-cmd-0a1b2c3d4e5f")
    expect(labelsOf(shop, "command")).toEqual({
      "com.quantticaret.managed-by": "qt-control-plane",
      "com.quantticaret.tenant": TENANT,
      "com.quantticaret.shop-no": "482913",
      "com.quantticaret.role": "command",
    })
  })

  it.each([
    [{ tenant_id: TENANT, slug: "atolye" }, "provisioning.shop_no_invalid"],
    [{ ...target, shop_no: "012345" }, "provisioning.shop_no_invalid"],
    [{ ...target, shop_no: "48291" }, "provisioning.shop_no_invalid"],
    [{ ...target, shop_no: "482913;rm" }, "provisioning.shop_no_invalid"],
    [{ ...target, shop_no: "482913\n" }, "provisioning.shop_no_invalid"],
    [{ ...target, tenant_id: "ten_01abc" }, "provisioning.tenant_id_invalid"],
    [{ ...target, tenant_id: `${TENANT}x` }, "provisioning.tenant_id_invalid"],
    [{ ...target, tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0v" }, "provisioning.tenant_id_invalid"],
    [{ ...target, slug: "ab" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "Atolye" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "atolye.evil" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "atolye--bicak" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "atolye-" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "atolye\n" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "atolye-vitrin" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "files" }, "provisioning.slug_invalid"],
    [{ ...target, slug: "panel" }, "provisioning.slug_invalid"],
  ])("refuses %j", (bad, code) => {
    expect(codeOf(() => dockerShopOf(bad))).toBe(code)
  })

  it("checks the zone, the network, the image and a command's random part", () => {
    expect(zoneProblem("tenants.internal")).toBeNull()
    expect(zoneProblem("shops.platform.local")).toBeNull()
    for (const zone of [
      "internal",
      ".tenants.internal",
      "tenants.example.com",
      "docker.internal",
    ]) {
      expect(zoneProblem(zone)).not.toBeNull()
    }
    expect(networkNameProblem("qt-platform")).toBeNull()
    expect(networkNameProblem("--network=host")).not.toBeNull()
    for (const image of [
      "qticaret-backend:0.1.0",
      "ghcr.io/quantdijital/qticaret-backend:0.1.0",
      `registry.internal:5000/qt/backend@sha256:${"a".repeat(64)}`,
    ]) {
      expect(imageRefProblem(image)).toBeNull()
    }
    for (const image of ["--privileged", "Qt:1", "a b", "http://x/y", "img:tag;ls"]) {
      expect(imageRefProblem(image)).not.toBeNull()
    }
    expect(codeOf(() => commandContainerName(dockerShopOf(target), "../x"))).toBe(
      "provisioning.docker_name_invalid"
    )
  })
})

describe("the Docker shop's env (F16.4)", () => {
  const secrets = generateRuntimeSecrets()
  const store = composeDockerStore(target, dockerShopOf(target), secrets.values, settings)

  it("holds the shop's secrets, its direct database URL and its origins", () => {
    expect(store).toMatchObject({
      NODE_ENV: "production",
      DATABASE_URL: `postgres://qt_tenant_s482913:${secrets.values.DATABASE_PASSWORD}@postgres:5432/qt_tenant_s482913`,
      BACKEND_URL: "https://atolye-bicak.platform.example",
      ADMIN_CORS: "https://atolye-bicak.platform.example",
      AUTH_CORS: "https://atolye-bicak.platform.example",
      STORE_CORS: "https://atolye-bicak-vitrin.platform.example",
      STOREFRONT_ORIGIN: "https://atolye-bicak-vitrin.platform.example",
      TENANT_ID: TENANT,
      TENANT_SIGNING_KEY: secrets.values.TENANT_SIGNING_KEY,
      CONTROL_PLANE_URL: "http://control-plane:9100",
      // Its own user on the shared Redis, never the provisioner's login
      REDIS_URL: `redis://qt-s482913:${secrets.values.REDIS_PASSWORD}@redis:6379`,
      // Its own key and buckets on the object store, never the admin's
      S3_ACCESS_KEY_ID: "QTS482913",
      S3_SECRET_ACCESS_KEY: secrets.values.OBJECT_STORE_SECRET,
      S3_BUCKET: "qt-s482913-public",
      S3_PRIVATE_BUCKET: "qt-s482913-private",
    })
    expect(Object.values(store).join("\n")).not.toContain("adminpw")
  })

  it("puts the panel at <code>.<platform> and the fallback storefront by the storefront domain", () => {
    const shop = dockerShopOf(target)
    expect(panelOrigin(shop, "platform.example")).toBe("https://atolye-bicak.platform.example")
    // No storefront domain yet: the interim name under the platform's
    expect(storefrontOrigin(shop, "platform.example", null)).toBe(
      "https://atolye-bicak-vitrin.platform.example"
    )
    // Set: a name under its own registered domain
    expect(storefrontOrigin(shop, "platform.example", "vitrin.example")).toBe(
      "https://atolye-bicak.vitrin.example"
    )
    const withDomain = composeDockerStore(target, shop, secrets.values, {
      ...settings,
      storefront_domain: "vitrin.example",
    })
    expect(withDomain).toMatchObject({
      BACKEND_URL: "https://atolye-bicak.platform.example",
      ADMIN_CORS: "https://atolye-bicak.platform.example",
      AUTH_CORS: "https://atolye-bicak.platform.example",
      STORE_CORS: "https://atolye-bicak.vitrin.example",
      STOREFRONT_ORIGIN: "https://atolye-bicak.vitrin.example",
    })
    for (const bad of ["", "vitrin", "vitrin.example/x", "Vitrin.example", "-x.example"]) {
      expect(codeOf(() => storefrontOrigin(shop, "platform.example", bad))).toBe(
        "provisioning.docker_settings_invalid"
      )
    }
    expect(codeOf(() => panelOrigin(shop, "platform"))).toBe("provisioning.docker_settings_invalid")
  })

  it("takes the platform's shared settings, never over what the store or the CLI owns", () => {
    expect(mergeShopEnv(store, { S3_ENDPOINT: "https://files.platform.example" })).toEqual({
      S3_ENDPOINT: "https://files.platform.example",
      ...store,
    })
    // The platform's one VAPID pair for staff push (adr/0094 §6), every shop's
    const vapid = {
      STAFF_PUSH_VAPID_PUBLIC_KEY: "public",
      STAFF_PUSH_VAPID_PRIVATE_KEY: "private",
      STAFF_PUSH_VAPID_SUBJECT: "mailto:ops@platform.example",
    }
    expect(mergeShopEnv(store, vapid)).toEqual({ ...vapid, ...store })
    // And its Firebase service account for the store app's push (adr/0094 §9)
    const fcm = { STAFF_PUSH_FCM_SERVICE_ACCOUNT: "eyJ0eXBlIjoic2VydmljZV9hY2NvdW50In0=" }
    expect(mergeShopEnv(store, fcm)).toEqual({ ...fcm, ...store })
    for (const name of [
      "STAFF_PUSH_VAPID_OTHER",
      "STAFF_PUSH_FCM_OTHER",
      // Each shop's own user's URL is in its store (redis-acl.ts): never one for every shop
      "REDIS_URL",
      // Each shop's own object-store key and buckets too (object-store.ts)
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
      "S3_BUCKET",
      "S3_PRIVATE_BUCKET",
      "S3_FILE_URL",
      "DATABASE_URL",
      "TENANT_ID",
      "JWT_SECRET",
      "DOCKER_HOST",
      "HTTPS_PROXY",
      "NODE_OPTIONS",
      "NODE_EXTRA_CA_CERTS",
      "NODE_TLS_REJECT_UNAUTHORIZED",
      "LD_PRELOAD",
      "PATH",
      "PGHOST",
      "PGOPTIONS",
      "MEDUSA_WORKER_MODE",
      "PAYTR_BASE_URL",
    ]) {
      expect(codeOf(() => mergeShopEnv(store, { [name]: "x" }))).toBe(
        "provisioning.docker_shared_env_invalid"
      )
    }
  })

  it("gives every shop the staff app's origins at each start, beside its own CORS (adr/0094 Ek)", () => {
    const origins = platformShopEnv("capacitor://localhost, https://localhost")
    expect(origins).toEqual({ STAFF_APP_ORIGINS: "capacitor://localhost,https://localhost" })
    const merged = mergeShopEnv(store, { S3_ENDPOINT: "https://files.platform.example" }, origins)
    expect(merged["STAFF_APP_ORIGINS"]).toBe("capacitor://localhost,https://localhost")
    // ADMIN_CORS and AUTH_CORS keep the shop's own panel alone (http(s) only); its
    // medusa-config adds the app's origins from STAFF_APP_ORIGINS
    expect(merged["ADMIN_CORS"]).toBe("https://atolye-bicak.platform.example")
    expect(merged["AUTH_CORS"]).toBe("https://atolye-bicak.platform.example")
    expect(store["STAFF_APP_ORIGINS"]).toBeUndefined()
    // Off: nothing given
    expect(platformShopEnv(null)).toEqual({})
    expect(mergeShopEnv(store, {}, platformShopEnv(null))).toEqual(store)
    for (const bad of [
      "*",
      "http://localhost",
      "capacitor://evil",
      "https://localhost,https://localhost",
    ]) {
      expect(codeOf(() => platformShopEnv(bad))).toBe("provisioning.docker_settings_invalid")
    }
    // Never through the shared settings, and never over a name the store or the CLI owns
    expect(codeOf(() => mergeShopEnv(store, { STAFF_APP_ORIGINS: "https://localhost" }))).toBe(
      "provisioning.docker_shared_env_invalid"
    )
    expect(codeOf(() => mergeShopEnv(store, {}, { ADMIN_CORS: "capacitor://localhost" }))).toBe(
      "provisioning.env_value_invalid"
    )
  })

  it("derives the database URL: no query from the store, the pooler's host, TLS off when asked", () => {
    const stored = "postgres://qt_tenant_s482913:pw@postgres:5432/qt_tenant_s482913?host=evil"
    expect(dockerDatabaseUrl(stored, null, true)).toBe(
      "postgres://qt_tenant_s482913:pw@postgres:5432/qt_tenant_s482913"
    )
    expect(dockerDatabaseUrl(stored, "pgbouncer:6432", false)).toBe(
      "postgres://qt_tenant_s482913:pw@pgbouncer:6432/qt_tenant_s482913?sslmode=disable"
    )
  })

  it("gives the CLI its own variables and the shop's, never a variable that bends it", () => {
    const base = cliBaseEnv({
      PATH: "/usr/bin",
      HOME: "/home/cp",
      DOCKER_HOST: "unix:///run/docker.sock",
      DATABASE_URL: "postgres://control-plane",
      CP_ESCROW_RECIPIENTS: "age1…",
    })
    expect(base).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/cp",
      DOCKER_HOST: "unix:///run/docker.sock",
    })
    const run = cliRunEnv({ TENANT_ID: TENANT, JWT_SECRET: "s" }, { PATH: "/usr/bin" })
    expect(run.names).toEqual(["JWT_SECRET", "TENANT_ID"])
    expect(run.env).toMatchObject({ JWT_SECRET: "s", PATH: "/usr/bin" })
    for (const name of [
      "DOCKER_HOST",
      "PATH",
      "HTTP_PROXY",
      "GODEBUG",
      "LD_PRELOAD",
      "GCONV_PATH",
    ]) {
      expect(codeOf(() => cliRunEnv({ [name]: "x" }))).toBe("provisioning.env_value_invalid")
    }
  })
})

describe("the Docker CLI's arguments (F16.4)", () => {
  const shop = dockerShopOf(target)
  const secrets = generateRuntimeSecrets()
  const env = composeDockerStore(target, shop, secrets.values, settings)
  const args = commandRunArgs({
    name: commandContainerName(shop, "0a1b2c3d4e5f"),
    image: "qticaret-backend:0.1.0",
    network: "qt-platform",
    labels: labelsOf(shop, "command"),
    envNames: Object.keys(env),
    stdin: true,
    medusa: ["exec", "./src/scripts/plan-import.js"],
    limits: COMMAND_LIMITS,
    timeoutSeconds: 105,
  })

  it("runs hardened: no capability, no privilege gain, read-only, limited, the image's user", () => {
    const pairs = (flag: string) =>
      args.flatMap((arg, i) => (arg === flag ? [args[i + 1]] : [])).filter(Boolean)
    expect(pairs("--cap-drop")).toEqual(["ALL"])
    expect(pairs("--security-opt")).toEqual(["no-new-privileges=true"])
    expect(args).toContain("--read-only")
    expect(pairs("--tmpfs")).toEqual([
      "/tmp:rw,nosuid,nodev,noexec,size=256m",
      "/home/node:rw,nosuid,nodev,noexec,size=16m,uid=1000,gid=1000,mode=0700",
    ])
    expect(pairs("--memory")).toEqual(["1536m"])
    expect(pairs("--memory-swap")).toEqual(["1536m"])
    expect(pairs("--cpus")).toEqual(["1.5"])
    expect(pairs("--pids-limit")).toEqual(["256"])
    expect(pairs("--user")).toEqual(["node"])
    expect(pairs("--pull")).toEqual(["never"])
    expect(pairs("--log-driver")).toEqual(["none"])
    expect(pairs("--network")).toEqual(["qt-platform"])
    expect(args.slice(0, 3)).toEqual(["run", "--rm", "-i"])
    for (const flag of [
      "--privileged",
      "-v",
      "--volume",
      "--mount",
      "-p",
      "--publish",
      "--cap-add",
    ]) {
      expect(args).not.toContain(flag)
    }
    expect(args.some((arg) => arg.startsWith("--network=host") || arg === "host")).toBe(false)
    // Its time limit inside the container too, so it holds without the control plane
    expect(args.slice(-7)).toEqual([
      "qticaret-backend:0.1.0",
      "timeout",
      "--kill-after=10",
      "105",
      "medusa",
      "exec",
      "./src/scripts/plan-import.js",
    ])
  })

  it("carries variable names only: no secret in the argv or a label", () => {
    const text = args.join(" ")
    for (const value of Object.values(secrets.values)) {
      expect(text).not.toContain(value)
    }
    expect(text).not.toContain(env["DATABASE_URL"])
    expect(args).toContain("JWT_SECRET")
    expect(args.filter((arg) => arg.includes("=") && arg.startsWith("com.quantticaret"))).toEqual(
      Object.entries(labelsOf(shop, "command")).map(([key, value]) => `${key}=${value}`)
    )
  })

  it("refuses limits, labels and names it cannot vouch for", () => {
    expect(
      codeOf(() => hardeningArgs({ ...COMMAND_LIMITS, memory: "1g --privileged" }, "node"))
    ).toBe("provisioning.docker_argument_invalid")
    expect(codeOf(() => hardeningArgs({ ...COMMAND_LIMITS, cpus: "0" }, "node"))).toBe(
      "provisioning.docker_argument_invalid"
    )
    expect(codeOf(() => hardeningArgs(COMMAND_LIMITS, "root:0 -v"))).toBe(
      "provisioning.docker_argument_invalid"
    )
    const run = {
      name: "qt-s482913-cmd-0a1b2c3d",
      image: "qticaret-backend:0.1.0",
      network: "qt-platform",
      labels: {},
      envNames: [],
      stdin: false,
      medusa: ["db:migrate"],
      limits: COMMAND_LIMITS,
      timeoutSeconds: 585,
    }
    expect(codeOf(() => commandRunArgs({ ...run, envNames: ["A=b"] }))).toBe(
      "provisioning.docker_argument_invalid"
    )
    expect(codeOf(() => commandRunArgs({ ...run, labels: { "com.x": "a=b c" } }))).toBe(
      "provisioning.docker_argument_invalid"
    )
    expect(codeOf(() => commandRunArgs({ ...run, timeoutSeconds: 0 }))).toBe(
      "provisioning.docker_argument_invalid"
    )
    expect(codeOf(() => commandRunArgs({ ...run, network: "--privileged" }))).toBe(
      "provisioning.docker_argument_invalid"
    )
  })

  it("reads the listing and the image's release back", () => {
    expect(
      listedContainers(
        "qt-s482913-shared\trunning\tshared\nbad line\n\nqt-s482913-redis\texited\tredis\n"
      )
    ).toEqual([
      { name: "qt-s482913-shared", state: "running", role: "shared" },
      { name: "qt-s482913-redis", state: "exited", role: "redis" },
    ])
    const labels = {
      "org.opencontainers.image.version": "0.1.0",
      "org.opencontainers.image.revision": "fea546900e950cc49e93cc76e524f2bec72e1013",
    }
    expect(releaseOfLabels(JSON.stringify(labels))).toEqual({
      version: "0.1.0",
      commit: "fea546900e950cc49e93cc76e524f2bec72e1013",
    })
    expect(
      releaseOfLabels(JSON.stringify({ ...labels, "org.opencontainers.image.revision": "" }))
    ).toBeNull()
    expect(releaseOfLabels("null")).toBeNull()
    expect(releaseOfLabels("not json")).toBeNull()
  })
})

describe("the Docker provisioner with a stand-in docker CLI (F16.4)", () => {
  let dir: string
  let fake: string
  let redisCalls: string[][]
  let s3Calls: string[]
  let roleCalls: string[]
  const options = (stateDir: string, dockerBin: string) => ({
    shopRoles: fakeShopRoles(roleCalls),
    s3AdminUrl: "https://FAKEADMINKEY:fake-admin-secret@files.platform.example",
    objectStoreHttp: fakeObjectStoreHttp(s3Calls),
    adminUrl: "postgres://qt_provisioner:pw@postgres:5432/postgres",
    redisAdminUrl: "redis://qt-provisioner:adminpw@redis:6379",
    redisAdmin: () => ({
      call: (...args: string[]) => {
        redisCalls.push(args)
        if (args[0] === "INFO") {
          return Promise.resolve("redis_version:7.4.11\r\n")
        }
        return Promise.resolve(args[0] === "SCAN" ? ["0", []] : "OK")
      },
      quit: () => Promise.resolve("OK"),
    }),
    image: "qticaret-backend:0.1.0",
    network: "qt-platform",
    stateDir,
    zone: "tenants.internal",
    publicDomain: "platform.example",
    storefrontDomain: null,
    controlPlaneUrl: "http://control-plane:9100",
    sharedEnvFile: null,
    pgTls: false,
    redisImage: "redis:7.4.11-alpine",
    storefrontImage: "qticaret-storefront:0.1.0",
    pooler: null,
    layout: "shared" as const,
    splitShops: new Set<string>(),
    backupRecipients: [],
    backupScript: "/opt/qt/infra/backup/backup.sh",
    dockerBin,
  })

  beforeEach(async () => {
    redisCalls = []
    s3Calls = []
    roleCalls = []
    dir = await mkdtemp(join(tmpdir(), "qt-f16dk-"))
    fake = join(dir, "docker")
    // Records its argv and what of the shop's env it was given, prints a result line
    await writeFile(
      fake,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$@" >> "${dir}/argv"`,
        `if [ "$1" = "info" ]; then cat "${dir}/debug" 2>/dev/null || echo false; exit 0; fi`,
        'if [ "$1" = "network" ] || [ "$1" = "volume" ]; then [ "$2" = "inspect" ] && exit 1; exit 0; fi',
        'case " $* " in *" --detach "*) echo 0123abcd; exit 0;; esac',
        'if [ "$1" = "run" ]; then',
        `  printf '%s\\n' "$JWT_SECRET" > "${dir}/env-jwt"`,
        `  printf '%s\\n' "$EVENTS_REDIS_URL" > "${dir}/env-events"`,
        `  printf '%s\\n' "$REDIS_URL" > "${dir}/env-redis"`,
        `  printf '%s\\n' "$DATABASE_URL" > "${dir}/env-db"`,
        `  printf '%s\\n' "$PGOPTIONS" > "${dir}/env-pgoptions"`,
        `  cat > "${dir}/stdin"`,
        '  echo "migrating"',
        "  echo 'QT_TENANT_RESULT {\"orders\":3}'",
        "fi",
        "exit 0",
        "",
      ].join("\n")
    )
    await chmod(fake, 0o755)
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("is refused with settings it cannot vouch for", () => {
    const state = join(tmpdir(), "x")
    expect(
      codeOf(() => new DockerProvisioner({ ...options(state, fake), image: "--privileged" }))
    ).toBe("provisioning.docker_settings_invalid")
    expect(
      codeOf(
        () =>
          new DockerProvisioner({
            ...options(state, fake),
            adminUrl: "postgres://u:pw@localhost/postgres",
          })
      )
    ).toBe("provisioning.docker_settings_invalid")
    expect(
      codeOf(
        () =>
          new DockerProvisioner({
            ...options(state, fake),
            redisAdminUrl: "redis://default:pw@redis:6379",
          })
      )
    ).toBe("provisioning.docker_settings_invalid")
    expect(codeOf(() => new DockerProvisioner({ ...options("relative", fake) }))).toBe(
      "provisioning.docker_settings_invalid"
    )
  })

  it("writes a private store, runs a command with its values outside the argv, and removes it", async () => {
    const state = join(dir, "state")
    const provisioner = new DockerProvisioner(options(state, fake))
    const secrets = generateRuntimeSecrets()
    await provisioner.writeRuntimeSecrets(target, secrets)
    const envFile = join(state, "shops", "482913", ".env")
    expect((await stat(envFile)).mode & 0o777).toBe(0o600)
    expect((await stat(join(state, "shops", "482913"))).mode & 0o777).toBe(0o700)
    // A second write never lands on a store already there
    await expect(provisioner.writeRuntimeSecrets(target, secrets)).rejects.toMatchObject({
      code: "provisioning.foreign_shop",
    })

    const result = await provisioner.runTenantCommand(target, {
      name: "plan-import",
      document: '{"signed":"doc"}',
    })
    expect(result).toMatchObject({
      ok: true,
      exit_code: 0,
      timed_out: false,
      result: { orders: 3 },
    })

    const argv = await readFile(join(dir, "argv"), "utf8")
    expect(argv).not.toContain(secrets.values.JWT_SECRET)
    expect(argv).not.toContain(secrets.values.DATABASE_PASSWORD)
    expect(argv).toContain("JWT_SECRET\n")
    expect(argv).toContain("--log-driver\nnone\n")
    // The container removed after the run whatever happened
    expect(argv).toMatch(/rm\n--force\n--volumes\nqt-s482913-cmd-[0-9a-f]{12}\n$/)
    // The values reached the CLI's own environment: the direct URL with TLS off, as the
    // owner role opened for this command alone, never the running shop's login
    expect((await readFile(join(dir, "env-jwt"), "utf8")).trim()).toBe(secrets.values.JWT_SECRET)
    expect((await readFile(join(dir, "env-db"), "utf8")).trim()).toBe(
      `postgres://${FAKE_OWNER.user}:${FAKE_OWNER.password}@postgres:5432/qt_tenant_s482913?sslmode=disable`
    )
    expect(argv).not.toContain(FAKE_OWNER.password)
    expect(roleCalls).toEqual([
      "ensure qt_tenant_s482913 12",
      "open qt_tenant_s482913",
      "close qt_tenant_s482913",
    ])
    expect((await readFile(join(dir, "env-pgoptions"), "utf8")).trim()).toContain(
      "statement_timeout=0"
    )
    expect(await readFile(join(dir, "stdin"), "utf8")).toBe('{"signed":"doc"}')
    // The shop's own Redis user, applied again before the command and saved
    expect((await readFile(join(dir, "env-redis"), "utf8")).trim()).toBe(
      `redis://qt-s482913:${secrets.values.REDIS_PASSWORD}@redis:6379`
    )
    expect(argv).not.toContain(secrets.values.REDIS_PASSWORD)
    expect(redisCalls.map((call) => call.slice(0, 3))).toEqual([
      // The Redis's version first: its Lua sandbox must hold (shops may EVAL)
      ["INFO", "server"],
      ["ACL", "SETUSER", "qt-s482913"],
      ["ACL", "SAVE"],
    ])
    expect(redisCalls.flat()).not.toContain(secrets.values.REDIS_PASSWORD)
    // Its own object-store identity made sure of before the command, its key only added
    expect(s3Calls).toContain("PutUserPolicy")
    expect(s3Calls).toContain("CreateAccessKey")
    expect(argv).not.toContain(secrets.values.OBJECT_STORE_SECRET)

    expect(provisioner.apiBaseUrl(target)).toBe("http://s482913.tenants.internal:9000")
    await expect(provisioner.portUsable(9231)).resolves.toBe(true)

    await provisioner.removeRuntimeSecrets(target)
    await expect(stat(join(state, "shops", "482913"))).rejects.toThrow()
  })

  it("refuses another shop's store and keeps a store while one of the shop's containers exists", async () => {
    const state = join(dir, "state")
    const provisioner = new DockerProvisioner(options(state, fake))
    await provisioner.writeRuntimeSecrets(target, generateRuntimeSecrets())
    await expect(
      provisioner.runTenantCommand(
        { ...target, tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0W" },
        {
          name: "order-count",
        }
      )
    ).rejects.toMatchObject({ code: "provisioning.foreign_shop" })

    await writeFile(
      fake,
      [
        "#!/bin/sh",
        'if [ "$1" = "ps" ]; then printf "qt-s482913-shared\\trunning\\n"; fi',
        "exit 0",
        "",
      ].join("\n")
    )
    await expect(provisioner.removeRuntimeSecrets(target)).rejects.toMatchObject({
      code: "provisioning.shop_running",
    })
  })

  it("refuses to hand a shop's values to a daemon in debug mode (it logs request bodies)", async () => {
    const state = join(dir, "state")
    const provisioner = new DockerProvisioner(options(state, fake))
    await provisioner.writeRuntimeSecrets(target, generateRuntimeSecrets())
    await writeFile(join(dir, "debug"), "true\n")
    await expect(provisioner.runTenantCommand(target, { name: "migrate" })).rejects.toMatchObject({
      code: "provisioning.docker_daemon_debug",
    })
    // Nothing ran
    expect(await readFile(join(dir, "argv"), "utf8")).not.toContain("run\n")
  })

  it("takes a docker CLI by absolute path only", () => {
    expect(codeOf(() => new DockerProvisioner(options(join(dir, "s"), "docker")))).toBe(
      "provisioning.docker_settings_invalid"
    )
  })
})

describe("the shop's store operations, one at a time (F16.4 review L5)", () => {
  it("runs a shop's operations in order, another shop's beside them", async () => {
    const seen: string[] = []
    const slow = (label: string, ms: number) => async () => {
      seen.push(`${label}:start`)
      await new Promise((resolve) => setTimeout(resolve, ms))
      seen.push(`${label}:end`)
      return label
    }
    const results = await Promise.all([
      withShopLock("482913", slow("a1", 30)),
      withShopLock("482913", slow("a2", 1)),
      withShopLock("555555", slow("b1", 1)),
    ])
    expect(results).toEqual(["a1", "a2", "b1"])
    expect(seen.indexOf("a2:start")).toBeGreaterThan(seen.indexOf("a1:end"))
    expect(seen.indexOf("b1:end")).toBeLessThan(seen.indexOf("a1:end"))
  })

  it("goes on after a failed operation", async () => {
    await expect(withShopLock("482913", () => Promise.reject(new Error("failed")))).rejects.toThrow(
      "failed"
    )
    await expect(withShopLock("482913", () => Promise.resolve("next"))).resolves.toBe("next")
  })

  it("counts every listed line as a container, readable or not", () => {
    expect(countedLines("")).toBe(0)
    expect(countedLines("abc\n\n  \nname,with,aliases\n")).toBe(2)
  })

  it("writes one run's output to its log up to the log's cap only (review L9)", async () => {
    const folder = await mkdtemp(join(tmpdir(), "qt-f16dk-log-"))
    try {
      await chmod(folder, 0o700)
      const logFile = join(folder, "commands.log")
      const result = await runCommand({
        cli: "",
        program: process.execPath,
        cwd: folder,
        env: { PATH: process.env["PATH"] ?? "/usr/bin" },
        args: ["-e", `process.stdout.write("x".repeat(${String(LOG_MAX_BYTES + 1024 * 1024)}))`],
        timeoutMs: 30_000,
        logFile,
      })
      expect(result.ok).toBe(true)
      expect((await stat(logFile)).size).toBe(LOG_MAX_BYTES)
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })
})
