import controlPlaneStaffDirectoryJob, {
  DIRECTORY_EVERY_MS,
  config,
  directoryDue,
} from "../control-plane-staff-directory"

describe("the staff directory's rhythm (adr/0094 Ek 2026-12-11 §5)", () => {
  it("reports on the first run after boot, then hourly", () => {
    const start = Date.UTC(2026, 11, 11, 9, 0, 0)
    expect(directoryDue(null, start)).toBe(true)
    expect(directoryDue(start, start + 60_000)).toBe(false)
    expect(directoryDue(start, start + DIRECTORY_EVERY_MS - 60_000)).toBe(false)
    expect(directoryDue(start, start + DIRECTORY_EVERY_MS - 20_000)).toBe(true)
  })

  it("is a scheduled job that does nothing unmanaged (no control-plane keys)", async () => {
    expect(config).toMatchObject({ name: "control-plane-staff-directory" })
    const saved = process.env["CONTROL_PLANE_PUBLIC_KEYS"]
    Reflect.deleteProperty(process.env, "CONTROL_PLANE_PUBLIC_KEYS")
    const resolve = jest.fn()
    try {
      await controlPlaneStaffDirectoryJob({ resolve } as never)
    } finally {
      if (saved !== undefined) {
        process.env["CONTROL_PLANE_PUBLIC_KEYS"] = saved
      }
    }
    expect(resolve).not.toHaveBeenCalled()
  })
})
