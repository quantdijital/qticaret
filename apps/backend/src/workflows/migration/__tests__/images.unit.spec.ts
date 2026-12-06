import type { SourceProduct } from "../../../lib/migration/types"

// The fetch fails for a reason no ImageRefused names (storage, the media library)
jest.mock("../../../lib/migration/image-fetch", () => {
  const actual: object = jest.requireActual("../../../lib/migration/image-fetch")
  return {
    ...actual,
    downloadImage: jest.fn(() =>
      Promise.reject(new Error("Media asset with url: x, already exists."))
    ),
  }
})

jest.mock("../../../lib/logging", () => {
  const actual: { logger: object } = jest.requireActual("../../../lib/logging")
  return { ...actual, logger: { ...actual.logger, warn: jest.fn(), error: jest.fn() } }
})

import { PlanLimitError } from "../../../lib/errors"
import { logger } from "../../../lib/logging"
import { ImageRefused } from "../../../lib/migration/image-fetch"
import { MIGRATION_MODULE } from "../../../modules/migration"
import { withinStorage } from "../image-failures"
import { migrateImages } from "../images"

const logged = logger as unknown as { warn: jest.Mock; error: jest.Mock }

beforeEach(() => {
  logged.warn.mockClear()
  logged.error.mockClear()
})

describe("the products' pictures in a migration", () => {
  const secretAddress = "https://user:pass@eski.example.com/b/kutu.webp?token=abc#x"

  const run = async () => {
    const remembered: { source_key: string; status: string; error_code?: string }[] = []
    const migration = {
      targetsOf: jest.fn((_source: string, kind: string) =>
        Promise.resolve(
          kind === "product"
            ? new Map([["p1", { status: "done", target_id: "prod_1" }]])
            : new Map()
        )
      ),
      remember: jest.fn((_source: string, _kind: string, items: typeof remembered) => {
        remembered.push(...items)
        return Promise.resolve()
      }),
    }
    const query = {
      graph: jest.fn(() =>
        Promise.resolve({ data: [{ title: "Kutu", thumbnail: null, images: [] }] })
      ),
    }
    const container = {
      resolve: (key: string) => (key === MIGRATION_MODULE ? migration : query),
    }
    const product = {
      source_key: "p1",
      images: ["https://eski.example.com/a/kutu.webp", secretAddress],
    } as unknown as SourceProduct
    const result = await migrateImages(
      container as never,
      "wordpress:eski.example.com",
      [product],
      true,
      () => Promise.resolve(),
      // Named here: the default reads the shop's env, which a unit test has not
      "http://127.0.0.1:4100"
    )
    return { ...result, remembered }
  }

  it("names a picture that failed on our side in the report as such, and goes on", async () => {
    const { counts, problems, remembered } = await run()

    expect(counts).toMatchObject({ read: 2, created: 0, skipped: 2 })
    expect(problems.map((problem) => problem.key)).toEqual([
      "migration.image_store_failed",
      "migration.image_store_failed",
    ])
    // Skipped, so a run again tries them
    expect(remembered.map((item) => item.status)).toEqual(["skipped", "skipped"])
    // An error by its record, never its address
    expect(logged.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: "migration.product_image_failed", record: "p1" })
    )
    expect(JSON.stringify(logged.error.mock.calls)).not.toContain("eski.example.com")
  })

  it("keeps an address' credentials and query out of the report, not out of the remembered key", async () => {
    const { problems, remembered } = await run()

    expect(problems.map((problem) => problem.source_key)).toEqual([
      "p1 https://eski.example.com/a/kutu.webp",
      "p1 https://eski.example.com/b/kutu.webp",
    ])
    // The key a later run compares stays whole: it finds what this run stored
    expect(remembered.map((item) => item.source_key)).toContain(`p1 ${secretAddress}`)
  })
})

describe("a stored picture's clean-up", () => {
  it("throws the picture's own error when the clean-up fails too, and logs the clean-up", async () => {
    const own = new Error("library refused")
    const undo = jest.fn(() => Promise.reject(new Error("storage down")))

    await expect(withinStorage(() => Promise.reject(own), undo)).rejects.toBe(own)
    expect(undo).toHaveBeenCalledTimes(1)
    expect(logged.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "migration.image_cleanup_failed" })
    )
  })

  it("keeps a plan refusal as the picture's own when the clean-up fails", async () => {
    const undo = () => Promise.reject(new Error("storage down"))
    const refusal = withinStorage(
      () => Promise.reject(new PlanLimitError("storage_mb", 10, 10)),
      undo
    )

    await expect(refusal).rejects.toBeInstanceOf(ImageRefused)
    await expect(refusal).rejects.toMatchObject({ key: "migration.image_plan_limit" })
  })
})
