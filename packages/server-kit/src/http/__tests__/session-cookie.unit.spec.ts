import { EnvValidationError } from "../../env"
import {
  assertSessionCookie,
  regenerateSession,
  sessionCookieName,
  sessionCookieProblem,
} from "../session-cookie"

const deployed = { NODE_ENV: "production" }
const hostCookie = {
  sessionOptions: { name: "__Host-connect.sid" },
  cookieOptions: { secure: true },
}

describe("sessionCookieName", () => {
  it.each(["development", "test"])("keeps the plain name in %s (local http)", (NODE_ENV) => {
    expect(sessionCookieName("connect.sid", { NODE_ENV })).toBe("connect.sid")
  })

  it.each(["production", "staging", undefined])(
    "prefixes __Host- when NODE_ENV is %s",
    (NODE_ENV) => {
      expect(sessionCookieName("qt_cp.sid", { NODE_ENV })).toBe("__Host-qt_cp.sid")
    }
  )
})

describe("sessionCookieProblem", () => {
  it("accepts a deployed __Host- cookie: Secure, no Domain, Path / or unset", () => {
    expect(sessionCookieProblem(deployed, hostCookie)).toBeNull()
    expect(
      sessionCookieProblem(deployed, {
        ...hostCookie,
        cookieOptions: { secure: true, path: "/" },
      })
    ).toBeNull()
  })

  it("asks nothing of a local configuration", () => {
    expect(
      sessionCookieProblem({ NODE_ENV: "development" }, { cookieOptions: { secure: false } })
    ).toBeNull()
  })

  it.each([
    [
      "a plain name",
      { ...hostCookie, sessionOptions: { name: "connect.sid" } },
      "sessionOptions.name",
    ],
    ["no name (Medusa's connect.sid)", { cookieOptions: { secure: true } }, "sessionOptions.name"],
    ["no Secure", { ...hostCookie, cookieOptions: { secure: false } }, "cookieOptions.secure"],
    [
      "a cookie domain",
      { ...hostCookie, cookieOptions: { secure: true, domain: "example.com" } },
      "cookieOptions.domain",
    ],
    [
      "a narrower path",
      { ...hostCookie, cookieOptions: { secure: true, path: "/admin" } },
      "cookieOptions.path",
    ],
  ])("refuses %s when deployed, naming the setting", (_, config, setting) => {
    expect(sessionCookieProblem(deployed, config)).toContain(setting)
    expect(() => {
      assertSessionCookie(deployed, config)
    }).toThrow(EnvValidationError)
  })
})

describe("regenerateSession", () => {
  it("renews a session through express-session's regenerate", async () => {
    const regenerate = jest.fn((done: (error?: unknown) => void) => {
      done()
    })
    await expect(regenerateSession({ session: { regenerate } })).resolves.toBe(true)
    expect(regenerate).toHaveBeenCalledTimes(1)
  })

  it("reports a store failure", async () => {
    const regenerate = (done: (error?: unknown) => void) => {
      done(new Error("store down"))
    }
    await expect(regenerateSession({ session: { regenerate } })).rejects.toThrow("store down")
  })

  it("does nothing without a session", async () => {
    await expect(regenerateSession({})).resolves.toBe(false)
  })
})
