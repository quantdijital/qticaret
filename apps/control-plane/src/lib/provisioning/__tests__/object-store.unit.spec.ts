import { dockerShopOf } from "../docker/names"
import {
  ShopObjectStore,
  errorCodeOf,
  publicReadPolicy,
  s3AdminUrlProblem,
  shopAccessKeyId,
  shopBuckets,
  shopS3User,
  shopUserPolicy,
} from "../docker/object-store"
import type { ObjectStoreHttp } from "../docker/object-store"
import { shopObjectStoreEnv } from "../docker/shop-env"
import { signRequest, signingKey } from "../docker/sigv4"

const A = dockerShopOf({
  tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0V",
  shop_no: "482913",
  slug: "atolye",
})
const SECRET = "b".repeat(64)
// Obviously fake: the control plane's admin key and secret as the URL's user and password
const ADMIN = "https://FAKEADMINKEY:fake-admin-secret@files.quantticaret.com"

interface Call {
  method: string
  path: string
  action: string | null
  form: URLSearchParams
  body: string
  authorization: string
}

/**
 * A stand-in object store: records each call, answers from `answer` (200
 * empty otherwise); the identity's keys are kept as Create/DeleteAccessKey
 * change them, and ListAccessKeys lists them.
 */
function fakeStore(
  answer: (call: Call) => { status: number; body: string } | undefined = () => undefined,
  initialKeys: string[] = []
) {
  const keys = new Set(initialKeys)
  const calls: Call[] = []
  const http: ObjectStoreHttp = ({ method, url, headers, body }) => {
    const form = new URLSearchParams(body)
    const call = {
      method,
      path: `${url.pathname}${url.search}`,
      action: url.pathname === "/" ? form.get("Action") : null,
      form,
      body,
      authorization: headers["authorization"] ?? "",
    }
    calls.push(call)
    const given = answer(call)
    if (given) {
      return Promise.resolve(given)
    }
    const id = form.get("AccessKeyId") ?? ""
    if (call.action === "CreateAccessKey") {
      keys.add(id)
    } else if (call.action === "DeleteAccessKey") {
      keys.delete(id)
    } else if (call.action === "ListAccessKeys") {
      const body = [...keys].map((key) => `<AccessKeyId>${key}</AccessKeyId>`).join("")
      return Promise.resolve({ status: 200, body })
    }
    return Promise.resolve({ status: 200, body: "" })
  }
  return {
    calls,
    http,
    keys,
    steps: () => calls.map((c) => c.action ?? `${c.method} ${c.path}`),
  }
}

const xmlError = (status: number, code: string) => ({
  status,
  body: `<ErrorResponse><Error><Code>${code}</Code><Message>x</Message></Error></ErrorResponse>`,
})

const codeOf = async (work: () => Promise<unknown>) =>
  work().then(
    () => null,
    (error: unknown) => (error as { code?: string }).code
  )

describe("SigV4 for the object store's admin calls", () => {
  // AWS's documented IAM example (Signature Version 4, "GET ?Action=ListUsers"): its
  // published example credentials, which open nothing
  const example = {
    keyId: "AKIDEXAMPLE",
    secret: ["wJalrXUtnFEMI", "K7MDENG+bPxRfiCYEXAMPLEKEY"].join("/"),
  }

  it("derives the documented signing key and signature", () => {
    expect(signingKey(example.secret, "20150830", "us-east-1", "iam").toString("hex")).toBe(
      "c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9"
    )
    const headers = signRequest({
      method: "GET",
      url: new URL("https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08"),
      headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
      body: "",
      service: "iam",
      region: "us-east-1",
      accessKeyId: example.keyId,
      secretAccessKey: example.secret,
      now: new Date("2015-08-30T12:36:00Z"),
    })
    expect(headers["authorization"]).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, " +
        "SignedHeaders=content-type;host;x-amz-date, " +
        "Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7"
    )
    expect(headers["x-amz-date"]).toBe("20150830T123600Z")
  })
})

