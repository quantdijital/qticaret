import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SMTPServer } from "smtp-server"
import type { SMTPServerOptions } from "smtp-server"
import type { SmtpSettings } from "../env"
import { createSmtpTransport, smtpFailure, smtpOptions } from "../smtp"
import type { OutgoingEmail } from "../transport"

// Fake values only: a local test server takes any login
const settings = (overrides: Partial<SmtpSettings> = {}): SmtpSettings => ({
  host: "localhost",
  port: 587,
  user: "cp-sender",
  password: "not-a-real-login",
  from: "destek@quantticaret.test",
  ...overrides,
})

const email: OutgoingEmail = {
  to: "sahip@magaza.test",
  subject: "Mağazanız hazır",
  text: "Bağlantı",
  html: "<p>Bağlantı</p>",
  template: "cp.owner_invite",
}

interface Received {
  to: string[]
  user: string | undefined
  raw: string
}

// A certificate for "localhost", made for this run and thrown away after
let certDir = ""
let key = ""
let cert = ""

beforeAll(() => {
  certDir = mkdtempSync(join(tmpdir(), "cp-smtp-"))
  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost"],
      ...["-addext", "subjectAltName=DNS:localhost"],
      ...["-keyout", join(certDir, "key.pem"), "-out", join(certDir, "cert.pem")],
    ],
    { stdio: "ignore" }
  )
  key = readFileSync(join(certDir, "key.pem"), "utf8")
  cert = readFileSync(join(certDir, "cert.pem"), "utf8")
})

afterAll(() => {
  rmSync(certDir, { recursive: true, force: true })
})

async function startServer(options: Partial<SMTPServerOptions>) {
  const received: Received[] = []
  const server = new SMTPServer({
    disableReverseLookup: true,
    logger: false,
    key,
    cert,
    onAuth(auth, _session, callback) {
      callback(null, { user: auth.username })
    },
    onData(stream, session, callback) {
      const chunks: Buffer[] = []
      stream.on("data", (chunk: Buffer) => chunks.push(chunk))
      stream.on("end", () => {
        received.push({
          to: session.envelope.rcptTo.map((each) => each.address),
          user: typeof session.user === "string" ? session.user : undefined,
          raw: Buffer.concat(chunks).toString("utf8"),
        })
        callback()
      })
    },
    ...options,
  })
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  const { port } = server.server.address() as AddressInfo
  return {
    port,
    received,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve()
        })
      }),
  }
}

describe("the control plane's SMTP transport", () => {
  it("always asks for TLS and a checked certificate", () => {
    expect(smtpOptions(settings({ port: 465 }))).toMatchObject({
      secure: true,
      tls: { rejectUnauthorized: true, minVersion: "TLSv1.2", servername: "localhost" },
      logger: false,
      name: "quantticaret.test",
    })
    expect(smtpOptions(settings({ port: 587 }))).toMatchObject({
      secure: false,
      requireTLS: true,
      tls: { rejectUnauthorized: true },
    })
  })

  it("sends through STARTTLS, signed in, without saying who it is", async () => {
    const server = await startServer({})
    try {
      await createSmtpTransport(settings(), { port: server.port, ca: cert }).send(email)
      expect(server.received).toHaveLength(1)
      const [message] = server.received
      expect(message?.to).toEqual(["sahip@magaza.test"])
      expect(message?.user).toBe("cp-sender")
      expect(message?.raw).toContain("X-Qt-Template: cp.owner_invite")
      expect(message?.raw).toMatch(/Message-ID: <[0-9a-f-]+@quantticaret\.test>/)
    } finally {
      await server.close()
    }
  })

  it("sends over TLS from the first byte on 465", async () => {
    const server = await startServer({ secure: true })
    try {
      await createSmtpTransport(settings({ port: 465 }), { port: server.port, ca: cert }).send(
        email
      )
      expect(server.received).toHaveLength(1)
    } finally {
      await server.close()
    }
  })

  it("refuses a server without STARTTLS and a certificate it cannot check", async () => {
    const plain = await startServer({ disabledCommands: ["STARTTLS"] })
    try {
      await expect(
        createSmtpTransport(settings(), { port: plain.port, ca: cert }).send(email)
      ).rejects.toThrow(/^mail\.smtp_/)
      expect(plain.received).toHaveLength(0)
    } finally {
      await plain.close()
    }
    const untrusted = await startServer({})
    try {
      await expect(
        createSmtpTransport(settings(), { port: untrusted.port }).send(email)
      ).rejects.toThrow("mail.smtp_tls")
      expect(untrusted.received).toHaveLength(0)
    } finally {
      await untrusted.close()
    }
  })

  it("refuses the test seams outside the tests", () => {
    const was = process.env["NODE_ENV"]
    process.env["NODE_ENV"] = "production"
    try {
      expect(() => smtpOptions(settings(), { port: 2525 })).toThrow("mail.smtp_seam")
      expect(() => smtpOptions(settings(), { ca: cert })).toThrow("mail.smtp_seam")
    } finally {
      process.env["NODE_ENV"] = was
    }
  })

  it("refuses a recipient list or a header in the address", async () => {
    await expect(
      createSmtpTransport(settings()).send({ ...email, to: "a@x.test, b@y.test" })
    ).rejects.toThrow("mail.smtp_address")
  })

  it("keeps the server's words and the recipient out of the error", () => {
    const failure = smtpFailure(
      Object.assign(new Error("550 5.1.1 <sahip@magaza.test>: Recipient address rejected"), {
        code: "EENVELOPE",
        command: "RCPT TO",
      })
    )
    expect(failure.message).toBe("mail.smtp_recipient")
    expect(
      smtpFailure(
        Object.assign(new Error("553 sender not allowed"), {
          code: "EENVELOPE",
          command: "MAIL FROM",
        })
      ).message
    ).toBe("mail.smtp_sender")
    expect(JSON.stringify(failure)).not.toContain("sahip@")
    expect(smtpFailure(Object.assign(new Error("Invalid login"), { code: "EAUTH" })).message).toBe(
      "mail.smtp_auth"
    )
  })
})
