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
  it("keeps a shop that ever took an order for the law's years", () => {
    const sold = retainUntil(CLOSED, {
      went_live: true,
      reported: true,
      had_orders: true,
      orders: 4,
    })
    expect(sold.toISOString()).toBe("2036-11-29T10:00:00.000Z")
    expect(RETENTION_YEARS).toBe(10)
  })

  it("lets the data go at once only on the shop's own count of 0, never live, no order reported", () => {
    expect(retainUntil(CLOSED, { ...quiet, orders: 0 }).getTime()).toBe(CLOSED.getTime())
    // Review M1: unknown, not asked, live or reported: kept
    expect(mustRetain({ ...quiet, orders: null })).toBe(true)
    expect(mustRetain(quiet)).toBe(true)
    expect(mustRetain({ ...quiet, orders: 0, went_live: true })).toBe(true)
    expect(mustRetain({ ...quiet, orders: 0, had_orders: true })).toBe(true)
    expect(mustRetain({ ...quiet, orders: 2 })).toBe(true)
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
    // Review M2: the shop's own count, once asked: any order or an unknown answer refuses
    expect(removalProblem({ status: "provisioning" }, { ...quiet, orders: 0 })).toBeNull()
    expect(removalProblem({ status: "provisioning" }, { ...quiet, orders: 1 })).toBe(
      "cp.tenant_has_orders"
    )
    expect(removalProblem({ status: "provisioning" }, { ...quiet, orders: null })).toBe(
      "cp.order_count_unknown"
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

  it("removes only this shop's folder, directly in the backups' folder, under the lock", async () => {
    const root = join(dir, "backups")
    const out = join(root, "atolye-bicak")
    const other = join(root, "baska-dukkan")
    const owner = { tenantId: "ten_a", database: "qt_tenant_atolye_bicak" }
    await mkdir(out, { recursive: true })
    await mkdir(other)
    await writeFile(join(out, ".tenant"), "ten_a")
    await writeFile(join(out, "qt_tenant_atolye_bicak-1.dump.age"), "x")
    await writeFile(join(other, "y.dump.age"), "y")
    const recipients = join(root, "recipients.txt")
    await removeBackupDir(out, recipients, owner)
    expect(await readdir(root)).toEqual(["baska-dukkan"])
    // None there: nothing to do
    await removeBackupDir(out, recipients, owner)

    // A link, another shop's marker, a stranger's file without a marker: refused
    await symlink(other, out)
    await expect(removeBackupDir(out, recipients, owner)).rejects.toBeInstanceOf(ProvisioningError)
    await rm(out)
    await mkdir(out)
    await writeFile(join(out, ".tenant"), "ten_b")
    await expect(removeBackupDir(out, recipients, owner)).rejects.toMatchObject({
      code: "provisioning.foreign_shop",
    })
    await rm(join(out, ".tenant"))
    await writeFile(join(out, "y.dump.age"), "y")
    await expect(removeBackupDir(out, recipients, owner)).rejects.toMatchObject({
      code: "provisioning.foreign_shop",
    })
    expect(await readdir(other)).toEqual(["y.dump.age"])
    // Not directly in the backups' folder
    const deeper = join(other, "nested")
    await mkdir(deeper)
    await expect(removeBackupDir(deeper, recipients, owner)).rejects.toMatchObject({
      code: "provisioning.foreign_shop",
    })

    // A backup under way holds the lock
    await rm(join(out, "y.dump.age"))
    await writeFile(join(root, ".lock"), String(process.ppid))
    await expect(removeBackupDir(out, recipients, owner)).rejects.toMatchObject({
      code: "provisioning.backup_busy",
    })
  })
})
