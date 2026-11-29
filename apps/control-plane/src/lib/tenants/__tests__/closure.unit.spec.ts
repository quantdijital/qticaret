import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { removeBackupDir } from "../../provisioning/local/backup-housekeeping"
import { ProvisioningError } from "../../provisioning/provisioner"
import {
  CLOSE_STARTS,
  RETENTION_YEARS,
  confirmsSlug,
  mustRetain,
  purgeProblem,
  reopenProblem,
  removalProblem,
  retainUntil,
} from "../closure"

const CLOSED = new Date("2026-11-29T10:00:00.000Z")
const quiet = { went_live: false, reported: false, had_orders: false }

describe("a shop's retention window (F16.11)", () => {
  it("keeps a shop that ever took an order for the law's years, one that never did not at all", () => {
    const sold = retainUntil(CLOSED, { went_live: true, reported: true, had_orders: true })
    expect(sold.toISOString()).toBe("2036-11-29T10:00:00.000Z")
    expect(RETENTION_YEARS).toBe(10)
    expect(retainUntil(CLOSED, { ...quiet, went_live: true, reported: true }).getTime()).toBe(
      CLOSED.getTime()
    )
    expect(retainUntil(CLOSED, quiet).getTime()).toBe(CLOSED.getTime())
  })

  it("treats a live shop whose reports say nothing as one that sold (unknown is kept)", () => {
    expect(mustRetain({ went_live: true, reported: false, had_orders: false })).toBe(true)
    expect(mustRetain({ went_live: false, reported: false, had_orders: false })).toBe(false)
  })

  it("takes the slug typed exactly, spaces around it forgiven", () => {
    expect(confirmsSlug("atolye-bicak", " atolye-bicak ")).toBe(true)
    expect(confirmsSlug("atolye-bicak", "Atolye-Bicak")).toBe(false)
    expect(confirmsSlug("atolye-bicak", "atolye")).toBe(false)
    expect(confirmsSlug("atolye-bicak", "")).toBe(false)
  })

  it("closes a shop that runs, or one left closing; never one being set up or closed", () => {
    expect([...CLOSE_STARTS].sort()).toEqual(["active", "closing", "restricted", "suspended"])
  })
})

describe("removing a setup, deleting a closed shop, opening it again (F16.11)", () => {
  it("removes only a shop being set up that never went live nor sold", () => {
    expect(removalProblem({ status: "provisioning" }, quiet)).toBeNull()
    expect(removalProblem({ status: "active" }, quiet)).toBe("cp.tenant_not_provisioning")
    expect(removalProblem({ status: "closed" }, quiet)).toBe("cp.tenant_not_provisioning")
    expect(removalProblem({ status: "provisioning" }, { ...quiet, went_live: true })).toBe(
      "cp.tenant_went_live"
    )
    expect(removalProblem({ status: "provisioning" }, { ...quiet, had_orders: true })).toBe(
      "cp.tenant_went_live"
    )
  })

  it("deletes only a closed shop past its window, once", () => {
    const before = new Date(CLOSED.getTime() - 1)
    const closed = { status: "closed" as const, retain_until: CLOSED, purged_at: null }
    expect(purgeProblem(closed, CLOSED)).toBeNull()
    expect(purgeProblem(closed, before)).toBe("cp.retention_window")
    expect(purgeProblem({ ...closed, retain_until: null }, CLOSED)).toBe("cp.retention_window")
    expect(purgeProblem({ ...closed, purged_at: CLOSED }, CLOSED)).toBe("cp.tenant_purged")
    expect(purgeProblem({ ...closed, status: "closing" }, CLOSED)).toBe("cp.tenant_not_closed")
    expect(purgeProblem({ ...closed, status: "active" }, CLOSED)).toBe("cp.tenant_not_closed")
  })

  it("opens again only a closed shop whose data is still here", () => {
    expect(reopenProblem({ status: "closed", purged_at: null })).toBeNull()
    expect(reopenProblem({ status: "closed", purged_at: CLOSED })).toBe("cp.reopen_needs_restore")
    expect(reopenProblem({ status: "closing", purged_at: null })).toBe("cp.tenant_not_closed")
  })
})

describe("a shop's backups removed (F16.11)", () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "qt-closure-"))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("removes the shop's folder under the backups' lock, refuses a link, waits for none", async () => {
    const root = join(dir, "backups")
    const out = join(root, "atolye-bicak")
    const other = join(root, "baska-dukkan")
    await mkdir(out, { recursive: true })
    await mkdir(other)
    await writeFile(join(out, "x.dump.age"), "x")
    await writeFile(join(other, "y.dump.age"), "y")
    const recipients = join(root, "recipients.txt")
    await removeBackupDir(out, recipients)
    expect(await readdir(root)).toEqual(["baska-dukkan"])
    // None there: nothing to do
    await removeBackupDir(out, recipients)

    await symlink(other, out)
    await expect(removeBackupDir(out, recipients)).rejects.toBeInstanceOf(ProvisioningError)
    expect(await readdir(other)).toEqual(["y.dump.age"])

    // A backup under way holds the lock
    await rm(out)
    await mkdir(out)
    await writeFile(join(root, ".lock"), String(process.ppid))
    await expect(removeBackupDir(out, recipients)).rejects.toMatchObject({
      code: "provisioning.backup_busy",
    })
  })
})
