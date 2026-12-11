import { logger } from "../../../lib/logging"
import { forgetPushDevicesOnSecurityChange, forgetStalePushDevices } from "../retention"

function containerWith(service: Record<string, jest.Mock>) {
  return { resolve: jest.fn(() => service) }
}

afterEach(() => {
  jest.restoreAllMocks()
})

describe("forgetPushDevicesOnSecurityChange (security review B2)", () => {
  it("deletes every device of the member", async () => {
    const service = {
      listStaffPushDevices: jest.fn(() => Promise.resolve([{ id: "dev_1" }, { id: "dev_2" }])),
      deleteStaffPushDevices: jest.fn(() => Promise.resolve()),
    }
    await forgetPushDevicesOnSecurityChange(containerWith(service), "user_1")
    expect(service.listStaffPushDevices).toHaveBeenCalledWith(
      { user_id: "user_1" },
      expect.objectContaining({ select: ["id"] })
    )
    expect(service.deleteStaffPushDevices).toHaveBeenCalledWith(["dev_1", "dev_2"])
  })

  it("logs a failure and never throws: the change itself has been made", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined)
    const service = {
      listStaffPushDevices: jest.fn(() => Promise.reject(new Error("db down"))),
      deleteStaffPushDevices: jest.fn(),
    }
    await expect(
      forgetPushDevicesOnSecurityChange(containerWith(service), "user_1")
    ).resolves.toBeUndefined()
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ event: "staff_push.forget_failed" })
    expect(service.deleteStaffPushDevices).not.toHaveBeenCalled()
  })
})

describe("forgetStalePushDevices (security review B2)", () => {
  it("counts the 90 days from the registration, never from a push reaching the device", async () => {
    const service = {
      listStaffPushDevices: jest.fn(() => Promise.resolve([{ id: "dev_old" }])),
      deleteStaffPushDevices: jest.fn(() => Promise.resolve()),
    }
    const now = new Date("2026-12-11T00:00:00.000Z")
    await expect(forgetStalePushDevices(containerWith(service), now)).resolves.toBe(1)
    const [filter] = service.listStaffPushDevices.mock.calls[0] as unknown as [
      Record<string, { $lt: Date }>,
    ]
    expect(Object.keys(filter)).toEqual(["registered_at"])
    expect(filter["registered_at"]?.$lt.toISOString()).toBe("2026-09-12T00:00:00.000Z")
    expect(service.deleteStaffPushDevices).toHaveBeenCalledWith(["dev_old"])
  })
})
