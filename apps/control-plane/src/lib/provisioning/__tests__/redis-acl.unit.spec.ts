import { createHash } from "node:crypto"
import { dockerShopOf } from "../docker/names"
import {
  SHOP_REDIS_COMMANDS,
  ShopRedisAcl,
  redisPasswordOf,
  redisVersionProblem,
  shopAclRules,
  shopKeyPrefixes,
  shopRedisUrl,
  shopRedisUser,
} from "../docker/redis-acl"
import type { AdminRedis } from "../docker/redis-acl"

const A = dockerShopOf({
  tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0V",
  shop_no: "482913",
  slug: "atolye",
})
const B = dockerShopOf({
  tenant_id: "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0W",
  shop_no: "551204",
  slug: "atolye",
})
const PASSWORD = "a".repeat(64)
const ADMIN = "redis://qt-provisioner:adminpw@redis:6379"

/** A stand-in admin connection: records calls, answers SCAN from `pages`. */
function fakeAdmin(pages: [string, string[]][] = [["0", []]], fail?: string, version = "7.4.11") {
  const calls: string[][] = []
  let quits = 0
  const client: AdminRedis = {
    call: (...args: string[]) => {
      calls.push(args)
      if (fail && args.join(" ").startsWith(fail)) {
        return Promise.reject(new Error("redis://qt-provisioner:adminpw@redis NOPERM"))
      }
      if (args[0] === "INFO") {
        return Promise.resolve(`# Server\r\nredis_version:${version}\r\nredis_mode:standalone\r\n`)
      }
      if (args[0] === "ACL" && args[1] === "GETUSER") {
        return Promise.resolve(args[2] === "qt-s482913" ? ["flags", ["on"]] : null)
      }
      return Promise.resolve(args[0] === "SCAN" ? (pages.shift() ?? ["0", []]) : "OK")
    },
    quit: () => {
      quits++
      return Promise.resolve("OK")
    },
  }
  return { calls, quits: () => quits, connect: () => client }
}

