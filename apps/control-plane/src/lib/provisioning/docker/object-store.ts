import { ProvisioningError } from "../provisioner"
import type { DockerShop } from "./names"
import {
  POLICY_NAME,
  adminOf,
  publicReadPolicy,
  s3AdminUrlProblem,
  shopAccessKeyId,
  shopBuckets,
  shopS3User,
  shopUserPolicy,
  idsIn,
} from "./object-store-policy"
import { sha256Hex, signRequest } from "./sigv4"

/**
 * A Docker shop's own identity and buckets on the object store (SeaweedFS,
 * docs/08 "Nesne deposunda mağazanın kendi anahtarı"). Each shop has two
 * buckets, `qt-s<no>-public` (product images and every file the storefront
 * links: anyone may GET an object, by the bucket's policy) and
 * `qt-s<no>-private` (exports, imports, invoices, labels, job results: no
 * anonymous read; a shop's backend streams them or hands out a 5-minute
 * presigned link), and one identity `qt-s<no>` whose inline policy names
 * those two buckets only. A shop that is broken into reads, writes or lists
 * nothing of another shop's.
 *
 * The control plane makes them with its own admin key (`CP_DOCKER_S3_ADMIN_URL`,
 * never handed to a shop) through SeaweedFS's embedded IAM API and the S3 API
 * on the same port. The shop's key id is its number (`QTS<no>`, not a secret),
 * its secret one of its runtime secrets: SeaweedFS takes a caller-supplied
 * key (4.48 `CreateAccessKey` with `AccessKeyId`/`SecretAccessKey`), so the
 * store holds it from the setup's secrets step like the Redis password.
 *
 * Idempotent: every step tolerates what an earlier run already made, so a
 * retried setup, start or command converges. Removing deletes the identity
 * and both buckets with their files (`-s3.allowDeleteBucketNotEmpty`, the
 * server's default): the shop's files go with its database.
 */

export {
  publicReadPolicy,
  s3AdminUrlProblem,
  shopAccessKeyId,
  shopBuckets,
  shopS3User,
  shopUserPolicy,
} from "./object-store-policy"

/** One HTTP exchange; the default is fetch with a timeout. */
export type ObjectStoreHttp = (req: {
  method: string
  url: URL
  headers: Record<string, string>
  body: string
}) => Promise<{ status: number; body: string }>

const TIMEOUT_MS = 10_000

