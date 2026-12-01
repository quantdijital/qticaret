import { appendFileSync } from "node:fs"
import { dockerShopOf } from "../docker/names"
import { ShopObjectStore, shopAccessKeyId, shopBuckets, shopS3User } from "../docker/object-store"
import { sha256Hex, signRequest } from "../docker/sigv4"

/**
 * Opt-in live proof of the shops' object-store isolation against a real
 * SeaweedFS 4.48 (docs/08 "Nesne deposunda mağazanın kendi anahtarı").
 * Skipped unless QT_LIVE_S3_ADMIN_URL and QT_LIVE_PHASE are set: CI and
 * normal runs never touch it. Driven by the owner's proof script
 * (`f16os-proof.sh`), which starts a throwaway store behind TLS, sets:
 *   QT_LIVE_S3_ADMIN_URL  https://<made-up admin key>:<made-up secret>@127.0.0.1:18443
 *   QT_LIVE_SHOP_SECRET   shop A's made-up secret (64 hex), also used by the backend's live spec
 *   QT_LIVE_PHASE         setup (A and B, isolation, IAM) | lifecycle (stop, start, remove)
 *   QT_LIVE_REPORT        a file to append one `PASS|FAIL  what  expected=.. observed=..` line per check
 *   NODE_EXTRA_CA_CERTS   the throwaway certificate
 */

const ADMIN = process.env["QT_LIVE_S3_ADMIN_URL"] ?? ""
const PHASE = process.env["QT_LIVE_PHASE"] ?? ""
const REPORT = process.env["QT_LIVE_REPORT"] ?? ""
const SECRET_A = process.env["QT_LIVE_SHOP_SECRET"] ?? ""
// B's secret is made up here: low-entropy hex, never a real key
const SECRET_B = "0b".repeat(32)

