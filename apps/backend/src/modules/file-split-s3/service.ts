import S3FileProvider from "@medusajs/medusa/file-s3"
import type { FileTypes, Logger, S3FileServiceOptions } from "@medusajs/framework/types"
import { AbstractFileProviderService, MedusaError } from "@medusajs/framework/utils"
import type { Readable, Writable } from "node:stream"
import { PRIVATE_KEY_PREFIX } from "./keys"

interface UploadStream {
  writeStream: Writable
  promise: Promise<FileTypes.ProviderFileResultDTO>
  url: string
  fileKey: string
}

/** The part of Medusa's S3 provider this one hands each call to. */
interface S3Provider {
  upload(file: FileTypes.ProviderUploadFileDTO): Promise<FileTypes.ProviderFileResultDTO>
  getUploadStream(file: FileTypes.ProviderUploadStreamDTO): Promise<UploadStream>
  delete(files: FileTypes.ProviderDeleteFileDTO | FileTypes.ProviderDeleteFileDTO[]): Promise<void>
  getPresignedDownloadUrl(file: FileTypes.ProviderGetFileDTO): Promise<string>
  getPresignedUploadUrl(
    file: FileTypes.ProviderGetPresignedUploadUrlDTO
  ): Promise<FileTypes.ProviderFileResultDTO>
  getDownloadStream(file: FileTypes.ProviderGetFileDTO): Promise<Readable>
  getAsBuffer(file: FileTypes.ProviderGetFileDTO): Promise<Buffer>
}

type S3ProviderClass = new (deps: { logger: Logger }, options: S3FileServiceOptions) => S3Provider

export interface SplitS3Options {
  public?: S3FileServiceOptions
  private?: S3FileServiceOptions
}

/**
 * Medusa's file module takes one provider; this one is Medusa's own S3
 * provider twice (F16, docs/08): `access: "public"` files go to the public
 * bucket (anyone may GET them: product images, theme assets, public
 * videos), every other file to the private bucket (no anonymous read;
 * streamed by the backend or opened by a 5-minute presigned link). The
 * private provider writes its keys under `qt-private/`, so every later call
 * (read, link, delete) finds the bucket from the key alone. No Medusa code
 * is changed: the S3 class is the one Medusa's provider package exports.
 */
export default class SplitS3FileService extends AbstractFileProviderService {
  static override identifier = "s3-split"
  private readonly public_: S3Provider
  private readonly private_: S3Provider

  constructor(deps: { logger: Logger }, options: SplitS3Options) {
    super()
    const S3 = S3FileProvider.services[0] as S3ProviderClass | undefined
    // From medusa-config: checked here too, a wrong config never writes into one bucket
    if (!S3 || !options.public?.bucket || !options.private?.bucket) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "split S3 provider misconfigured")
    }
    if (options.public.bucket === options.private.bucket) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "the two buckets must differ")
    }
    this.public_ = new S3(deps, { ...options.public, prefix: "" })
    this.private_ = new S3(deps, { ...options.private, prefix: PRIVATE_KEY_PREFIX })
  }

  /** Only an explicit `public` is public; anything else (none given included) is private. */
  private byAccess(access: string | undefined, filename: string): S3Provider {
    if (access !== "public") {
      return this.private_
    }
    // A public file whose name starts like a private key would be looked for in the wrong bucket
    if (filename.replace(/^[/\\]+/, "").startsWith(PRIVATE_KEY_PREFIX)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid filename")
    }
    return this.public_
  }

  private byKey(key: string): S3Provider {
    return key.startsWith(PRIVATE_KEY_PREFIX) ? this.private_ : this.public_
  }

  override async upload(
    file: FileTypes.ProviderUploadFileDTO
  ): Promise<FileTypes.ProviderFileResultDTO> {
    return await this.byAccess(file.access, file.filename).upload(file)
  }

  override async getUploadStream(file: FileTypes.ProviderUploadStreamDTO): Promise<UploadStream> {
    return await this.byAccess(file.access, file.filename).getUploadStream(file)
  }

  async getPresignedUploadUrl(
    file: FileTypes.ProviderGetPresignedUploadUrlDTO
  ): Promise<FileTypes.ProviderFileResultDTO> {
    return await this.byAccess(file.access, file.filename).getPresignedUploadUrl(file)
  }

  override async delete(
    files: FileTypes.ProviderDeleteFileDTO | FileTypes.ProviderDeleteFileDTO[]
  ): Promise<void> {
    if (!Array.isArray(files)) {
      await this.byKey(files.fileKey).delete(files)
      return
    }
    const privateFiles = files.filter((file) => file.fileKey.startsWith(PRIVATE_KEY_PREFIX))
    const publicFiles = files.filter((file) => !file.fileKey.startsWith(PRIVATE_KEY_PREFIX))
    if (privateFiles.length > 0) {
      await this.private_.delete(privateFiles)
    }
    if (publicFiles.length > 0) {
      await this.public_.delete(publicFiles)
    }
  }

  override async getPresignedDownloadUrl(file: FileTypes.ProviderGetFileDTO): Promise<string> {
    return await this.byKey(file.fileKey).getPresignedDownloadUrl(file)
  }

  override async getDownloadStream(file: FileTypes.ProviderGetFileDTO): Promise<Readable> {
    return await this.byKey(file.fileKey).getDownloadStream(file)
  }

  override async getAsBuffer(file: FileTypes.ProviderGetFileDTO): Promise<Buffer> {
    return await this.byKey(file.fileKey).getAsBuffer(file)
  }
}
