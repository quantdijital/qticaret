import type { ShopRoles } from "../docker/shop-roles"

/** A stand-in for the shop's roles on Postgres: records each call, opens the owner with a made-up login. */
export const FAKE_OWNER = { user: "qt_tenant_s482913_owner", password: "fake-owner-login-value" }

export function fakeShopRoles(calls: string[] = []): ShopRoles {
  return {
    ensure: (_admin, database, _tenant, limits) => {
      calls.push(`ensure ${database} ${String(limits.connection_limit)}`)
      return Promise.resolve({ owner: false })
    },
    withOwner: async (_admin, database, _tenant, work) => {
      calls.push(`open ${database}`)
      try {
        return await work(FAKE_OWNER)
      } finally {
        calls.push(`close ${database}`)
      }
    },
    drop: (_admin, database) => {
      calls.push(`drop ${database}`)
      return Promise.resolve()
    },
  }
}