const A = dockerShopOf({ tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9TAA", shop_no: "900001" })
const B = dockerShopOf({ tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9TBB", shop_no: "900002" })
const OBJECT = "proof.txt"

const live = (phase: string) => (ADMIN !== "" && PHASE === phase ? describe : describe.skip)

function endpoint(): URL {
  return new URL(new URL(ADMIN).origin)
}

function adminKey(): { id: string; secret: string } {
  const url = new URL(ADMIN)
  return { id: decodeURIComponent(url.username), secret: decodeURIComponent(url.password) }
}

/** One request signed with the given key (or unsigned), answering its status. */
async function call(
  key: { id: string; secret: string } | null,
  method: string,
  path: string,
  body = "",
  service: "s3" | "iam" = "s3",
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  const url = new URL(path, endpoint())
  const signed = key
    ? signRequest({
        method,
        url,
        headers: { ...headers, "x-amz-content-sha256": sha256Hex(body) },
        body,
        service,
        region: "us-east-1",
        accessKeyId: key.id,
        secretAccessKey: key.secret,
        now: new Date(),
      })
    : headers
  const answer = await fetch(url, {
    method,
    headers: signed,
    ...(body === "" ? {} : { body }),
  })
  return { status: answer.status, body: await answer.text() }
}

const keyOf = (shop: typeof A, secret: string) => ({ id: shopAccessKeyId(shop), secret })
const okStatus = (status: number) => status >= 200 && status < 300

/** Records one check in the report and in jest. */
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

// Every check of a test is recorded; the test fails at its end if one did
const failures: string[] = []
afterEach(() => {
  expect(failures.splice(0)).toEqual([])
})

/** Polls a status until it is what is expected (the store applies changes at once, or nearly). */
async function settle(
  probe: () => Promise<number>,
  wanted: (status: number) => boolean
): Promise<number> {
  let status = await probe()
  for (let i = 0; i < 20 && !wanted(status); i++) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    status = await probe()
  }
  return status
}

const FORM = { "content-type": "application/x-www-form-urlencoded; charset=utf-8" }
const iamBody = (params: Record<string, string>) =>
  new URLSearchParams({ Version: "2010-05-08", ...params }).toString()

live("setup")("live: two shops on a real SeaweedFS 4.48 (setup, isolation, IAM)", () => {
  jest.setTimeout(120_000)
  const store = () => new ShopObjectStore(ADMIN)

  it("makes both shops' identities and buckets, twice (idempotent)", async () => {
    expect(SECRET_A).toMatch(/^[0-9a-f]{64}$/)
    for (const run of [1, 2]) {
      let observed = "ok"
      try {
        await store().ensure(A, SECRET_A, true)
        await store().ensure(B, SECRET_B, true)
      } catch (error) {
        observed = (error as { code?: string }).code ?? "error"
      }
      check(`ensure A and B (run ${String(run)})`, "ok", observed, observed === "ok")
    }
  })

  it("lets each shop write and read its own buckets", async () => {
    for (const [shop, secret] of [
      [A, SECRET_A],
      [B, SECRET_B],
    ] as const) {
      for (const bucket of Object.values(shopBuckets(shop))) {
        const put = await settle(
          async () =>
            (await call(keyOf(shop, secret), "PUT", `/${bucket}/${OBJECT}`, "proof")).status,
          okStatus
        )
        check(`${shopS3User(shop)} PUT own ${bucket}`, "2xx", String(put), okStatus(put))
        const get = (await call(keyOf(shop, secret), "GET", `/${bucket}/${OBJECT}`)).status
        check(`${shopS3User(shop)} GET own ${bucket}`, "2xx", String(get), okStatus(get))
        const list = (await call(keyOf(shop, secret), "GET", `/${bucket}?list-type=2`)).status
        check(`${shopS3User(shop)} LIST own ${bucket}`, "2xx", String(list), okStatus(list))
      }
    }
  })

  it("refuses every list, read and write of the other shop's buckets", async () => {
    for (const [shop, secret, other] of [
      [A, SECRET_A, B],
      [B, SECRET_B, A],
    ] as const) {
      for (const bucket of Object.values(shopBuckets(other))) {
        const who = `${shopS3User(shop)} on ${bucket}`
        const list = (await call(keyOf(shop, secret), "GET", `/${bucket}?list-type=2`)).status
        check(`${who} LIST`, "403", String(list), list === 403)
        const get = (await call(keyOf(shop, secret), "GET", `/${bucket}/${OBJECT}`)).status
        check(`${who} GET`, "403", String(get), get === 403)
        const put = (await call(keyOf(shop, secret), "PUT", `/${bucket}/intruder.txt`, "x")).status
        check(`${who} PUT`, "403", String(put), put === 403)
        const del = (await call(keyOf(shop, secret), "DELETE", `/${bucket}/${OBJECT}`)).status
        check(`${who} DELETE`, "403", String(del), del === 403)
      }
    }
    // The other shop's object is still there
    const kept = (await call(keyOf(B, SECRET_B), "GET", `/${shopBuckets(B).private}/${OBJECT}`))
      .status
    check("B's private object untouched", "2xx", String(kept), okStatus(kept))
  })

  it("refuses a shop's own key on the IAM API: no new key, no wider policy", async () => {
    const mint = await call(
      keyOf(A, SECRET_A),
      "POST",
      "/",
      iamBody({
        Action: "CreateAccessKey",
        AccessKeyId: "QTSSELFMADE1",
        SecretAccessKey: "0c".repeat(32),
      }),
      "iam",
      FORM
    )
    check(
      "A's key: CreateAccessKey for itself",
      "refused (not 2xx)",
      String(mint.status),
      !okStatus(mint.status)
    )
    const widen = await call(
      keyOf(A, SECRET_A),
      "POST",
      "/",
      iamBody({
        Action: "PutUserPolicy",
        UserName: shopS3User(A),
        PolicyName: "wider",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [{ Effect: "Allow", Action: "s3:*", Resource: "arn:aws:s3:::*" }],
        }),
      }),
      "iam",
      FORM
    )
    check(
      "A's key: PutUserPolicy s3:* on itself",
      "refused (not 2xx)",
      String(widen.status),
      !okStatus(widen.status)
    )
    const keys = await call(
      adminKey(),
      "POST",
      "/",
      iamBody({ Action: "ListAccessKeys", UserName: shopS3User(A) }),
      "iam",
      FORM
    )
    const ids = [...keys.body.matchAll(/<AccessKeyId>([^<]+)<\/AccessKeyId>/g)].map((m) => m[1])
    check(
      "A's keys after the attempts",
      "QTS900001 only",
      ids.join(",") || "none",
      ids.join(",") === "QTS900001"
    )
    const reach = (await call(keyOf(A, SECRET_A), "GET", `/${shopBuckets(B).public}/${OBJECT}`))
      .status
    check("A on B after the attempts", "403", String(reach), reach === 403)
  })
})

live("lifecycle")("live: stop, start and removal on a real SeaweedFS 4.48", () => {
  jest.setTimeout(120_000)
  const store = () => new ShopObjectStore(ADMIN)
  const ownGet = () =>
    call(keyOf(A, SECRET_A), "GET", `/${shopBuckets(A).private}/${OBJECT}`).then((a) => a.status)

  it("refuses a stopped shop's key and lets it in again on start", async () => {
    await store().disable(A)
    const stopped = await settle(ownGet, (status) => status === 403)
    check("A after stop (disable)", "403", String(stopped), stopped === 403)
    await store().ensure(A, SECRET_A, false)
    const started = await settle(ownGet, okStatus)
    check("A after start (ensure)", "2xx", String(started), okStatus(started))
  })

  it("removes the identity, its keys and both buckets", async () => {
    for (const [shop, secret] of [
      [B, SECRET_B],
      [A, SECRET_A],
    ] as const) {
      await store().remove(shop)
      const user = await call(
        adminKey(),
        "POST",
        "/",
        iamBody({ Action: "GetUser", UserName: shopS3User(shop) }),
        "iam",
        FORM
      )
      const gone = user.body.includes("NoSuchEntity")
      check(
        `${shopS3User(shop)} identity after remove`,
        "NoSuchEntity",
        gone ? "NoSuchEntity" : String(user.status),
        gone
      )
      for (const bucket of Object.values(shopBuckets(shop))) {
        const head = await settle(
          async () => (await call(adminKey(), "HEAD", `/${bucket}`)).status,
          (s) => s === 404
        )
        check(`${bucket} after remove (admin HEAD)`, "404", String(head), head === 404)
      }
      const key = (await call(keyOf(shop, secret), "GET", `/${shopBuckets(shop).public}/${OBJECT}`))
        .status
      check(`${shopS3User(shop)}'s key after remove`, "403", String(key), key === 403)
    }
    // Removing again is fine
    let again = "ok"
    try {
      await store().remove(A)
    } catch (error) {
      again = (error as { code?: string }).code ?? "error"
    }
    check("remove A again", "ok", again, again === "ok")
  })
})
