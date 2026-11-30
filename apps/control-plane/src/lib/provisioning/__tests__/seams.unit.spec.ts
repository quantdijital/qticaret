import { readFileSync, readdirSync } from "node:fs"
import { createServer } from "node:net"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { tenantApiUrlProblem } from "../../fleet/push-target"
import { FakeProvisioner } from "../fake-provisioner"
import { LocalProvisioner } from "../local/local-provisioner"

/**
 * What the setup's workflow asks of a provisioner instead of assuming this
 * machine (F16.4): whether a port may be given, and where the shop's
 * backend answers. The workflow never reaches into `local/` itself.
 */

const target = { tenant_id: "ten_01ABC", slug: "atolye-bicak", port: 9231, public_keys: "k1,k2" }

const local = new LocalProvisioner({
  nodeEnv: "development",
  adminUrl: "postgres://postgres:pw@localhost:55432/postgres",
  redisUrl: null,
  mailpitUrl: null,
  controlPlaneUrl: "http://localhost:9100",
  root: "/repo",
})
const fake = new FakeProvisioner("test")

describe("the provisioner's seams (F16.4)", () => {
  it.each([
    ["local", local],
    ["fake", fake],
  ])("%s: the shop's backend on this machine's port, a target the push policy allows", (_, p) => {
    const url = p.apiBaseUrl(target)
    expect(url).toBe("http://localhost:9231")
    expect(tenantApiUrlProblem(url, { NODE_ENV: "development" })).toBeNull()
    // Once deployed this machine is never a target
    expect(tenantApiUrlProblem(url, { NODE_ENV: "production" })).toBe("target_not_allowed")
  })

  it.each([
    ["local", local],
    ["fake", fake],
  ])("%s: a port something here listens on is not usable", async (_, p) => {
    const server = createServer()
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address() as AddressInfo
    try {
      expect(await p.portUsable(port)).toBe(false)
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
    expect(await p.portUsable(port)).toBe(true)
  })

  it("keeps the setup's workflow off the local provisioner's files", () => {
    const dir = join(__dirname, "../../../workflows/provisioning")
    const reaching = readdirSync(dir)
      .filter((name) => name.endsWith(".ts"))
      .filter((name) => readFileSync(join(dir, name), "utf8").includes("provisioning/local/"))
    expect(reaching).toEqual([])
  })
})
