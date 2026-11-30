import { DeleteObjectCommand, GetObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { SES_CALL_TIMEOUT_MS, sesClientConfig } from "../email-relay/ses-client"
import type { SesClientOptions } from "../email-relay/ses-client"

/**
 * Where SES's receipt rule leaves a received message (docs/27 M6): an S3
 * object, encrypted at rest (SSE-KMS) and short-lived (the bucket's
 * one-day lifecycle). Read once to forward, then deleted: a message is
 * never kept. The real one is S3 (AWS SDK v3, the relay's keys and
 * timeouts); the tests and a developer's machine use the fake.
 */
export interface InboundBucket {
  /** The object's bytes, or null when it is gone; refused past `maxBytes`. */
  get: (bucket: string, key: string, maxBytes: number) => Promise<Buffer | null>
  delete: (bucket: string, key: string) => Promise<void>
}

export class InboundTooLarge extends Error {
  constructor() {
    super("inbound message too large")
  }
}

const missing = (error: unknown): boolean =>
  ["NoSuchKey", "NotFound"].includes((error as { name?: string } | null)?.name ?? "")

export function createInboundBucket(options: SesClientOptions): InboundBucket {
  const client = new S3Client(sesClientConfig(options))
  const bounded = () => ({ abortSignal: AbortSignal.timeout(SES_CALL_TIMEOUT_MS) })
  return {
    get: async (bucket, key, maxBytes) => {
      try {
        const answer = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: key }),
          bounded()
        )
        if (!answer.Body) {
          return null
        }
        if ((answer.ContentLength ?? 0) > maxBytes) {
          // Not read: its bytes are dropped with the connection
          void answer.Body.transformToWebStream()
            .cancel()
            .catch(() => undefined)
          throw new InboundTooLarge()
        }
        const bytes = Buffer.from(await answer.Body.transformToByteArray())
        if (bytes.byteLength > maxBytes) {
          throw new InboundTooLarge()
        }
        return bytes
      } catch (error) {
        if (missing(error)) {
          return null
        }
        throw error
      }
    },
    delete: async (bucket, key) => {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), bounded())
    },
  }
}

export interface FakeInboundBucket extends InboundBucket {
  objects: Map<string, Buffer>
  put: (bucket: string, key: string, raw: Buffer) => void
  failNext: (call: "get" | "delete") => void
}

export function createFakeInboundBucket(): FakeInboundBucket {
  const failing = new Set<string>()
  const check = async (call: string) => {
    await Promise.resolve()
    if (failing.delete(call)) {
      throw new Error(`fake bucket: ${call} failed`)
    }
  }
  const fake: FakeInboundBucket = {
    objects: new Map(),
    put: (bucket, key, raw) => {
      fake.objects.set(`${bucket}/${key}`, raw)
    },
    failNext: (call) => {
      failing.add(call)
    },
    get: async (bucket, key, maxBytes) => {
      await check("get")
      const raw = fake.objects.get(`${bucket}/${key}`) ?? null
      if (raw && raw.byteLength > maxBytes) {
        throw new InboundTooLarge()
      }
      return raw
    },
    delete: async (bucket, key) => {
      await check("delete")
      fake.objects.delete(`${bucket}/${key}`)
    },
  }
  return fake
}
