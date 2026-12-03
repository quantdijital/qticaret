import { issueOf } from "../report"

const item = (over: Partial<Parameters<typeof issueOf>[0]> = {}) => ({
  id: "mpimi_1",
  title: "Şef Bıçağı",
  status: "done",
  action: "create",
  error_code: null,
  reason_code: "no_match",
  warnings: [],
  ...over,
})

describe("product import issues", () => {
  it("names a failed item with its error code", () => {
    expect(issueOf(item({ status: "failed", error_code: "plan_limit" }))).toEqual({
      subject_type: "import",
      subject_id: "mpimi_1",
      trigger: "import_failed",
      issue: {
        code: "import_failed",
        transient: false,
        remoteCode: "plan_limit",
        text: "Şef Bıçağı",
        severity: "error",
      },
    })
  })

  it("names a conflict still waiting for the shop", () => {
    expect(
      issueOf(item({ status: "pending", action: null, reason_code: "cross_product" }))?.issue
    ).toMatchObject({ code: "import_conflict", remoteCode: "cross_product", severity: "warning" })
  })

  it("names a product made without its pictures", () => {
    expect(issueOf(item({ warnings: ["image_failed"] }))?.issue.code).toBe("import_image_failed")
  })

  it("has nothing to say of an item made whole, skipped or chosen and waiting", () => {
    expect(issueOf(item())).toBeNull()
    expect(issueOf(item({ status: "skipped", action: "skip" }))).toBeNull()
    expect(issueOf(item({ status: "pending", action: "link" }))).toBeNull()
  })

  it("cuts a long title", () => {
    const long = "x".repeat(400)
    expect(issueOf(item({ status: "failed", title: long }))?.issue.text).toHaveLength(200)
  })
})