describe("a Docker shop's user on the shared Redis (F16)", () => {
  it("names the user by the shop's number and its URL on the admin URL's server", () => {
    expect(shopRedisUser(A)).toBe("qt-s482913")
    expect(shopRedisUrl(ADMIN, A, PASSWORD)).toBe(`redis://qt-s482913:${PASSWORD}@redis:6379`)
    expect(shopRedisUrl("rediss://p:x@redis.platform.internal:6380", A, PASSWORD)).toBe(
      `rediss://qt-s482913:${PASSWORD}@redis.platform.internal:6380`
    )
    expect(redisPasswordOf(shopRedisUrl(ADMIN, A, PASSWORD), A)).toBe(PASSWORD)
    // Another shop's URL, the admin's, none: no password
    expect(redisPasswordOf(shopRedisUrl(ADMIN, B, PASSWORD), A)).toBeNull()
    expect(redisPasswordOf(ADMIN, A)).toBeNull()
    expect(redisPasswordOf(undefined, A)).toBeNull()
  })

  it("lists the shop's key families one by one, never a pattern that crosses a colon", () => {
    const prefixes = shopKeyPrefixes(A)
    expect(prefixes).toContain(`qt:lock:${A.tenant_id}:`)
    expect(prefixes).toContain(`qt:web:${A.tenant_id}:`)
    expect(prefixes).toContain(`qt:${A.tenant_id}:booking:reconcile:fail:`)
    // The control plane's signed requests' nonces (the one-step sign-in refused with NOPERM without it)
    expect(prefixes).toContain(`qt:nonce:${A.tenant_id}:`)
    for (const prefix of prefixes) {
      expect(prefix.endsWith(":")).toBe(true)
      expect(prefix).not.toMatch(/[*?[\]\\]/)
    }
    // Not on the shared Redis any more: the queues and the cache are on the shop's own
    expect(prefixes.some((prefix) => prefix.startsWith("qt:bull:"))).toBe(false)
    expect(prefixes.some((prefix) => prefix.startsWith("qt:cache:"))).toBe(false)
    // No prefix of one shop starts a key of another
    for (const mine of prefixes) {
      for (const theirs of shopKeyPrefixes(B)) {
        expect(theirs.startsWith(mine)).toBe(false)
      }
    }
  })

  it("resets the user, gives it its keys only, no channel, and only the backend's commands", () => {
    const rules = shopAclRules(A, PASSWORD)
    expect(rules.slice(0, 3)).toEqual(["reset", "resetchannels", "on"])
    // The hash only: the password never reaches Redis
    expect(rules).toContain(`#${createHash("sha256").update(PASSWORD).digest("hex")}`)
    expect(rules.join(" ")).not.toContain(PASSWORD)
    expect(rules.filter((rule) => rule.startsWith("~"))).toEqual(
      shopKeyPrefixes(A).map((prefix) => `~${prefix}*`)
    )
    expect(rules.some((rule) => rule.startsWith("&") || rule === "allchannels")).toBe(false)
    expect(rules.some((rule) => rule === "allkeys" || rule === "~*" || rule === "+@all")).toBe(
      false
    )
    expect(rules.indexOf("-@all")).toBeLessThan(rules.indexOf("+get"))
    for (const command of [
      "scan",
      "keys",
      "randomkey",
      "flushall",
      "flushdb",
      "config",
      "acl",
      "subscribe",
      "psubscribe",
      "publish",
      "script",
      "function",
      "monitor",
      "debug",
      "info",
      "client",
      "migrate",
      "sort",
    ]) {
      expect(SHOP_REDIS_COMMANDS).not.toContain(command)
    }
    expect(() => shopAclRules(A, "short")).toThrow()
  })

  it("writes the user and saves the ACL file, then lets the connection go", async () => {
    const admin = fakeAdmin()
    await new ShopRedisAcl(ADMIN, admin.connect).ensureUser(A, PASSWORD)
    expect(admin.calls).toEqual([
      ["INFO", "server"],
      ["ACL", "SETUSER", "qt-s482913", ...shopAclRules(A, PASSWORD)],
      ["ACL", "SAVE"],
    ])
    expect(admin.quits()).toBe(1)
  })

  it("refuses a Redis whose Lua sandbox is not patched, before writing anything", async () => {
    for (const version of ["7.4.5", "7.2.10", "7.0.15", "6.2.16", "8.0.3", "8.1.0", "weird"]) {
      expect(redisVersionProblem(version)).not.toBeNull()
    }
    for (const version of ["7.4.6", "7.4.11", "7.2.11", "8.0.4", "8.2.2", "8.4.0", "9.0.0"]) {
      expect(redisVersionProblem(version)).toBeNull()
    }
    const admin = fakeAdmin(undefined, undefined, "7.4.5")
    await expect(
      new ShopRedisAcl(ADMIN, admin.connect).ensureUser(A, PASSWORD)
    ).rejects.toMatchObject({ code: "provisioning.redis_version_unsupported" })
    expect(admin.calls).toEqual([["INFO", "server"]])
  })

  it("switches a stopped shop's user off, saves it and closes its connections", async () => {
    const admin = fakeAdmin()
    await new ShopRedisAcl(ADMIN, admin.connect).disableUser(A)
    expect(admin.calls).toEqual([
      ["ACL", "GETUSER", "qt-s482913"],
      ["ACL", "SETUSER", "qt-s482913", "off"],
      ["ACL", "SAVE"],
      ["CLIENT", "KILL", "USER", "qt-s482913"],
    ])
    // No user (never made, or removed): nothing is written
    const none = fakeAdmin()
    await new ShopRedisAcl(ADMIN, none.connect).disableUser(B)
    expect(none.calls).toEqual([["ACL", "GETUSER", "qt-s551204"]])
  })

  it("fails as a code when Redis refuses (no ACL file: ACL SAVE fails), never with the URL", async () => {
    const admin = fakeAdmin(undefined, "ACL")
    const failed = await new ShopRedisAcl(ADMIN, admin.connect)
      .ensureUser(A, PASSWORD)
      .catch((error: unknown) => error)
    expect(failed).toMatchObject({ code: "provisioning.redis_acl_failed" })
    expect((failed as Error).message).not.toContain("adminpw")
    expect(admin.quits()).toBe(1)
  })

  it("removes the user, then only the shop's own keys, page by page", async () => {
    const ns = A.tenant_id
    const admin = fakeAdmin([
      ["17", [`qt:lock:${ns}:cart:1`, `qt:web:${B.tenant_id}:sess:x`, `qt:x:${ns}:other`]],
      ["0", [`qt:${ns}:booking:reconcile:fail:o1`]],
    ])
    await new ShopRedisAcl(ADMIN, admin.connect).removeUser(A)
    expect(admin.calls).toEqual([
      ["ACL", "DELUSER", "qt-s482913"],
      ["ACL", "SAVE"],
      ["SCAN", "0", "MATCH", `*:${ns}:*`, "COUNT", "1000"],
      ["UNLINK", `qt:lock:${ns}:cart:1`],
      ["SCAN", "17", "MATCH", `*:${ns}:*`, "COUNT", "1000"],
      ["UNLINK", `qt:${ns}:booking:reconcile:fail:o1`],
    ])
    expect(admin.calls.some((call) => call[0]?.startsWith("FLUSH"))).toBe(false)
  })

  it("removes the keys even when the ACL file cannot be saved, then says so", async () => {
    const ns = A.tenant_id
    const admin = fakeAdmin([["0", [`qt:lock:${ns}:cart:1`]]], "ACL SAVE")
    await expect(new ShopRedisAcl(ADMIN, admin.connect).removeUser(A)).rejects.toMatchObject({
      code: "provisioning.redis_acl_failed",
    })
    expect(admin.calls).toContainEqual(["UNLINK", `qt:lock:${ns}:cart:1`])
  })

  it("stops a scan that never ends and says so", async () => {
    const admin = fakeAdmin()
    const endless: AdminRedis = {
      call: (...args) => Promise.resolve(args[0] === "SCAN" ? ["1", []] : "OK"),
      quit: () => Promise.resolve("OK"),
    }
    await expect(new ShopRedisAcl(ADMIN, () => endless).removeUser(A)).rejects.toMatchObject({
      code: "provisioning.redis_cleanup_incomplete",
    })
    expect(admin.calls).toEqual([])
  })
})