const fetchHttp: ObjectStoreHttp = async ({ method, url, headers, body }) => {
  const answer = await fetch(url, {
    method,
    headers,
    ...(body === "" ? {} : { body }),
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return { status: answer.status, body: await answer.text() }
}

/** The error code of an IAM or S3 XML answer (`<Code>…</Code>`), or "". */
export function errorCodeOf(body: string): string {
  return /<Code>([^<]{1,100})<\/Code>/.exec(body)?.[1] ?? ""
}

const FORM = "application/x-www-form-urlencoded; charset=utf-8"

// An operator's event line (key ids only, never a secret); stderr reaches the control plane's log
const warnToStderr = (line: string): void => {
  process.stderr.write(`${line}\n`)
}
const REGION = "us-east-1"

/** The object store's admin side of a shop's identity and buckets. */
export class ShopObjectStore {
  private readonly endpoint: URL
  private readonly keyId: string
  private readonly secret: string

  constructor(
    adminUrl: string,
    private readonly http: ObjectStoreHttp = fetchHttp,
    private readonly now: () => Date = () => new Date(),
    private readonly warn: (line: string) => void = warnToStderr
  ) {
    const admin = s3AdminUrlProblem(adminUrl) === null ? adminOf(adminUrl) : null
    if (!admin) {
      throw new ProvisioningError("provisioning.docker_settings_invalid")
    }
    this.endpoint = admin.endpoint
    this.keyId = admin.keyId
    this.secret = admin.secret
  }

  private async send(
    service: "iam" | "s3",
    method: string,
    path: string,
    body: string,
    headers: Record<string, string>
  ): Promise<{ status: number; code: string; body: string }> {
    const url = new URL(path, this.endpoint)
    const signed = signRequest({
      method,
      url,
      headers: { ...headers, "x-amz-content-sha256": sha256Hex(body) },
      body,
      service,
      region: REGION,
      accessKeyId: this.keyId,
      secretAccessKey: this.secret,
      now: this.now(),
    })
    let answer: { status: number; body: string }
    try {
      answer = await this.http({ method, url, headers: signed, body })
    } catch {
      // Never the URL or the error's text: neither reaches a log
      throw new ProvisioningError("provisioning.object_store_failed")
    }
    const ok = answer.status >= 200 && answer.status < 300
    return { status: answer.status, code: ok ? "" : errorCodeOf(answer.body), body: answer.body }
  }

  /** An IAM action; the codes in `tolerated` count as done. */
  private async iam(action: string, params: Record<string, string>, tolerated: string[] = []) {
    const body = new URLSearchParams({ Action: action, Version: "2010-05-08", ...params })
    const answer = await this.send("iam", "POST", "/", body.toString(), { "content-type": FORM })
    if (answer.code !== "" && !tolerated.includes(answer.code)) {
      throw new ProvisioningError(
        answer.code === "EntityAlreadyExists"
          ? "provisioning.object_store_key_conflict"
          : "provisioning.object_store_failed"
      )
    }
    if (answer.code === "" && (answer.status < 200 || answer.status >= 300)) {
      throw new ProvisioningError("provisioning.object_store_failed")
    }
    return answer
  }

  /** An S3 bucket call; the codes in `tolerated` count as done. */
  private async s3(method: string, path: string, body = "", tolerated: string[] = []) {
    const headers: Record<string, string> =
      body === "" ? {} : { "content-type": "application/json" }
    const answer = await this.send("s3", method, path, body, headers)
    const ok = answer.status >= 200 && answer.status < 300
    if (!ok && !tolerated.includes(answer.code)) {
      throw new ProvisioningError(
        answer.code === "BucketAlreadyExists"
          ? "provisioning.object_store_key_conflict"
          : "provisioning.object_store_failed"
      )
    }
  }

  /**
   * The identity's key ids. Fails closed when the answer is paged or holds
   * an id that is not a plain one (SeaweedFS takes only 4-128 alphanumerics):
   * a key the sweep cannot see or name is never passed over silently.
   */
  private async accessKeysOf(user: string): Promise<string[]> {
    const answer = await this.iam("ListAccessKeys", { UserName: user })
    return idsIn(answer.body, "AccessKeyId")
  }

  /**
   * The shop's own key, made with its stored secret. When another identity
   * holds that id (a shop could make itself a key named like another
   * shop's, live proof 2026-12-01), a shop identity's claim is removed and
   * reported, then the key is made again; anything else stays a conflict.
   */
  private async createOwnKey(shop: DockerShop, secret: string): Promise<void> {
    const params = {
      UserName: shopS3User(shop),
      AccessKeyId: shopAccessKeyId(shop),
      SecretAccessKey: secret,
    }
    const first = await this.iam("CreateAccessKey", params, ["EntityAlreadyExists"])
    if (first.code === "") {
      return
    }
    const users = await this.iam("ListUsers", {})
    for (const holder of idsIn(users.body, "UserName", "user")) {
      if (holder === shopS3User(shop) || !/^qt-s\d+$/.test(holder)) {
        continue
      }
      if ((await this.accessKeysOf(holder)).includes(params.AccessKeyId)) {
        await this.iam("DeleteAccessKey", { UserName: holder, AccessKeyId: params.AccessKeyId }, [
          "NoSuchEntity",
        ])
        this.warn(
          `cp.object_store_key_claimed ${JSON.stringify({ shop_no: shop.shop_no, holder })}`
        )
      }
    }
    await this.iam("CreateAccessKey", params)
  }

  /**
   * Every key of the identity but the one the control plane issued, deleted
   * and reported (key id only). SeaweedFS 4.48 lets any identity create
   * itself keys (`CreateAccessKey` is self-service, no grant needed, live
   * proof 2026-12-01); nginx keeps shops off the IAM API, this is the
   * second wall: a key the control plane does not know never outlives the
   * next setup, start or command.
   */
  private async dropForeignKeys(shop: DockerShop, keys: string[], own: string): Promise<void> {
    for (const key of keys.filter((each) => each !== own)) {
      await this.iam("DeleteAccessKey", { UserName: shopS3User(shop), AccessKeyId: key }, [
        "NoSuchEntity",
      ])
      this.warn(
        `cp.object_store_foreign_key ${JSON.stringify({ shop_no: shop.shop_no, key_id: key })}`
      )
    }
  }

  /**
   * The shop's identity, key, policy and buckets as they should be. `renew`
   * (the setup) writes its key again whatever is there, so the stored
   * secret is the one that works; a start or command adds it only when
   * missing, never cutting a running shop's key. Any other key of the
   * identity is removed (dropForeignKeys), and at the end the identity
   * holds exactly its own key.
   */
  async ensure(shop: DockerShop, secret: string, renew: boolean): Promise<void> {
    if (!/^[0-9a-f]{64}$/.test(secret)) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    const user = shopS3User(shop)
    const own = shopAccessKeyId(shop)
    const buckets = shopBuckets(shop)
    await this.iam("CreateUser", { UserName: user }, ["EntityAlreadyExists"])
    const keys = await this.accessKeysOf(user)
    await this.dropForeignKeys(shop, keys, own)
    if (renew && keys.includes(own)) {
      await this.iam("DeleteAccessKey", { UserName: user, AccessKeyId: own })
    }
    if (renew || !keys.includes(own)) {
      await this.createOwnKey(shop, secret)
    }
    await this.iam("SetUserStatus", { UserName: user, Status: "Active" })
    await this.iam("PutUserPolicy", {
      UserName: user,
      PolicyName: POLICY_NAME,
      PolicyDocument: shopUserPolicy(shop),
    })
    for (const bucket of [buckets.public, buckets.private]) {
      await this.s3("PUT", `/${bucket}`, "", ["BucketAlreadyOwnedByYou"])
    }
    await this.s3("PUT", `/${buckets.public}?policy`, publicReadPolicy(buckets.public))
    // Exactly its own key, whatever was made meanwhile
    const after = await this.accessKeysOf(user)
    await this.dropForeignKeys(shop, after, own)
    if (!after.includes(own)) {
      throw new ProvisioningError("provisioning.object_store_failed")
    }
  }

  /** The identity switched off (a stopped shop's key opens nothing); none there is fine. */
  async disable(shop: DockerShop): Promise<void> {
    await this.iam("SetUserStatus", { UserName: shopS3User(shop), Status: "Inactive" }, [
      "NoSuchEntity",
    ])
  }

  /**
   * Every key of the identity (one it may have made itself included), its
   * policy, the identity and both buckets with their files; what is gone is fine.
   */
  async remove(shop: DockerShop): Promise<void> {
    const user = shopS3User(shop)
    const exists = await this.iam("GetUser", { UserName: user }, ["NoSuchEntity"])
    if (exists.code === "") {
      for (const key of await this.accessKeysOf(user)) {
        await this.iam("DeleteAccessKey", { UserName: user, AccessKeyId: key })
      }
    }
    await this.iam("DeleteUserPolicy", { UserName: user, PolicyName: POLICY_NAME }, [
      "NoSuchEntity",
    ])
    await this.iam("DeleteUser", { UserName: user }, ["NoSuchEntity"])
    const buckets = shopBuckets(shop)
    for (const bucket of [buckets.public, buckets.private]) {
      await this.s3("DELETE", `/${bucket}`, "", ["NoSuchBucket"])
    }
  }
}
