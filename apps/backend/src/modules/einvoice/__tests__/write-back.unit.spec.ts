import { ConflictError } from "../../../lib/errors"
import { INVOICE_PROVIDERS, WRITTEN_BACK_PROVIDERS } from "../models/invoice"
import { InvoiceRecordsService } from "../records"
import type { WrittenBack } from "../records"

/**
 * A write-back reaches only an invoice an outside program issues
 * (`WRITTEN_BACK_PROVIDERS`, adr/0034 §9, adr/0072 §2): a Paraşüt or test
 * provider's row is refused before anything is written (security review
 * D1-7, unverified point 2).
 */
const issued: WrittenBack = {
  number: "WEB2026000000001",
  uuid: null,
  document_type: "e_archive",
  issued_at: new Date("2026-11-28T10:00:00Z"),
}

function writeBack(provider: string) {
  const execute = jest
    .fn<Promise<unknown>, [string, unknown[]]>()
    .mockResolvedValueOnce([{ provider, kind: "sale", status: "pending", number: null }])
    .mockResolvedValue([])
  const result = InvoiceRecordsService.prototype.recordWriteBack.call(
    {} as InvoiceRecordsService,
    "inv_1",
    issued,
    { transactionManager: { execute } } as never
  )
  return { result, execute }
}

describe("recordWriteBack: only an outside program's invoice", () => {
  const refused = INVOICE_PROVIDERS.filter(
    (provider) => !(WRITTEN_BACK_PROVIDERS as readonly string[]).includes(provider)
  )

  it("refuses at least Paraşüt", () => {
    expect(refused).toContain("parasut")
  })

  it.each(refused)("refuses a %s invoice and writes nothing", async (provider) => {
    const { result, execute } = writeBack(provider)
    await expect(result).rejects.toThrow(ConflictError)
    await expect(result).rejects.toThrow("einvoice.not_external")
    expect(execute).toHaveBeenCalledTimes(1)
    expect(String(execute.mock.calls[0]?.[0])).toMatch(/^SELECT/)
  })

  it.each(WRITTEN_BACK_PROVIDERS)("writes a %s invoice back", async (provider) => {
    const { result, execute } = writeBack(provider)
    await expect(result).resolves.toEqual({ changed: true })
    expect(String(execute.mock.calls[1]?.[0])).toMatch(/UPDATE invoice/)
  })
})
