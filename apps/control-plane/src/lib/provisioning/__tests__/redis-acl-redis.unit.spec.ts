import { randomBytes, randomInt } from "node:crypto"
import { createRedisClient, createRedisStoreWith } from "@qticaret/server-kit"
import { dockerShopOf } from "../docker/names"
import { ShopRedisAcl, shopRedisUrl, shopRedisUser } from "../docker/redis-acl"
import type { AdminRedis } from "../docker/redis-acl"

// Two shops' users on a real Redis 7 (F16 security review M1): each reads and
// writes its own families only, and none can list, watch or reach the
// other's. Runs where TEST_REDIS_URL is set (CI's unit jobs; any throwaway
// Redis locally), skipped elsewhere. The users are removed afterwards.
const redisUrl = process.env["TEST_REDIS_URL"]
const describeRedis = redisUrl === undefined ? describe.skip : describe

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const tenantId = () =>
  `ten_${Array.from({ length: 26 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")}`
const shopNo = () => String(randomInt(100_000, 999_999))
const quiet = () => undefined

describeRedis("a Docker shop's user on a real shared Redis (F16)", () => {
  const admin = (redisUrl ?? "").replace(/\/\d+$/, "")
  const A = dockerShopOf({ tenant_id: tenantId(), shop_no: shopNo(), slug: "atolye" })
  const B = dockerShopOf({
    tenant_id: tenantId(),
    shop_no: String(Number(A.shop_no) + 1),
    slug: "atolye",
  })
  const passwordA = randomBytes(32).toString("hex")
  const passwordB = randomBytes(32).toString("hex")
  // CI's Redis has no ACL file: ACL SAVE answers OK here, everything else is real
  const connect = (url: string): AdminRedis => {
    const client = createRedisClient(url, quiet, { readyCheck: false, commandTimeoutMs: 5_000 })
    return {
      call: (command, ...args) =>
        command === "ACL" && args[0] === "SAVE"
          ? Promise.resolve("OK")
          : client.call(command, ...args),
      quit: () => client.quit(),
    }
  }
  const acl = new ShopRedisAcl(admin, connect)
  const adminClient = createRedisClient(admin, quiet, { readyCheck: false })
  const asShop = (shop: typeof A, password: string) =>
    createRedisClient(shopRedisUrl(admin, shop, password), quiet, { readyCheck: false })
  let a: ReturnType<typeof createRedisClient>
  let b: ReturnType<typeof createRedisClient>
  const keyA = `qt:web:${A.tenant_id}:sess:s1`
  const keyB = `qt:web:${B.tenant_id}:sess:s1`

  beforeAll(async () => {
    await acl.ensureUser(A, passwordA)
    await acl.ensureUser(B, passwordB)
    a = asShop(A, passwordA)
    b = asShop(B, passwordB)
  })

  afterAll(async () => {
    a.disconnect()
    b.disconnect()
    await adminClient.call("ACL", "DELUSER", shopRedisUser(A), shopRedisUser(B))
    await adminClient.del(
      keyA,
      keyB,
      `qt:lock:${B.tenant_id}:cart`,
      `qt:rl:${A.tenant_id}:login:ip:x`
    )
    await adminClient.quit()
  })

  it("lets each shop use its own families, Lua included", async () => {
    await expect(b.set(keyB, "secret-b")).resolves.toBe("OK")
    await expect(a.set(keyA, "mine", "PX", 60_000)).resolves.toBe("OK")
    await expect(a.get(keyA)).resolves.toBe("mine")
    const limits = createRedisStoreWith(a, `qt:rl:${A.tenant_id}:`)
    await limits.hit("login:ip:x", 60_000)
    await expect(limits.hit("login:ip:x", 60_000)).resolves.toMatchObject({ count: 2 })
  })

  it("lets each shop claim nonces, chat turns and hashes, Lua included", async () => {
    // The control plane's signed requests (lib/control-plane/nonces.ts): SET NX EX
    const nonce = `qt:nonce:${A.tenant_id}:n1`
    await expect(a.set(nonce, "1", "EX", 60, "NX")).resolves.toBe("OK")
    await expect(a.set(nonce, "1", "EX", 60, "NX")).resolves.toBeNull()
    await expect(a.set(`qt:aichatturn:${A.tenant_id}:t1`, "r", "PX", 60_000, "NX")).resolves.toBe(
      "OK"
    )
    // The staff re-auth window: a hash, written in MULTI
    const window = `qt:staff:${A.tenant_id}:reauth-window:u1`
    await a.multi().hset(window, "s1", "v").pexpire(window, 60_000).exec()
    await expect(a.hget(window, "s1")).resolves.toBe("v")
    await expect(a.hdel(window, "s1")).resolves.toBe(1)
    // The marketplaces' rate bucket and the sign-in lock: hashes in Lua
    const bucket = `qt:mp:${A.tenant_id}:rate:g`
    const script =
      "redis.call('HSET', KEYS[1], 't', '1'); redis.call('PEXPIRE', KEYS[1], 60000); " +
      "return redis.call('HMGET', KEYS[1], 't', 'at')"
    await expect(a.eval(script, 1, bucket)).resolves.toEqual(["1", null])
    await expect(a.eval(script, 1, `qt:mp:${B.tenant_id}:rate:g`)).rejects.toThrow(
      /NOPERM|ACL failure/
    )
    await a.del(nonce, `qt:aichatturn:${A.tenant_id}:t1`, bucket)
  })

  it("refuses every reach into the other shop's keys", async () => {
    const refused = /NOPERM|ACL failure/
    await expect(a.get(keyB)).rejects.toThrow(refused)
    await expect(a.set(`qt:lock:${B.tenant_id}:cart`, "x")).rejects.toThrow(refused)
    await expect(a.mget(keyA, keyB)).rejects.toThrow(refused)
    await expect(a.eval("return redis.call('GET', KEYS[1])", 1, keyB)).rejects.toThrow(refused)
    await expect(a.eval(`return redis.call('GET', '${keyB}')`, 0)).rejects.toThrow(refused)
    // A family outside the list, a namespace that only starts like its own
    await expect(a.set(`qt:x:${A.tenant_id}:k`, "v")).rejects.toThrow(refused)
    await expect(a.set(`qt:web:${A.tenant_id}0:k`, "v")).rejects.toThrow(refused)
    await expect(b.get(keyB)).resolves.toBe("secret-b")
  })

  it("refuses listing, watching and inspecting the server", async () => {
    for (const [command, ...args] of [
      ["SCAN", "0"],
      ["KEYS", "*"],
      ["RANDOMKEY"],
      ["INFO"],
      ["PUBLISH", "orchestrator:x", "hi"],
      ["CLIENT", "LIST"],
      ["CONFIG", "GET", "*"],
      ["ACL", "LIST"],
      ["SCRIPT", "FLUSH"],
      ["FLUSHALL"],
      ["SELECT", "1"],
    ] as [string, ...string[]][]) {
      await expect(a.call(command, ...args)).rejects.toThrow(/NOPERM/)
    }
    const listener = asShop(A, passwordA)
    await expect(listener.subscribe("orchestrator:x")).rejects.toThrow(/NOPERM/)
    listener.disconnect()
  })

  it("closes a stopped shop's connections and keeps it out until it starts again", async () => {
    await acl.disableUser(A)
    await expect(a.get(keyA)).rejects.toThrow()
    await acl.ensureUser(A, passwordA)
    const again = asShop(A, passwordA)
    await expect(again.get(keyA)).resolves.toBe("mine")
    again.disconnect()
  })

  it("removes a shop's user and only its keys", async () => {
    await acl.removeUser(B)
    await expect(adminClient.get(keyB)).resolves.toBeNull()
    await expect(adminClient.call("ACL", "GETUSER", shopRedisUser(B))).resolves.toBeNull()
    await expect(adminClient.get(keyA)).resolves.toBe("mine")
  })
})
