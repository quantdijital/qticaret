import type { S3FileServiceOptions } from "@medusajs/framework/types"
import { s3FileProvider } from "../../../lib/file-storage"

/** Stand-in for Medusa's S3 provider: records which bucket each call went to. */
const calls: { bucket: string; method: string; arg: unknown }[] = []
jest.mock("@medusajs/medusa/file-s3", () => {
  class FakeS3 {
    constructor(
      _deps: unknown,
      private readonly options: S3FileServiceOptions
    ) {}
    private record(method: string, arg: unknown, key?: string) {
      calls.push({ bucket: this.options.bucket, method, arg })
      return { url: `${this.options.file_url}/${key ?? ""}`, key: key ?? "" }
    }
    upload(file: { filename: string }) {
      return Promise.resolve(
        this.record("upload", file, `${this.options.prefix ?? ""}${file.filename}`)
      )
    }
    getUploadStream(file: { filename: string }) {
      const key = `${this.options.prefix ?? ""}${file.filename}`
      return Promise.resolve({ ...this.record("stream", file, key), fileKey: key })
    }
    getPresignedUploadUrl(file: { filename: string }) {
      return Promise.resolve(
        this.record("presignUp", file, `${this.options.prefix ?? ""}${file.filename}`)
      )
    }
    delete(files: unknown) {
      this.record("delete", files)
      return Promise.resolve()
    }
    getPresignedDownloadUrl(file: unknown) {
      this.record("presign", file)
      return Promise.resolve("signed")
    }
    getDownloadStream(file: unknown) {
      return Promise.resolve(this.record("stream-read", file))
    }
    getAsBuffer(file: unknown) {
      this.record("buffer", file)
      return Promise.resolve(Buffer.from(""))
    }
  }
  return { __esModule: true, default: { services: [FakeS3] } }
})

// After the mock: the service imports Medusa's provider package
import SplitS3FileService from "../service"

const settings = {
  region: "us-east-1",
  bucket: "qt-s482913-public",
  fileUrl: "https://files.example.com/qt-s482913-public",
  accessKeyId: "QTS482913",
  secretAccessKey: "not-a-real-secret",
  endpoint: "https://files.example.com",
}

function service() {
  const provider = s3FileProvider({ ...settings, privateBucket: "qt-s482913-private" })
  return new SplitS3FileService(
    { logger: console as never },
    provider.options as ConstructorParameters<typeof SplitS3FileService>[1]
  )
}

const bucketsOf = () => calls.map((call) => `${call.method}:${call.bucket}`)

describe("public and private files in their own buckets (F16)", () => {
  beforeEach(() => {
    calls.length = 0
  })

  it("keeps Medusa's own S3 provider on one bucket without S3_PRIVATE_BUCKET", () => {
    expect(s3FileProvider(settings)).toMatchObject({
      resolve: "@medusajs/medusa/file-s3",
      options: { bucket: "qt-s482913-public", file_url: settings.fileUrl },
    })
    expect(s3FileProvider({ ...settings, privateBucket: "qt-s482913-private" })).toMatchObject({
      resolve: "./src/modules/file-split-s3",
      options: {
        public: { bucket: "qt-s482913-public" },
        private: {
          bucket: "qt-s482913-private",
          file_url: "https://files.example.com/qt-s482913-private",
        },
      },
    })
  })

  it("writes only an explicit public file to the public bucket, the rest under qt-private/", async () => {
    const files = service()
    const image = await files.upload({
      filename: "kupa.jpg",
      mimeType: "image/jpeg",
      content: "",
      access: "public",
    })
    const report = await files.getUploadStream({
      filename: "rapor.csv",
      mimeType: "text/csv",
      access: "private",
    })
    const unsaid = await files.getPresignedUploadUrl({
      filename: "import.csv",
      mimeType: "text/csv",
    })
    expect(bucketsOf()).toEqual([
      "upload:qt-s482913-public",
      "stream:qt-s482913-private",
      "presignUp:qt-s482913-private",
    ])
    expect(image.key).toBe("kupa.jpg")
    expect(report.fileKey).toBe("qt-private/rapor.csv")
    expect(unsaid.key).toBe("qt-private/import.csv")
  })

  it("reads, links and deletes in the bucket the key names", async () => {
    const files = service()
    await files.getAsBuffer({ fileKey: "qt-private/rapor.csv" })
    await files.getPresignedDownloadUrl({ fileKey: "qt-private/rapor.csv" })
    await files.getDownloadStream({ fileKey: "kupa.jpg" })
    await files.delete([{ fileKey: "kupa.jpg" }, { fileKey: "qt-private/rapor.csv" }])
    await files.delete({ fileKey: "kupa.jpg" })
    expect(bucketsOf()).toEqual([
      "buffer:qt-s482913-private",
      "presign:qt-s482913-private",
      "stream-read:qt-s482913-public",
      "delete:qt-s482913-private",
      "delete:qt-s482913-public",
      "delete:qt-s482913-public",
    ])
    expect(calls[3]?.arg).toEqual([{ fileKey: "qt-private/rapor.csv" }])
  })

  it("refuses a public file named like a private key, and one bucket for both", async () => {
    await expect(
      service().upload({
        filename: "qt-private/x.png",
        mimeType: "image/png",
        content: "",
        access: "public",
      })
    ).rejects.toThrow("Invalid filename")
    expect(
      () =>
        new SplitS3FileService({ logger: console as never }, {
          public: { bucket: "same" },
          private: { bucket: "same" },
        } as never)
    ).toThrow("the two buckets must differ")
  })
})
