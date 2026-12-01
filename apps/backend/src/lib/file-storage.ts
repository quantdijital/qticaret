import type { S3FileServiceOptions } from "@medusajs/framework/types"
import type { S3Settings } from "./env"

/**
 * The file module's one provider (Medusa's file module takes exactly one):
 * Medusa's S3 provider on one bucket when `S3_PRIVATE_BUCKET` is unset (a
 * developer's machine, unchanged), else our split provider
 * (modules/file-split-s3): public files in `S3_BUCKET`, private ones in
 * `S3_PRIVATE_BUCKET`, same endpoint and key (F16, docs/08 "Nesne
 * deposunda mağazanın kendi anahtarı").
 */
export function s3FileProvider(s3: S3Settings): {
  resolve: string
  id: string
  options: S3FileServiceOptions | { public: S3FileServiceOptions; private: S3FileServiceOptions }
} {
  const common = (bucket: string, fileUrl: string): S3FileServiceOptions => ({
    file_url: fileUrl,
    access_key_id: s3.accessKeyId,
    secret_access_key: s3.secretAccessKey,
    region: s3.region,
    bucket,
    ...(s3.endpoint ? { endpoint: s3.endpoint } : {}),
    // Private results are fetched with links that live 5 minutes
    download_file_duration: 300,
    additional_client_config: { forcePathStyle: true },
  })
  const publicOptions = common(s3.bucket, s3.fileUrl)
  if (!s3.privateBucket) {
    return { resolve: "@medusajs/medusa/file-s3", id: "s3", options: publicOptions }
  }
  // A private file's URL is never handed out (it opens only with a presigned link); the
  // provider still builds one: the same origin, path-style, its own bucket
  const privateUrl = `${new URL(s3.fileUrl).origin}/${s3.privateBucket}`
  return {
    resolve: "./src/modules/file-split-s3",
    id: "s3",
    options: { public: publicOptions, private: common(s3.privateBucket, privateUrl) },
  }
}
