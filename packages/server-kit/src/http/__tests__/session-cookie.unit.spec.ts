import { EnvValidationError } from "../../env"
import {
  assertSessionCookie,
  hasCookie,
  regenerateSession,
  rotateSessionAtSignIn,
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

describe("hasCookie", () => {
  it("finds a cookie by its exact name only", () => {
    expect(hasCookie("a=1; __Host-connect.sid=s%3Ax", "__Host-connect.sid")).toBe(true)
    expect(hasCookie("connect.sid=s%3Ax", "__Host-connect.sid")).toBe(false)
    expect(hasCookie(undefined, "connect.sid")).toBe(false)
  })
})

describe("rotateSessionAtSignIn", () => {
  const signedIn = { auth_identity_id: "authid_1" }

  it("renews the session once the bearer token was checked, then goes on", async () => {
    const regenerate = jest.fn((done: (error?: unknown) => void) => {
      done()
    })
    const next = jest.fn()
    await rotateSessionAtSignIn(jest.fn())(
      { auth_context: signedIn, session: { regenerate } },
      {},
      next
    )
    expect(regenerate).toHaveBeenCalledTimes(1)
    expect(next).toHaveBeenCalledWith()
  })

  it("leaves the session alone without a checked token", async () => {
    const regenerate = jest.fn()
    const next = jest.fn()
    await rotateSessionAtSignIn(jest.fn())({ session: { regenerate } }, {}, next)
    expect(regenerate).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledWith()
  })

  it("stops a sign-in that has no session to renew", async () => {
    const next = jest.fn()
    await rotateSessionAtSignIn(jest.fn())({ auth_context: signedIn }, {}, next)
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: "session_unavailable" }))
  })

  it("stops the sign-in when the session cannot be renewed (never on the old id)", async () => {
    const failure = new Error("store down")
    const onFailure = jest.fn()
    const next = jest.fn()
    const req = {
      auth_context: signedIn,
      session: {
        regenerate: (done: (error?: unknown) => void) => {
          done(failure)
        },
      },
    }
    await rotateSessionAtSignIn(onFailure)(req, {}, next)
    expect(onFailure).toHaveBeenCalledWith(req, failure)
    expect(next).toHaveBeenCalledWith(failure)
  })
})
