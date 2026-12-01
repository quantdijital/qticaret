import { ProvisioningError } from "../provisioner"
import type { DockerShop } from "./names"

/**
 * The names, policies and admin URL of the shops' object-store identities
 * (object-store.ts, docs/08 "Nesne deposunda mağazanın kendi anahtarı").
 */

export const shopS3User = (shop: DockerShop): string => `qt-s${shop.shop_no}`
export const shopAccessKeyId = (shop: DockerShop): string => `QTS${shop.shop_no}`

export function shopBuckets(shop: DockerShop): { public: string; private: string } {
  return { public: `qt-s${shop.shop_no}-public`, private: `qt-s${shop.shop_no}-private` }
}

export const POLICY_NAME = "qt-shop-buckets"

/** The shop's inline policy: objects and listings of its two buckets, nothing else. */
export function shopUserPolicy(shop: DockerShop): string {
  const buckets = Object.values(shopBuckets(shop))
  return JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Action: [
          "s3:GetObject",
          "s3:PutObject",
          "s3:DeleteObject",
          "s3:ListBucket",
          "s3:AbortMultipartUpload",
        ],
        Resource: buckets.flatMap((bucket) => [
          `arn:aws:s3:::${bucket}`,
          `arn:aws:s3:::${bucket}/*`,
        ]),
      },
    ],
  })
}

/** The public bucket's policy: anyone may GET an object; no listing, no write. */
export function publicReadPolicy(bucket: string): string {
  return JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "PublicRead",
        Effect: "Allow",
        Principal: "*",
        Action: "s3:GetObject",
        Resource: `arn:aws:s3:::${bucket}/*`,
      },
    ],
  })
}

const SHOP_KEY = /^QTS\d+$/
const KEY_ID = /^[A-Za-z0-9]{4,128}$/

/** The admin URL's parts, or null when it is not one (s3AdminUrlProblem says why). */
export function adminOf(value: string): { endpoint: URL; keyId: string; secret: string } | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  let keyId: string
  let secret: string
  try {
    keyId = decodeURIComponent(url.username)
    secret = decodeURIComponent(url.password)
  } catch {
    return null
  }
  const endpoint = new URL(url.origin)
  return { endpoint, keyId, secret }
}

/**
 * Why `value` may not be `CP_DOCKER_S3_ADMIN_URL`, or null: the object
 * store's S3/IAM endpoint with the control plane's admin key and secret as
 * the URL's user and password (`https://<key>:<secret>@files.<domain>`),
 * nothing after the host, never a shop's key. The answer never holds the value.
 */
export function s3AdminUrlProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "must be an https:// URL"
  }
  // A shop's secret travels in CreateAccessKey's body: never in clear text
  if (url.protocol !== "https:") {
    return "must be an https:// URL"
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "" || /[?#]/.test(value)) {
    return "must have nothing after the host"
  }
  const admin = adminOf(value)
  if (!admin || !KEY_ID.test(admin.keyId) || admin.secret.length < 8) {
    return "must carry the admin access key and secret as user and password"
  }
  if (SHOP_KEY.test(admin.keyId)) {
    return "must not be a shop's key (QTS<no>)"
  }
  return null
}

const KEY_ID_PLAIN = /^[A-Za-z0-9]{1,128}$/
const USER_NAME = /^[A-Za-z0-9+=,.@_-]{1,128}$/

/**
 * Every `<tag>` value of an IAM answer; fails closed on a paged answer, on a
 * value that is not plain, or when a tag was not read whole.
 */
export function idsIn(body: string, tag: string, kind: "key" | "user" = "key"): string[] {
  const plain = kind === "key" ? KEY_ID_PLAIN : USER_NAME
  if (/<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(body)) {
    throw new ProvisioningError("provisioning.object_store_failed")
  }
  const opened = body.split(`<${tag}>`).length - 1
  const ids = [...body.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map(
    (match) => match[1] ?? ""
  )
  if (ids.length !== opened || ids.some((id) => !plain.test(id))) {
    throw new ProvisioningError("provisioning.object_store_failed")
  }
  return ids
}
