import { EnvValidationError, parseEnv } from "../../env"
import { smtpSettingsOf } from "../env"

// A public age recipient whose identity was thrown away when it was made
const RECIPIENT = "age13m66sfqm8l0gwzka9arej9334jfutmy3ael4cjkdukdzw8uedseq6s0qv8"

const local = {
  CP_ESCROW_RECIPIENTS: RECIPIENT,
  NODE_ENV: "development",
  DATABASE_URL: "postgres://postgres:pw@localhost:55432/qticaret_cp",
  ADMIN_CORS: "http://localhost:5174",
  AUTH_CORS: "http://localhost:5174",
  JWT_SECRET: "j".repeat(32),
  COOKIE_SECRET: "c".repeat(32),
  CP_HASH_KEY: "a".repeat(64),
  AUTH_MFA_ENCRYPTION_KEY: "b".repeat(64),
  CP_PANEL_URL: "http://localhost:5174",
  CP_MASTER_KEY: "d".repeat(64),
  PLATFORM_DOMAIN: "localhost",
}

const live = {
  ...local,
  NODE_ENV: "production",
  REDIS_URL: "redis://cache:6379",
  CP_PANEL_URL: "https://ust.example.com",
  PLATFORM_DOMAIN: "quantticaret.com",
}

// Fake values only
const smtp = {
  EMAIL_TRANSPORT: "smtp",
  EMAIL_FROM: "destek@quantticaret.test",
  EMAIL_SMTP_HOST: "mail.quantticaret.test",
  EMAIL_SMTP_PORT: "587",
  EMAIL_SMTP_USER: "cp-sender",
  EMAIL_SMTP_PASSWORD: "not-a-real-login",
}

const problems = (source: Record<string, string | undefined>): string => {
  try {
    parseEnv(source)
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError)
    return (error as Error).message
  }
  throw new Error("expected the environment to be refused")
}

describe("the control plane's e-mail settings", () => {
  it("refuses to start deployed without SMTP, naming every missing variable", () => {
    for (const NODE_ENV of ["production", "staging"]) {
      const message = problems({ ...live, NODE_ENV })
      expect(message).toContain("EMAIL_TRANSPORT: must be smtp outside development and test")
      for (const name of [
        "EMAIL_FROM",
        "EMAIL_SMTP_HOST",
        "EMAIL_SMTP_PORT",
        "EMAIL_SMTP_USER",
        "EMAIL_SMTP_PASSWORD",
      ]) {
        expect(message).toContain(`${name}: is required with EMAIL_TRANSPORT=smtp`)
      }
    }
  })

  it("names a missing setting, never a value", () => {
    const message = problems({ ...live, ...smtp, EMAIL_SMTP_USER: undefined })
    expect(message).toContain("EMAIL_SMTP_USER: is required")
    expect(message).not.toContain("not-a-real-login")
    expect(message).not.toContain("mail.quantticaret.test")
  })

  it("takes only 465 or 587 and a host name", () => {
    expect(problems({ ...live, ...smtp, EMAIL_SMTP_PORT: "25" })).toContain("EMAIL_SMTP_PORT")
    expect(problems({ ...live, ...smtp, EMAIL_SMTP_HOST: "203.0.113.5" })).toContain(
      "EMAIL_SMTP_HOST"
    )
    expect(problems({ ...live, ...smtp, EMAIL_SMTP_HOST: "smtp://mail.example.com" })).toContain(
      "EMAIL_SMTP_HOST"
    )
  })

  it("starts deployed with SMTP, and keeps Mailpit local", () => {
    const env = parseEnv({ ...live, ...smtp })
    expect(smtpSettingsOf(env)).toEqual({
      host: "mail.quantticaret.test",
      port: 587,
      user: "cp-sender",
      password: "not-a-real-login",
      from: "destek@quantticaret.test",
    })
    expect(
      problems({
        ...live,
        ...smtp,
        EMAIL_TRANSPORT: "mailpit",
        MAILPIT_URL: "http://127.0.0.1:58025",
      })
    ).toContain("EMAIL_TRANSPORT: mailpit")

    const dev = parseEnv({
      ...local,
      EMAIL_TRANSPORT: "mailpit",
      MAILPIT_URL: "http://127.0.0.1:58025",
      EMAIL_FROM: "destek@quantticaret.test",
    })
    expect(dev.EMAIL_TRANSPORT).toBe("mailpit")
    expect(smtpSettingsOf(dev)).toBeNull()
    // Development and test may still send nothing
    expect(parseEnv(local).EMAIL_TRANSPORT).toBeUndefined()
  })
})
