import type { Fetch } from "../mailcow"

/**
 * Mailcow's API as far as we call it, in memory (the shapes of
 * mailcow-dockerized's openapi.yaml: writes answer 200 with messages,
 * `danger` and a language key when they fail); keeps what each call
 * carried. As the real one, `get/mailbox/all/<domain>` answers every
 * mailbox it holds when it does not know the domain.
 */

export interface Box {
  quota: number
  rl: number | null
  active: number
  usedBytes: number
}

export function mailcowStandIn() {
  const domains = new Set<string>()
  const boxes = new Map<string, Box>()
  const aliases = new Map<string, string>()
  const calls: { path: string; key: string | null; body: string }[] = []
  const ok = [{ type: "success", msg: ["ok"] }]
  const fail = (key: string) => [{ type: "danger", msg: [key, "value"] }]
  const fetch: Fetch = async (url, init) => {
    await Promise.resolve()
    const path = new URL(url).pathname.replace(/^\/api\/v1\//, "")
    const headers = init.headers as Record<string, string>
    const body = typeof init.body === "string" ? init.body : ""
    calls.push({ path, key: headers["X-API-Key"] ?? null, body })
    const data = body ? (JSON.parse(body) as Record<string, unknown>) : {}
    const answer = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
    if (path === "add/domain") {
      const domain = String(data["domain"])
      if (domains.has(domain)) {
        return answer(fail("domain_exists"))
      }
      domains.add(domain)
      return answer(ok)
    }
    if (path === "delete/domain") {
      const [domain] = data as unknown as string[]
      if ([...boxes.keys()].some((address) => address.endsWith(`@${String(domain)}`))) {
        return answer(fail("domain_not_empty"))
      }
      return answer(domains.delete(String(domain)) ? ok : fail("domain_not_found"))
    }
    if (path === "add/mailbox") {
      const address = `${String(data["local_part"])}@${String(data["domain"])}`
      if (!domains.has(String(data["domain"]))) {
        return answer(fail("domain_not_found"))
      }
      if (String(data["password"]).length < 12) {
        return answer(fail("password_complexity"))
      }
      if (boxes.has(address) || aliases.has(address)) {
        return answer(fail("object_exists"))
      }
      boxes.set(address, { quota: Number(data["quota"]), rl: null, active: 1, usedBytes: 0 })
      return answer(ok)
    }
    if (path === "delete/mailbox") {
      const [address] = data as unknown as string[]
      return answer(boxes.delete(String(address)) ? ok : fail("mailbox_invalid"))
    }
    if (path === "edit/mailbox" || path === "edit/rl-mbox") {
      const [address] = data["items"] as string[]
      const box = boxes.get(String(address))
      if (!box) {
        return answer(fail("mailbox_invalid"))
      }
      const attr = data["attr"] as Record<string, unknown>
      if (path === "edit/rl-mbox") {
        box.rl = Number(attr["rl_value"])
      } else {
        box.quota = attr["quota"] === undefined ? box.quota : Number(attr["quota"])
        box.active = attr["active"] === undefined ? box.active : Number(attr["active"])
      }
      return answer(ok)
    }
    if (path === "add/alias") {
      const address = String(data["address"])
      if (boxes.has(address) || aliases.has(address)) {
        return answer(fail("is_alias_or_mailbox"))
      }
      aliases.set(address, String(data["goto"]))
      return answer(ok)
    }
    if (path === "delete/alias") {
      const [address] = data as unknown as string[]
      return answer(aliases.delete(String(address)) ? ok : fail("alias_invalid"))
    }
    if (path.startsWith("get/dkim/")) {
      return answer({ dkim_txt: "v=DKIM1;k=rsa;t=s;s=email;p=ABC", dkim_selector: "dkim" })
    }
    if (path.startsWith("get/mailbox/all/")) {
      const domain = decodeURIComponent(path.slice("get/mailbox/all/".length))
      const all = [...boxes.keys()]
      const known = domains.has(domain)
      const listed = known ? all.filter((address) => address.endsWith(`@${domain}`)) : all
      return answer(listed.map((address) => ({ username: address, active: 1 })))
    }
    if (path.startsWith("get/mailbox/")) {
      const address = decodeURIComponent(path.slice("get/mailbox/".length))
      const box = boxes.get(address)
      return answer(box ? { username: address, quota_used: box.usedBytes } : {})
    }
    return new Response("not found", { status: 404 })
  }
  return { fetch, domains, boxes, aliases, calls }
}
