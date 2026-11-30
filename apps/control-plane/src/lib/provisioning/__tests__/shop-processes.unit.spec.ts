import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { appendFile } from "node:fs/promises"
import { layoutOf } from "../local/layout"
import { LocalProvisioner } from "../local/local-provisioner"
import { generateRuntimeSecrets } from "../../vault/tenant-secrets"
import type { ShopLayout } from "../local/layout"
import {
  LOCAL_WORKER_OFFSET,
  backendProcess,
  healthOf,
  isPortFree,
  ownedProcessPid,
  workerProcess,
} from "../local/process"
import {
  LOCAL_SPLIT_ENV,
  SPLIT_ENV,
  pairState,
  pairUp,
  startPair,
  stopPair,
} from "../local/shop-processes"

jest.setTimeout(60_000)

// A stand-in for `medusa start -p <port>`: answers /health, and writes the env it got
const CLI = [
  "const fs = require('node:fs')",
  "const port = Number(process.argv[process.argv.indexOf('-p') + 1])",
  "const name = process.argv[2] === 'start' ? String(port) : 'command'",
  "fs.writeFileSync(process.env.QT_TEST_OUT + '/' + name + '.json', JSON.stringify(process.env))",
  "if (name !== 'command') {",
  "  require('node:http').createServer((q, s) => s.writeHead(200).end()).listen(port, '127.0.0.1')",
  "}",
].join("\n")

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function freePort(): Promise<number> {
  for (let port = 9290; port <= 9299; port++) {
    if ((await isPortFree(port)) && (await isPortFree(port + LOCAL_WORKER_OFFSET))) {
      return port
    }
  }
  throw new Error("no free port pair in 9290-9299")
}

async function listening(port: number): Promise<void> {
  for (let i = 0; i < 50 && (await healthOf(port)).status !== 200; i++) {
    await pause(100)
  }
}

