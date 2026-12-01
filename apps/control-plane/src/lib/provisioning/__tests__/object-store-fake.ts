import type { ObjectStoreHttp } from "../docker/object-store"

/**
 * A stand-in object store for the provisioner's tests: every call answers
 * 200, the identity's keys follow Create/DeleteAccessKey and ListAccessKeys
 * lists them; `actions` records each call's IAM action or path.
 */
export function fakeObjectStoreHttp(actions: string[] = []): ObjectStoreHttp {
  const keys = new Set<string>()
  return ({ url, body }) => {
    const form = new URLSearchParams(body)
    const action = url.pathname === "/" ? form.get("Action") : null
    actions.push(action ?? url.pathname)
    const id = form.get("AccessKeyId") ?? ""
    if (action === "CreateAccessKey") {
      keys.add(id)
    } else if (action === "DeleteAccessKey") {
      keys.delete(id)
    } else if (action === "ListAccessKeys") {
      const listed = [...keys].map((key) => `<AccessKeyId>${key}</AccessKeyId>`).join("")
      return Promise.resolve({ status: 200, body: listed })
    }
    return Promise.resolve({ status: 200, body: "" })
  }
}