describe("a Docker shop's identity and buckets on the object store (F16)", () => {
  it("names everything by the shop's number", () => {
    expect(shopS3User(A)).toBe("qt-s482913")
    expect(shopAccessKeyId(A)).toBe("QTS482913")
    expect(shopBuckets(A)).toEqual({ public: "qt-s482913-public", private: "qt-s482913-private" })
    expect(shopObjectStoreEnv(A, "quantticaret.com", SECRET)).toEqual({
      S3_ACCESS_KEY_ID: "QTS482913",
      S3_SECRET_ACCESS_KEY: SECRET,
      S3_BUCKET: "qt-s482913-public",
      S3_FILE_URL: "https://files.quantticaret.com/qt-s482913-public",
      S3_PRIVATE_BUCKET: "qt-s482913-private",
    })
  })

  it("lets the shop's policy name its two buckets only, and the public one only GET by anyone", () => {
    const policy = JSON.parse(shopUserPolicy(A)) as {
      Statement: { Resource: string[]; Action: string[] }[]
    }
    expect(policy.Statement).toHaveLength(1)
    expect(policy.Statement[0]?.Resource).toEqual([
      "arn:aws:s3:::qt-s482913-public",
      "arn:aws:s3:::qt-s482913-public/*",
      "arn:aws:s3:::qt-s482913-private",
      "arn:aws:s3:::qt-s482913-private/*",
    ])
    expect(policy.Statement[0]?.Action.some((action) => action.includes("*"))).toBe(false)
    expect(JSON.parse(publicReadPolicy("qt-s482913-public"))).toMatchObject({
      Statement: [
        {
          Effect: "Allow",
          Principal: "*",
          Action: "s3:GetObject",
          Resource: "arn:aws:s3:::qt-s482913-public/*",
        },
      ],
    })
  })

  it("takes only an https admin URL with a key and secret and nothing after the host", () => {
    expect(s3AdminUrlProblem(ADMIN)).toBeNull()
    for (const bad of [
      "https://files.quantticaret.com",
      "https://FAKEADMINKEY@files.quantticaret.com",
      "https://FAKEADMINKEY:short@files.quantticaret.com",
      "https://FAKE-ADMIN:fake-admin-secret@files.quantticaret.com",
      `${ADMIN}/bucket`,
      `${ADMIN}/?x=1`,
      "ftp://FAKEADMINKEY:fake-admin-secret@files.quantticaret.com",
      // A shop's secret travels in a request body: never in clear text
      "http://FAKEADMINKEY:fake-admin-secret@seaweedfs:8333",
      // A shop's key is never the admin's
      "https://QTS482913:fake-admin-secret@files.quantticaret.com",
      "not a url",
    ]) {
      expect(s3AdminUrlProblem(bad)).not.toBeNull()
    }
    expect(() => new ShopObjectStore("https://files.quantticaret.com")).toThrow()
  })

  it("makes the identity, its key, policy and both buckets at the setup, signed by the admin", async () => {
    const store = fakeStore()
    await new ShopObjectStore(ADMIN, store.http).ensure(A, SECRET, true)
    expect(store.steps()).toEqual([
      "CreateUser",
      "ListAccessKeys",
      "CreateAccessKey",
      "SetUserStatus",
      "PutUserPolicy",
      "PUT /qt-s482913-public",
      "PUT /qt-s482913-private",
      "PUT /qt-s482913-public?policy",
      // Exactly its own key at the end
      "ListAccessKeys",
    ])
    expect([...store.keys]).toEqual(["QTS482913"])
    const key = store.calls[2]?.form
    expect(key?.get("UserName")).toBe("qt-s482913")
    expect(key?.get("AccessKeyId")).toBe("QTS482913")
    expect(key?.get("SecretAccessKey")).toBe(SECRET)
    expect(store.calls[3]?.form.get("Status")).toBe("Active")
    expect(store.calls[4]?.form.get("PolicyDocument")).toBe(shopUserPolicy(A))
    expect(store.calls[7]?.body).toBe(publicReadPolicy("qt-s482913-public"))
    // The private bucket never gets a policy
    expect(store.calls.some((c) => c.path === "/qt-s482913-private?policy")).toBe(false)
    for (const call of store.calls) {
      expect(call.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=FAKEADMINKEY\//)
      expect(call.authorization).not.toContain("fake-admin-secret")
    }
  })

  it("converges on a retry: what is there counts as done, its own key renewed, foreign keys gone", async () => {
    const warned: string[] = []
    const store = fakeStore(
      (call) => {
        if (call.action === "CreateUser") {
          return xmlError(409, "EntityAlreadyExists")
        }
        if (call.method === "PUT" && !call.path.includes("?")) {
          return xmlError(409, "BucketAlreadyOwnedByYou")
        }
        return undefined
      },
      ["QTS482913", "OTHERKEY1"]
    )
    await new ShopObjectStore(ADMIN, store.http, undefined, (line) => warned.push(line)).ensure(
      A,
      SECRET,
      true
    )
    const deleted = store.calls.filter((c) => c.action === "DeleteAccessKey")
    expect(deleted.map((c) => c.form.get("AccessKeyId"))).toEqual(["OTHERKEY1", "QTS482913"])
    expect(store.steps().filter((s) => s === "CreateAccessKey")).toHaveLength(1)
    // The setup leaves exactly the key the control plane issued
    expect([...store.keys]).toEqual(["QTS482913"])
    // The foreign key is reported by id; its own renewal is not an event
    expect(warned).toEqual([
      'cp.object_store_foreign_key {"shop_no":"482913","key_id":"OTHERKEY1"}',
    ])
  })

  it("removes a key the shop made itself at every start or command, its own left alone", async () => {
    const warned: string[] = []
    const store = fakeStore(undefined, ["QTS482913", "SELFMADE1"])
    await new ShopObjectStore(ADMIN, store.http, undefined, (line) => warned.push(line)).ensure(
      A,
      SECRET,
      false
    )
    expect([...store.keys]).toEqual(["QTS482913"])
    expect(
      store.calls
        .filter((c) => c.action === "DeleteAccessKey")
        .map((c) => c.form.get("AccessKeyId"))
    ).toEqual(["SELFMADE1"])
    expect(store.steps()).not.toContain("CreateAccessKey")
    expect(warned).toHaveLength(1)
    expect(warned[0]).toContain('"key_id":"SELFMADE1"')
    expect(warned.join("")).not.toContain(SECRET)
  })

  it("removes a key made while the ensure ran, and refuses an identity left without its own", async () => {
    let lists = 0
    const late = fakeStore((call) => {
      if (call.action !== "ListAccessKeys") {
        return undefined
      }
      lists++
      // The second listing (the end check) shows a key made meanwhile
      return {
        status: 200,
        body:
          lists === 1
            ? "<AccessKeyId>QTS482913</AccessKeyId>"
            : "<AccessKeyId>QTS482913</AccessKeyId><AccessKeyId>LATEKEY1</AccessKeyId>",
      }
    })
    await new ShopObjectStore(ADMIN, late.http, undefined, () => undefined).ensure(A, SECRET, false)
    expect(
      late.calls.filter((c) => c.action === "DeleteAccessKey").map((c) => c.form.get("AccessKeyId"))
    ).toEqual(["LATEKEY1"])
    const lost = fakeStore((call) =>
      call.action === "ListAccessKeys" ? { status: 200, body: "" } : undefined
    )
    expect(await codeOf(() => new ShopObjectStore(ADMIN, lost.http).ensure(A, SECRET, true))).toBe(
      "provisioning.object_store_failed"
    )
  })

  it("at a start or command adds the key only when missing, never cutting a running shop's", async () => {
    const present = fakeStore(undefined, ["QTS482913"])
    await new ShopObjectStore(ADMIN, present.http).ensure(A, SECRET, false)
    expect(present.steps()).not.toContain("DeleteAccessKey")
    expect(present.steps()).not.toContain("CreateAccessKey")
    const missing = fakeStore()
    await new ShopObjectStore(ADMIN, missing.http).ensure(A, SECRET, false)
    expect(missing.steps()).toContain("CreateAccessKey")
  })

  it("takes its own key id back from another shop identity that made a key with it", async () => {
    const warned: string[] = []
    let creates = 0
    const store = fakeStore((call) => {
      if (call.action === "CreateAccessKey" && creates++ === 0) {
        return xmlError(409, "EntityAlreadyExists")
      }
      if (call.action === "ListUsers") {
        return {
          status: 200,
          body: "<UserName>qt-iam-admin</UserName><UserName>qt-s551204</UserName><UserName>qt-s482913</UserName>",
        }
      }
      if (call.action === "ListAccessKeys" && call.form.get("UserName") === "qt-s551204") {
        return {
          status: 200,
          body: "<AccessKeyId>QTS551204</AccessKeyId><AccessKeyId>QTS482913</AccessKeyId>",
        }
      }
      return undefined
    })
    await new ShopObjectStore(ADMIN, store.http, undefined, (line) => warned.push(line)).ensure(
      A,
      SECRET,
      true
    )
    const taken = store.calls.find(
      (c) => c.action === "DeleteAccessKey" && c.form.get("UserName") === "qt-s551204"
    )
    expect(taken?.form.get("AccessKeyId")).toBe("QTS482913")
    // Only the claimed id: the other shop's own key is never touched
    expect(
      store.calls.filter(
        (c) => c.form.get("AccessKeyId") === "QTS551204" && c.action === "DeleteAccessKey"
      )
    ).toHaveLength(0)
    expect(creates).toBe(2)
    expect(warned).toEqual([
      'cp.object_store_key_claimed {"shop_no":"482913","holder":"qt-s551204"}',
    ])
  })

  it("fails closed on a key list it cannot read whole", async () => {
    for (const body of [
      "<AccessKeyId>QTS482913</AccessKeyId><IsTruncated>true</IsTruncated>",
      "<AccessKeyId>A&amp;B</AccessKeyId>",
      "<AccessKeyId>QTS482913</AccessKeyId><AccessKeyId><![CDATA[X]]></AccessKeyId>",
    ]) {
      const odd = fakeStore((call) =>
        call.action === "ListAccessKeys" ? { status: 200, body } : undefined
      )
      expect(
        await codeOf(() =>
          new ShopObjectStore(ADMIN, odd.http, undefined, () => undefined).ensure(A, SECRET, false)
        )
      ).toBe("provisioning.object_store_failed")
    }
  })

  it("refuses a key or bucket another identity holds, a failed call, a bad secret", async () => {
    const taken = fakeStore((call) =>
      call.action === "CreateAccessKey" ? xmlError(409, "EntityAlreadyExists") : undefined
    )
    expect(await codeOf(() => new ShopObjectStore(ADMIN, taken.http).ensure(A, SECRET, true))).toBe(
      "provisioning.object_store_key_conflict"
    )
    const foreign = fakeStore((call) =>
      call.path === "/qt-s482913-public" ? xmlError(409, "BucketAlreadyExists") : undefined
    )
    expect(
      await codeOf(() => new ShopObjectStore(ADMIN, foreign.http).ensure(A, SECRET, true))
    ).toBe("provisioning.object_store_key_conflict")
    const denied = fakeStore((call) =>
      call.action === "PutUserPolicy" ? xmlError(403, "AccessDenied") : undefined
    )
    expect(
      await codeOf(() => new ShopObjectStore(ADMIN, denied.http).ensure(A, SECRET, true))
    ).toBe("provisioning.object_store_failed")
    const down: ObjectStoreHttp = () => Promise.reject(new Error(`connect ${ADMIN}`))
    expect(await codeOf(() => new ShopObjectStore(ADMIN, down).ensure(A, SECRET, true))).toBe(
      "provisioning.object_store_failed"
    )
    expect(
      await codeOf(() => new ShopObjectStore(ADMIN, fakeStore().http).ensure(A, "x", true))
    ).toBe("provisioning.secrets_missing")
  })

  it("switches the identity off on stop, and removes it and both buckets on removal", async () => {
    const stop = fakeStore((call) =>
      call.action === "SetUserStatus" ? xmlError(404, "NoSuchEntity") : undefined
    )
    await new ShopObjectStore(ADMIN, stop.http).disable(A)
    expect(stop.calls[0]?.form.get("Status")).toBe("Inactive")
    const gone = fakeStore((call) =>
      call.action === null ? xmlError(404, "NoSuchBucket") : xmlError(404, "NoSuchEntity")
    )
    await new ShopObjectStore(ADMIN, gone.http).remove(A)
    expect(gone.steps()).toEqual([
      "GetUser",
      "DeleteUserPolicy",
      "DeleteUser",
      "DELETE /qt-s482913-public",
      "DELETE /qt-s482913-private",
    ])
    // Every key goes first, one the shop may have made itself included
    const keyed = fakeStore(undefined, ["QTS482913", "SELFMADE1"])
    await new ShopObjectStore(ADMIN, keyed.http).remove(A)
    expect(
      keyed.calls
        .filter((c) => c.action === "DeleteAccessKey")
        .map((c) => c.form.get("AccessKeyId"))
    ).toEqual(["QTS482913", "SELFMADE1"])
    expect(keyed.steps().indexOf("DeleteAccessKey")).toBeLessThan(
      keyed.steps().indexOf("DeleteUser")
    )
    expect(errorCodeOf("<Error><Code>NoSuchKey</Code></Error>")).toBe("NoSuchKey")
    expect(errorCodeOf("not xml")).toBe("")
  })
})
