import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { startCompanions, stopCompanions } from "../local/companions"
import { layoutOf } from "../local/layout"
import { isPortFree, ownedPid, ownedProcessPid, panelProcess } from "../local/process"
import {
  LOCAL_STOREFRONT_OFFSET,
  localStorefrontOrigin,
  storefrontArgs,
  storefrontEnv,
  storefrontProcess,
  storefrontTsconfigText,
} from "../local/storefront"

jest.setTimeout(30_000)

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// A stand-in for Vite and for `next dev`: listens on `--port`
const LISTENER = [
  "const port = Number(process.argv[process.argv.indexOf('--port') + 1])",
  "require('node:http').createServer((req, res) => res.end('ok')).listen(port, '127.0.0.1')",
].join("\n")

/** A backend port in 9290–9299 whose panel (+1000) and storefront (+2000) ports are free too. */
async function freePort(): Promise<number> {
  for (let port = 9290; port <= 9299; port++) {
    const all = await Promise.all([port, port + 1000, port + 2000].map((each) => isPortFree(each)))
    if (all.every(Boolean)) {
      return port
    }
  }
  throw new Error("no free port in 9290-9299")
}

async function waitListening(port: number): Promise<void> {
  for (let i = 0; i < 50 && (await isPortFree(port)); i++) {
    await pause(100)
  }
}

// Not a real secret: the shape of the shop's value, made up for the test
const SHOP = { STOREFRONT_IP_SECRET: "x".repeat(40), JWT_SECRET: "y".repeat(40), TENANT_ID: "t" }

describe("a local shop's storefront (adr/0061 Ek 2026-11-29)", () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "qt-c10-sf-"))
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("takes the backend's port + 2000, clear of the main dev servers and the panels", () => {
    expect(LOCAL_STOREFRONT_OFFSET).toBe(2000)
    const layout = layoutOf("atolye-bicak", root)
    // Backends 9200–9299 → storefronts 11200–11299: never 8000, 5173, 5174, 9000, 9100 or a panel's
    for (const port of [9200, 9231, 9299]) {
      const storefront = storefrontProcess(layout, port).port
      expect(storefront).toBe(port + 2000)
      expect(storefront).toBeGreaterThanOrEqual(11200)
      expect(storefront).toBeLessThanOrEqual(11299)
      expect(storefront).not.toBe(panelProcess(layout, port).port)
    }
    expect(localStorefrontOrigin(9231)).toBe("http://localhost:11231")
  })

  it("runs `next dev` of the storefront app with its own pid file, log and port", () => {
    const layout = layoutOf("atolye-bicak", root)
    const proc = storefrontProcess(layout, 9231)
    expect(proc).toEqual({
      pidFile: join(layout.dir, "storefront.pid"),
      logFile: join(layout.logDir, "storefront.log"),
      cwd: join(root, "apps", "storefront"),
      args: [layout.storefrontNext, "dev", "--port", "11231"],
      port: 11231,
    })
    expect(storefrontArgs(layout, 11231)).toEqual(proc.args)
    expect(proc.pidFile).not.toBe(layout.pidFile)
    expect(proc.pidFile).not.toBe(layout.panelPidFile)
  })

  it("points it at the shop's backend and panel, its own output, and nothing else of the shop's", () => {
    const layout = layoutOf("atolye-bicak", root)
    const env = storefrontEnv(layout, 9231, SHOP, { PATH: "/bin", HOME: "/home/x", OTHER: "no" })
    expect(env).toEqual({
      PATH: "/bin",
      HOME: "/home/x",
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: "--max-old-space-size=2048",
      MEDUSA_BACKEND_URL: "http://localhost:9231",
      STOREFRONT_ORIGIN: "http://localhost:11231",
      // Empty, so the main shop's key in `.env.local` never applies: asked of its own backend
      STOREFRONT_PUBLISHABLE_KEY: "",
      STOREFRONT_IP_SECRET: SHOP.STOREFRONT_IP_SECRET,
      PANEL_ORIGIN: "http://localhost:10231",
      STOREFRONT_DIST_DIR: ".shops/atolye-bicak/next",
      STOREFRONT_TSCONFIG: ".shops/atolye-bicak/tsconfig.json",
    })
    // The shop's other secrets stay with its backend; none rides in the argv (`ps` shows it)
    expect(Object.values(env)).not.toContain(SHOP.JWT_SECRET)
    expect(storefrontProcess(layout, 9231).args.join(" ")).not.toContain(SHOP.STOREFRONT_IP_SECRET)
    // A shop without the secret: empty, never the main shop's from `.env.local`
    expect(storefrontEnv(layout, 9231, {}, {})["STOREFRONT_IP_SECRET"]).toBe("")
  })

  it("gives Next a tsconfig of the shop's own that already lists its output's types", () => {
    const layout = layoutOf("atolye-bicak", root)
    expect(JSON.parse(storefrontTsconfigText(layout))).toEqual({
      extends: "../../tsconfig.json",
      include: [
        ".shops/atolye-bicak/next/types/**/*.ts",
        ".shops/atolye-bicak/next/dev/types/**/*.ts",
      ],
    })
  })

  it("starts the panel and the storefront beside the shop and stops both, never its backend", async () => {
    const layout = layoutOf("atolye-bicak", root)
    for (const program of [layout.panelVite, layout.storefrontNext]) {
      await mkdir(dirname(program), { recursive: true })
      await writeFile(program, LISTENER)
    }
    await mkdir(layout.dir, { recursive: true })
    const port = await freePort()
    const storefront = storefrontProcess(layout, port)
    const panel = panelProcess(layout, port)

    await startCompanions(layout, port, SHOP)
    await waitListening(storefront.port)
    await waitListening(panel.port)
    expect(await ownedProcessPid(storefront)).not.toBeNull()
    expect(await ownedProcessPid(panel)).not.toBeNull()
    expect(await ownedPid(layout, port)).toBeNull()
    // Its tsconfig written before the start
    expect(await readFile(layout.storefrontTsconfig, "utf8")).toBe(storefrontTsconfigText(layout))
    // Started again: the running ones are kept, nothing is refused
    await expect(startCompanions(layout, port, SHOP)).resolves.toBeUndefined()

    await stopCompanions(layout, port)
    expect(await isPortFree(storefront.port)).toBe(true)
    expect(await isPortFree(panel.port)).toBe(true)
    await expect(readFile(layout.storefrontPidFile, "utf8")).rejects.toThrow()
  })

  it("leaves the start as it is when the storefront app is not installed", async () => {
    const layout = layoutOf("atolye-bicak", root)
    await mkdir(layout.dir, { recursive: true })
    await expect(startCompanions(layout, 9231, SHOP)).resolves.toBeUndefined()
    await expect(readFile(layout.storefrontPidFile, "utf8")).rejects.toThrow()
  })
})