describe("a local shop as server + worker (adr/0091 §5)", () => {
  let root: string
  let layout: ShopLayout
  let port: number
  let env: Record<string, string>
  const envOf = async (p: number) =>
    JSON.parse(await readFile(join(root, `${String(p)}.json`), "utf8")) as Record<string, string>

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "qt-split-"))
    layout = layoutOf("atolye-bicak", root)
    await mkdir(dirname(layout.cli), { recursive: true })
    await writeFile(layout.cli, CLI)
    await mkdir(layout.serverDir, { recursive: true })
    port = await freePort()
    env = {
      PATH: process.env["PATH"] ?? "",
      QT_TEST_OUT: root,
      REDIS_URL: "redis://localhost:56379/1",
    }
  })
  afterEach(async () => {
    await stopPair(layout, port)
    await rm(root, { recursive: true, force: true })
  })

  it("gives the worker its own port, pid file and log, and a command line of its own", () => {
    const worker = workerProcess(layout, 9231)
    const backend = backendProcess(layout, 9231)
    expect(worker.port).toBe(12231)
    expect(worker.args.slice(-2)).toEqual(["-p", "12231"])
    expect(worker.pidFile).not.toBe(backend.pidFile)
    expect(worker.logFile).not.toBe(backend.logFile)
    expect(LOCAL_SPLIT_ENV.CP_LOCAL_SHOP_SPLIT.safeParse("on").success).toBe(true)
    expect(LOCAL_SPLIT_ENV.CP_LOCAL_SHOP_SPLIT.safeParse("yes").success).toBe(false)
  })

  it("starts both together with their modes, leaves a running pair alone, stops both", async () => {
    await startPair(layout, port, env, true)
    await listening(port)
    await listening(port + LOCAL_WORKER_OFFSET)
    expect(await envOf(port)).toMatchObject(SPLIT_ENV.server)
    expect(await envOf(port + LOCAL_WORKER_OFFSET)).toMatchObject({
      MEDUSA_WORKER_MODE: "worker",
      MEDUSA_REDIS_MODULES: "on",
      MEDUSA_ADMIN: "off",
      REDIS_URL: env["REDIS_URL"],
    })
    expect(await pairUp(layout, port, true)).toBe(true)
    const pids = [
      await ownedProcessPid(backendProcess(layout, port)),
      await ownedProcessPid(workerProcess(layout, port)),
    ]
    await startPair(layout, port, env, true)
    expect([
      await ownedProcessPid(backendProcess(layout, port)),
      await ownedProcessPid(workerProcess(layout, port)),
    ]).toEqual(pids)

    await stopPair(layout, port)
    expect(await pairState(layout, port)).toEqual({ server: false, worker: false, wasSplit: false })
    expect(await isPortFree(port)).toBe(true)
    expect(await isPortFree(port + LOCAL_WORKER_OFFSET)).toBe(true)
  })

  it("restarts the whole pair when only one is left, and goes back to one shared process", async () => {
    await startPair(layout, port, env, true)
    await listening(port + LOCAL_WORKER_OFFSET)
    // The worker dies: its backend runs as `server`, never left alone
    const worker = await ownedProcessPid(workerProcess(layout, port))
    process.kill(-(worker ?? 0), "SIGKILL")
    await pause(300)
    expect(await pairUp(layout, port, true)).toBe(false)
    const server = await ownedProcessPid(backendProcess(layout, port))
    await startPair(layout, port, env, true)
    await listening(port + LOCAL_WORKER_OFFSET)
    expect(await ownedProcessPid(backendProcess(layout, port))).not.toBe(server)
    expect((await pairState(layout, port)).worker).toBe(true)

    // Switched off: the server-mode backend and its worker go, one shared process comes up
    expect(await pairUp(layout, port, false)).toBe(false)
    await startPair(layout, port, env, false)
    await listening(port)
    expect(await pairState(layout, port)).toEqual({ server: true, worker: false, wasSplit: false })
    expect((await envOf(port))["MEDUSA_WORKER_MODE"]).toBeUndefined()
    expect(await pairUp(layout, port, false)).toBe(true)
  })

  it("refuses the split without Redis, and leaves nothing up when the second cannot start", async () => {
    const noRedis = Object.fromEntries(Object.entries(env).filter(([key]) => key !== "REDIS_URL"))
    await expect(startPair(layout, port, noRedis, true)).rejects.toMatchObject({
      code: "provisioning.split_needs_redis",
    })
    // The backend's port taken by someone else: the worker started first is stopped again
    const squatter = createServer().listen(port, "127.0.0.1")
    try {
      await expect(startPair(layout, port, env, true)).rejects.toMatchObject({
        code: "provisioning.port_in_use",
      })
      expect(await pairState(layout, port)).toMatchObject({ server: false, worker: false })
    } finally {
      squatter.close()
    }
  })

  it("runs the provisioner's shop split: commands on the Redis modules, running only as a pair", async () => {
    for (const build of layout.builds) {
      await mkdir(build.source, { recursive: true })
      await mkdir(dirname(build.built), { recursive: true })
      await writeFile(build.built, "")
    }
    await mkdir(layout.backendModules, { recursive: true })
    const target = { tenant_id: "ten_01ABC", slug: "atolye-bicak", port, public_keys: "k1" }
    const local = new LocalProvisioner({
      nodeEnv: "development",
      adminUrl: "postgres://postgres:pw@localhost:55432/postgres",
      redisUrl: "redis://localhost:56379",
      mailpitUrl: null,
      controlPlaneUrl: "http://localhost:9100",
      split: true,
      root,
    })
    await rm(layout.dir, { recursive: true, force: true })
    await local.writeRuntimeSecrets(target, generateRuntimeSecrets())
    await appendFile(layout.envFile, `QT_TEST_OUT=${root}\n`)
    await mkdir(layout.serverDir, { recursive: true })

    // `db:migrate` then makes the Redis workflow engine's tables too
    await local.runTenantCommand(target, { name: "migrate" })
    expect(JSON.parse(await readFile(join(root, "command.json"), "utf8"))).toMatchObject({
      MEDUSA_REDIS_MODULES: "on",
    })

    await local.start(target)
    await listening(port)
    await listening(port + LOCAL_WORKER_OFFSET)
    expect(await local.probe(target)).toMatchObject({ running: true, healthy: true })
    await expect(local.removeRuntimeSecrets(target)).rejects.toMatchObject({
      code: "provisioning.shop_running",
    })
    process.kill(-((await ownedProcessPid(workerProcess(layout, port))) ?? 0), "SIGKILL")
    await pause(300)
    expect((await local.probe(target)).running).toBe(false)
    await local.stop(target)
    expect(await pairState(layout, port)).toMatchObject({ server: false, worker: false })
  })
})
