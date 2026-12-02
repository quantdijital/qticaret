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

const A = dockerShopOf({
  tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9TAA",
  shop_no: "900001",
  slug: "atolye",
})
const C = dockerShopOf({
  tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9TCC",
  shop_no: "900003",
  slug: "atolye",
})
const B = dockerShopOf({
  tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9TBB",
  shop_no: "900002",
  slug: "atolye",
})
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

// A key A's own key makes for itself (SeaweedFS self-service); made-up, low-entropy secret
const MINTED = { id: "QTSSELFMADE1", secret: "0c".repeat(32) }
async function mint(id: string): Promise<number> {
  const answer = await call(
    keyOf(A, SECRET_A),
    "POST",
    "/",
    iamBody({ Action: "CreateAccessKey", AccessKeyId: id, SecretAccessKey: MINTED.secret }),
    "iam",
    FORM
  )
  return answer.status
}
async function keysOfA(): Promise<string[]> {
  const answer = await call(
    adminKey(),
    "POST",
    "/",
    iamBody({ Action: "ListAccessKeys", UserName: shopS3User(A) }),
    "iam",
    FORM
  )
  return [...answer.body.matchAll(/<AccessKeyId>([^<]+)<\/AccessKeyId>/g)]
    .map((m) => m[1] ?? "")
    .sort()
}
const mintedGet = () =>
  call(MINTED, "GET", `/${shopBuckets(A).private}/${OBJECT}`).then((answer) => answer.status)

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
        if (bucket.endsWith("-public")) {
          // The public bucket's policy lets anyone GET an object (Principal "*"): the other
          // shop's signed GET is what any visitor gets, never more (LIST, PUT, DELETE: 403)
          const anonymous = (await call(null, "GET", `/${bucket}/${OBJECT}`)).status
          check(
            `${who} GET (public object, as anyone)`,
            "200 = anonymous",
            `${String(get)} anon=${String(anonymous)}`,
            get === 200 && anonymous === 200
          )
        } else {
          check(`${who} GET`, "403", String(get), get === 403)
        }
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
    // Sub-resources of the other shop's public object: nothing beyond a plain GET
    const pub = `/${shopBuckets(B).public}/${OBJECT}`
    for (const [method, query] of [
      ["GET", "acl"],
      ["GET", "tagging"],
      ["GET", "attributes"],
      ["PUT", "tagging"],
      ["PUT", "acl"],
    ] as const) {
      const status = (await call(keyOf(A, SECRET_A), method, `${pub}?${query}`)).status
      check(
        `A on B's public object: ${method} ?${query}`,
        "refused (not 2xx)",
        String(status),
        !okStatus(status)
      )
    }
  })

  it("lets a shop's key mint itself a key (SeaweedFS self-service), never widen its policy, and the next ensure removes the minted key", async () => {
    // SeaweedFS 4.48 treats CreateAccessKey on oneself as self-service, no grant needed
    // (live proof 2026-12-01); in production nginx keeps shops off the IAM API
    const minted = await mint("QTSSELFMADE1")
    check(
      "A's key: CreateAccessKey for itself (SeaweedFS self-service)",
      "2xx",
      String(minted),
      okStatus(minted)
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
    check(
      "A's keys after minting",
      "QTS900001,QTSSELFMADE1",
      (await keysOfA()).join(","),
      (await keysOfA()).join(",") === "QTS900001,QTSSELFMADE1"
    )
    // The minted key has the identity's policy, nothing more
    const ownWithMinted = (await call(MINTED, "GET", `/${shopBuckets(A).private}/${OBJECT}`)).status
    check(
      "minted key: GET A's own private object",
      "2xx",
      String(ownWithMinted),
      okStatus(ownWithMinted)
    )
    for (const [what, key] of [
      ["A's key", keyOf(A, SECRET_A)],
      ["minted key", MINTED],
    ] as const) {
      const reach = (await call(key, "GET", `/${shopBuckets(B).private}/${OBJECT}`)).status
      check(`${what}: GET B's private object`, "403", String(reach), reach === 403)
      const list = (await call(key, "GET", `/${shopBuckets(B).public}?list-type=2`)).status
      check(`${what}: LIST B's public bucket`, "403", String(list), list === 403)
    }
    // A start or command (ensure without renew) removes it; A's own key keeps working
    await new ShopObjectStore(ADMIN).ensure(A, SECRET_A, false)
    check(
      "A's keys after the next ensure",
      "QTS900001",
      (await keysOfA()).join(","),
      (await keysOfA()).join(",") === "QTS900001"
    )
    const refused = await settle(mintedGet, (status) => status === 403)
    check("minted key after the next ensure", "403", String(refused), refused === 403)
    const own = (await call(keyOf(A, SECRET_A), "GET", `/${shopBuckets(A).private}/${OBJECT}`))
      .status
    check("A's own key after the next ensure", "2xx", String(own), okStatus(own))
    // The setup's rewrite leaves exactly one key too
    await mint("QTSSELFMADE1")
    await new ShopObjectStore(ADMIN).ensure(A, SECRET_A, true)
    check(
      "A's keys after a setup rewrite",
      "QTS900001",
      (await keysOfA()).join(","),
      (await keysOfA()).join(",") === "QTS900001"
    )
    // Key ids are unique: A cannot take an existing shop's id
    const taken = await mint("QTS900002")
    check("A mints B's key id QTS900002", "refused (not 2xx)", String(taken), !okStatus(taken))
    // A future shop's id A made for itself is taken back when that shop is set up
    const claimed = await mint("QTS900003")
    check("A mints a future shop's key id QTS900003", "2xx", String(claimed), okStatus(claimed))
    let setupC = "ok"
    try {
      await new ShopObjectStore(ADMIN).ensure(C, "0d".repeat(32), true)
    } catch (error) {
      setupC = (error as { code?: string }).code ?? "error"
    }
    check("setup of shop C despite A's claim on its key id", "ok", setupC, setupC === "ok")
    const cPut = (
      await call(
        { id: "QTS900003", secret: "0d".repeat(32) },
        "PUT",
        `/${shopBuckets(C).private}/${OBJECT}`,
        "c"
      )
    ).status
    check("C's own key works", "2xx", String(cPut), okStatus(cPut))
    const keysAfterC = (await keysOfA()).join(",")
    check("A's keys after C's setup", "QTS900001", keysAfterC, keysAfterC === "QTS900001")
    await new ShopObjectStore(ADMIN).remove(C)
  })
})

