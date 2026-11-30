import { createCertificateCache, createSeenMessages } from "../sns-cache"

const URL_A = "https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-a.pem"
const URL_B = "https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-b.pem"
const PEM = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n"

const answer = (status: number, text: string) => Promise.resolve(new Response(text, { status }))

describe("createSeenMessages (SNS replay within the hour)", () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 10, 30, 10, minutes))

  it("knows an applied id for the hour, then forgets it", () => {
    const seen = createSeenMessages()
    expect(seen.seen("m-1", at(0))).toBe(false)
    seen.remember("m-1", at(0))
    expect(seen.seen("m-1", at(59))).toBe(true)
    expect(seen.seen("m-2", at(1))).toBe(false)
    expect(seen.seen("m-1", at(61))).toBe(false)
  })

  it("keeps at most its bound, the oldest going first", () => {
    const seen = createSeenMessages({ max: 2 })
    seen.remember("m-1", at(0))
    seen.remember("m-2", at(1))
    seen.remember("m-3", at(2))
    expect(seen.seen("m-1", at(3))).toBe(false)
    expect(seen.seen("m-2", at(3))).toBe(true)
    expect(seen.seen("m-3", at(3))).toBe(true)
  })
})

describe("createCertificateCache (SNS signing certificates)", () => {
  it("fetches a certificate once", async () => {
    const fetch = jest.fn(() => answer(200, PEM))
    const certificate = createCertificateCache({ fetch })
    expect(await certificate(URL_A)).toBe(PEM)
    expect(await certificate(URL_A)).toBe(PEM)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("remembers a failed fetch for a while, then tries again", async () => {
    let clock = 0
    const fetch = jest.fn(() => answer(404, "no"))
    const certificate = createCertificateCache({ fetch, now: () => clock, failureTtlMs: 1000 })
    await expect(certificate(URL_A)).rejects.toThrow("unreadable")
    await expect(certificate(URL_A)).rejects.toThrow("cached")
    expect(fetch).toHaveBeenCalledTimes(1)
    clock = 1001
    fetch.mockImplementation(() => answer(200, PEM))
    expect(await certificate(URL_A)).toBe(PEM)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("remembers a network failure too, and refuses an address off AWS without fetching", async () => {
    const fetch = jest.fn(() => Promise.reject(new Error("ECONNRESET")))
    const certificate = createCertificateCache({ fetch, now: () => 0 })
    await expect(certificate(URL_A)).rejects.toThrow("ECONNRESET")
    await expect(certificate(URL_A)).rejects.toThrow("cached")
    await expect(certificate("https://evil.example/x.pem")).rejects.toThrow("refused")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("keeps at most its bound of certificates", async () => {
    const fetch = jest.fn(() => answer(200, PEM))
    const certificate = createCertificateCache({ fetch, max: 1 })
    await certificate(URL_A)
    await certificate(URL_B)
    await certificate(URL_A)
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})
