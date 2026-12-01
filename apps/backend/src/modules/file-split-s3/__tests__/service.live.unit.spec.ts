import { appendFileSync } from "node:fs"
import type { Logger } from "@medusajs/framework/types"
import { s3FileProvider } from "../../../lib/file-storage"
import SplitS3FileService from "../service"
import type { SplitS3Options } from "../service"

/**
 * Opt-in live proof of the split provider against a real SeaweedFS 4.48
 * with a shop's own key (docs/08). Skipped unless QT_LIVE_S3_ENDPOINT is
 * set: CI and normal runs never touch it. No database, no Medusa app:
 * only the provider class and Medusa's S3 class inside it. Driven by the
 * owner's proof script (`f16os-proof.sh`) after the control plane's live
 * spec made shop QT_LIVE_SHOP_NO's identity and buckets:
 *   QT_LIVE_S3_ENDPOINT  https://127.0.0.1:18443
 *   QT_LIVE_SHOP_NO      the shop's number (its key QTS<no>, buckets qt-s<no>-public/-private)
 *   QT_LIVE_SHOP_SECRET  its made-up secret
 *   QT_LIVE_REPORT       a file to append one `PASS|FAIL  what  expected=.. observed=..` line per check
 *   NODE_EXTRA_CA_CERTS  the throwaway certificate
 */

const ENDPOINT = process.env["QT_LIVE_S3_ENDPOINT"] ?? ""
const SHOP_NO = process.env["QT_LIVE_SHOP_NO"] ?? ""
const SECRET = process.env["QT_LIVE_SHOP_SECRET"] ?? ""
const REPORT = process.env["QT_LIVE_REPORT"] ?? ""

const failures: string[] = []
function check(what: string, expected: string, observed: string, ok: boolean): void {
  if (REPORT) {
    appendFileSync(
      REPORT,
      `${ok ? "PASS" : "FAIL"}  ${what}  expected=${expected} observed=${observed}\n`
    )
  }
  if (!ok) {
    failures.push(what)
  }
}
afterEach(() => {
  expect(failures.splice(0)).toEqual([])
})

const quiet = {
  info: () => undefined,
  warn: () => undefined,
  debug: () => undefined,
  error: () => undefined,
} as unknown as Logger

const statusOf = async (url: string): Promise<number> => (await fetch(url)).status
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

;(ENDPOINT ? describe : describe.skip)("live: split provider on a real SeaweedFS 4.48", () => {
  jest.setTimeout(120_000)
  const publicBucket = `qt-s${SHOP_NO}-public`
  const privateBucket = `qt-s${SHOP_NO}-private`

  function provider(linkSeconds: number): SplitS3FileService {
    const { options } = s3FileProvider({
      endpoint: ENDPOINT,
      region: "us-east-1",
      bucket: publicBucket,
      fileUrl: `${ENDPOINT}/${publicBucket}`,
      accessKeyId: `QTS${SHOP_NO}`,
      secretAccessKey: SECRET,
      privateBucket,
    })
    const split = options as Required<SplitS3Options>
    return new SplitS3FileService(
      { logger: quiet },
      {
        public: split.public,
        private: { ...split.private, download_file_duration: linkSeconds },
      }
    )
  }

  it("writes a public file anyone can read and a private one nobody can without a link", async () => {
    const files = provider(3)
    const content = Buffer.from("live proof").toString("base64")

    let pub: { url: string; key: string } | null = null
    try {
      pub = await files.upload({
        filename: "kupa.txt",
        mimeType: "text/plain",
        content,
        access: "public",
      })
    } catch (error) {
      check("public upload", "ok", (error as Error).name, false)
    }
    let priv: { url: string; key: string } | null = null
    try {
      priv = await files.upload({
        filename: "fatura.txt",
        mimeType: "text/plain",
        content,
        access: "private",
      })
    } catch (error) {
      check("private upload", "ok", (error as Error).name, false)
    }
    if (!pub || !priv) {
      return
    }
    check("public key has no prefix", "no qt-private/", pub.key, !pub.key.startsWith("qt-private/"))
    check("private key prefix", "qt-private/…", priv.key, priv.key.startsWith("qt-private/"))

    const anonPublic = await statusOf(pub.url)
    check("anonymous GET of the public upload", "200", String(anonPublic), anonPublic === 200)
    const anonPrivate = await statusOf(`${ENDPOINT}/${privateBucket}/${priv.key}`)
    check("anonymous GET of the private upload", "403", String(anonPrivate), anonPrivate === 403)
    const inPublic = await statusOf(`${ENDPOINT}/${publicBucket}/${priv.key}`)
    check(
      "private upload not in the public bucket",
      "403 or 404",
      String(inPublic),
      inPublic === 403 || inPublic === 404
    )

    const back = (await files.getAsBuffer({ fileKey: priv.key })).toString()
    check("private file read back with the shop's key", "live proof", back, back === "live proof")

    const link = await files.getPresignedDownloadUrl({ fileKey: priv.key })
    const linked = await fetch(link)
    const linkedBody = await linked.text()
    check(
      "presigned link to the private file",
      "200 + body",
      `${String(linked.status)} ${linkedBody}`,
      linked.status === 200 && linkedBody === "live proof"
    )
    const tampered = link.replace(
      /(X-Amz-Signature=[0-9a-f]*)([0-9a-f])/,
      (_m, head: string, last: string) => `${head}${last === "0" ? "1" : "0"}`
    )
    const tamperedStatus = await statusOf(tampered)
    check(
      "presigned link with a tampered signature",
      "403",
      String(tamperedStatus),
      tamperedStatus === 403
    )
    await sleep(5000)
    const expired = await statusOf(link)
    check("presigned link after it expired (3 s)", "403", String(expired), expired === 403)

    await files.delete([{ fileKey: pub.key }, { fileKey: priv.key }])
    const goneLink = await fetch(await provider(60).getPresignedDownloadUrl({ fileKey: priv.key }))
    check("private file after delete", "404", String(goneLink.status), goneLink.status === 404)
    const gonePublic = await statusOf(pub.url)
    check(
      "public file after delete",
      "403 or 404",
      String(gonePublic),
      gonePublic === 403 || gonePublic === 404
    )
  })
})