live("lifecycle")("live: stop, start and removal on a real SeaweedFS 4.48", () => {
  jest.setTimeout(120_000)
  const store = () => new ShopObjectStore(ADMIN)
  const ownGet = () =>
    call(keyOf(A, SECRET_A), "GET", `/${shopBuckets(A).private}/${OBJECT}`).then((a) => a.status)

  it("refuses a stopped shop's keys, a minted one included, and lets only its own in on start", async () => {
    await mint("QTSSELFMADE1")
    const mintedBefore = await settle(mintedGet, okStatus)
    check("minted key before stop", "2xx", String(mintedBefore), okStatus(mintedBefore))
    await store().disable(A)
    const stopped = await settle(ownGet, (status) => status === 403)
    check("A after stop (disable)", "403", String(stopped), stopped === 403)
    const mintedStopped = await settle(mintedGet, (status) => status === 403)
    check("minted key after stop", "403", String(mintedStopped), mintedStopped === 403)
    await store().ensure(A, SECRET_A, false)
    const started = await settle(ownGet, okStatus)
    check("A after start (ensure)", "2xx", String(started), okStatus(started))
    const mintedStarted = await settle(mintedGet, (status) => status === 403)
    check("minted key after start (removed)", "403", String(mintedStarted), mintedStarted === 403)
    check(
      "A's keys after start",
      "QTS900001",
      (await keysOfA()).join(","),
      (await keysOfA()).join(",") === "QTS900001"
    )
    // One more for the removal below
    await mint("QTSSELFMADE1")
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
    // The key A minted for itself went with the identity
    const mintedGone = (await call(MINTED, "GET", `/${shopBuckets(A).private}/${OBJECT}`)).status
    check("minted key after remove", "403", String(mintedGone), mintedGone === 403)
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
